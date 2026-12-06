import type { DriverState } from '../types';
import { emptyMeasurements, type Measurements } from './measurements';
import type { BrowserSettings } from './browserSettings';

const cues = ['eye_closure','mouth_opening','head_deviation','phone_presence'] as const;
type Cue = typeof cues[number];
const labels = ['DROWSY_EYES','DROWSY_YAWN','DISTRACTED_HEAD_POSE','DISTRACTED_PHONE'];
const messages = ['Sustained eye closure','Sustained mouth opening','Sustained head deviation','Sustained visible phone'];
export type Episode = {type:string; description:string; start:number; end:number};
const limits = [.1,.18,.16,.16,.16];

export class DriverEngine {
  private last: number | null = null;
  private first: number | null = null;
  private filtered = {...emptyMeasurements};
  private starts = new Map<Cue,number>();
  private overlap: number | null = null;
  private active: {type:string; description:string;start:number;last:number} | null = null;
  private eyeHistory: {start:number;end:number;closed:boolean}[] = [];
  private closed: boolean | null = null;
  private lastYawn = -Infinity;
  private yawnLatched = false;
  private recoverySince: number | null = null;
  private episodeClosed = new Map<string,number>();
  private yawns = 0;

  finish(): Episode[] {
    if (!this.active) return [];
    const {type,description,start,last}=this.active;
    this.active=null;
    this.episodeClosed.set(type,last);
    return last-start>=.5 ? [{type,description,start,end:last}] : [];
  }

  update(raw:Measurements,phone:boolean|null,now:number,c:BrowserSettings) {
    const ended:Episode[]=[];
    const prior=this.last;
    const continuous=prior!==null && now>prior && now-prior<=.75;
    if (!continuous) {
      ended.push(...this.finish()); this.filtered={...emptyMeasurements}; this.starts.clear();
      this.closed=null; this.overlap=null; this.recoverySince=null; this.yawnLatched=false;
    }
    this.last=now; this.first??=now;
    const values={...raw};
    if(c.neutral) for(const key of ['yaw','pitch','roll'] as const) {
      const n=raw[key]; values[key]=n===null ? null : n-c.neutral[key];
    }
    Object.entries(values).forEach(([name,value],i)=>{
      const key=name as keyof Measurements;
      const before=this.filtered[key];
      this.filtered[key]=value===null || !Number.isFinite(value) ? null : before===null || !continuous ? value : before+(value-before)*(1-Math.exp(-(now-prior)/limits[i]));
    });
    const {ear,mar,yaw,pitch}=this.filtered;
    const threshold=c.neutral ? Math.min(c.ear_threshold,c.neutral.ear*.75) : c.ear_threshold;
    const closed=ear===null ? null : ear < threshold+(this.closed ? .025 : 0);
    if(continuous && closed!==null && this.closed!==null) this.eyeHistory.push({start:prior,end:now,closed:this.closed});
    this.closed=closed;
    this.eyeHistory=this.eyeHistory.filter(x=>x.end>now-60);
    let observed=0, shut=0;
    for (const x of this.eyeHistory) {const dt=x.end-Math.max(x.start,now-60); observed+=dt;if(x.closed) shut+=dt;}
    const perclos=closed!==null && observed>=15 && observed>=.7*Math.min(60,now-this.first) ? 100*shut/observed : null;
    const margin=this.starts.has('head_deviation') ? 4 : 0;
    const flags=[closed===true,mar!==null && mar>c.mar_threshold-(this.starts.has('mouth_opening')?.05:0),
      yaw!==null && pitch!==null && (Math.abs(yaw)>c.yaw_threshold_deg-margin || pitch>c.pitch_down_threshold_deg-margin || pitch<c.pitch_up_threshold_deg+margin),phone===true];
    const durations=cues.map((cue,i)=>{
      if(!flags[i]) {this.starts.delete(cue);return 0;}
      if(!this.starts.has(cue)) this.starts.set(cue,now);
      return now-this.starts.get(cue)!;
    });
    const ready=[closed!==null,mar!==null,yaw!==null && pitch!==null,phone!==null];
    const warnings=[c.ear_time_threshold_sec,c.mar_time_threshold_sec,c.pose_time_threshold_sec,c.phone_time_threshold_sec]
      .map((limit,i)=>durations[i]>=limit);
    if(!flags[1]) this.yawnLatched=false;
    if(warnings[1] && !this.yawnLatched && now-this.lastYawn>=3) {this.lastYawn=now;this.yawns++;this.yawnLatched=true;}
    if([0,2,3].filter(i=>warnings[i]).length>=2) this.overlap??=now; else this.overlap=null;
    const combined=this.overlap!==null && now-this.overlap>=1.5;
    const critical=durations[0]>=c.ear_critical_time_sec || durations[2]>=c.distraction_critical_sec || combined;
    const lead=[0,2,3,1].find(i=>warnings[i] && (i!==1 || this.yawnLatched));
    let state:DriverState=critical?'CRITICAL':lead===undefined?(ready.every(Boolean)?'NORMAL':'UNAVAILABLE'):lead<2?'DROWSY':'DISTRACTED';
    let type=critical?'CRITICAL_COMBINED':lead===undefined?'':labels[lead];
    if(critical && !combined) type=durations[0]>=c.ear_critical_time_sec?'CRITICAL_DROWSY':'CRITICAL_DISTRACTED';
    let description=critical?'Critical sustained risk':lead===undefined?(state==='NORMAL'?'Signals in configured range': 'Required observations unavailable'):messages[lead];
    const lastType=this.active?.type;
    if(type) this.recoverySince=null;
    else if(lastType && state==='NORMAL'){
      this.recoverySince??=now;
      if(now-this.recoverySince<.6 && this.active){
        type=this.active.type;description=this.active.description;
        state=type.startsWith('CRITICAL')?'CRITICAL':type.startsWith('DROWSY')?'DROWSY':'DISTRACTED';
      }
    }
    if(this.active && this.active.type!==type) ended.push(...this.finish());
    if(type && !this.active && now-(this.episodeClosed.get(type)??-Infinity)>=1) this.active={type,description,start:now,last:now};
    if(this.active && ready.some(Boolean)) this.active.last=now;
    return {values:{...this.filtered},state,type,description,threshold,durations,ended,perclos,observed,
      yawns:this.yawns,cues:cues.filter((_,i)=>warnings[i]),active:this.active};
  }
}
