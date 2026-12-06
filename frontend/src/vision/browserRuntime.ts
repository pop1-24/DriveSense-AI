import { useSyncExternalStore } from 'react';
import type { SessionSummary, TelemetryPacket } from '../types';
import type { HistoryEvent } from '../services/history';
import type { HistoryPoint } from '../hooks/useWebSocket';
import type { FaceLandmarker, ObjectDetector } from '@mediapipe/tasks-vision';
import { defaults, readBrowserSettings, saveBrowserSettings, type BrowserSettings } from './browserSettings';
import { emptyMeasurements, measure, type Measurements, type Point } from './measurements';
import { DriverEngine, type Episode } from './driverState';
import { saveRecord } from './browserStore';

type Box={originX:number;originY:number;width:number;height:number;score:number};
type State={
  phase:'inactive'|'starting'|'active'|'error'; message:string; stream:MediaStream|null;
  telemetry:TelemetryPacket|null; history:HistoryPoint[]; summary:SessionSummary|null;
  face:'unknown'|'available'|'unavailable'; phone:'unknown'|'available'|'unavailable';
  started:number|null; settings:BrowserSettings;
};
let state:State={phase:'inactive',message:'Camera inactive',stream:null,telemetry:null,history:[],summary:null,face:'unknown',phone:'unknown',started:null,settings:typeof localStorage==='undefined'?defaults:readBrowserSettings()};
const listeners=new Set<()=>void>();
function publish(patch:Partial<State>){state={...state,...patch}; listeners.forEach(listener=>listener());}
function subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};}
export const browserSnapshot=()=>state;
export function useBrowserStream(){return useSyncExternalStore(subscribe,()=>state.stream,()=>null);}
export function useBrowserRuntime(){return useSyncExternalStore(subscribe,browserSnapshot,browserSnapshot);}

let generation=0, frameRequest=0, stream:MediaStream|null=null, video:HTMLVideoElement|null=null;
let face:FaceLandmarker|null=null, phone:ObjectDetector|null=null;
let engine:DriverEngine|null=null, startedAt=0, epochStart=0, id='';
let events:Episode[]=[];
let validFrames=0;
let calibrating: {first:number; values:Measurements[]} | null=null;
let overlays:{points:Point[];boxes:Box[];width:number;height:number}={points:[],boxes:[],width:0,height:0};
export const getOverlays=()=>overlays;

export function applyBrowserSettings(settings:BrowserSettings){
  saveBrowserSettings(settings);
  if(engine) {events.push(...engine.finish());engine=new DriverEngine();}
  publish({settings});
}
export function beginNeutralCalibration(){
  if(state.phase!=='active') return;
  calibrating={first:performance.now(),values:[]};
  publish({message:'Keep facing forward with relaxed, open eyes for four seconds.'});
}

export function stopBrowserMonitoring(reason='Camera inactive'){
  generation++;
  cancelAnimationFrame(frameRequest);
  for(const track of stream?.getTracks()??[]) track.stop();
  stream=null;
  if (video) {video.pause(); video.srcObject=null;}
  video=null;
  face?.close(); phone?.close(); face=null; phone=null;
  calibrating=null; overlays={points:[],boxes:[],width:0,height:0};
  let summary:SessionSummary|null=null;
  if(engine && id){
    events.push(...engine.finish());
    const start=epochStart, end=Date.now()/1000;
    const saved:Omit<HistoryEvent,'id'|'session_id'>[]=events.map(event=>({
      timestamp:start+(event.start-startedAt/1000),event_type:event.type,description:event.description,
      severity:event.type.startsWith('CRITICAL')?'critical':'warning',duration_sec:event.end-event.start,
      peak_metric:null,vehicle_speed:null,
    }));
    const d=saved.filter(e=>e.event_type.startsWith('DROWSY')).length;
    const a=saved.filter(e=>e.event_type.startsWith('DISTRACTED')).length;
    const c=saved.filter(e=>e.severity==='critical').length;
    const longest=Math.max(0,...saved.map(e=>e.duration_sec));
    const score=validFrames ? Math.max(0,100-5*d-4*a-15*c-2*Math.max(0,longest-2)):null;
    const duration=Math.max(0,(performance.now()-startedAt)/1000);
    summary={session_id:id,start_time:start,end_time:end,duration_seconds:duration,safety_score:score,
      status:'COMPLETED',total_drowsy_events:d,total_distracted_events:a,total_critical_events:c,
      longest_alert_duration:longest,event_count:saved.length};
    try {saveRecord({id,start_time:start,end_time:end,duration_seconds:duration,safety_score:score,status:'COMPLETED',event_count:saved.length},saved);}
    catch {reason+=' Browser storage could not save the session.';}
  }
  engine=null;id='';events=[];
  publish({phase:'inactive',message:reason,stream:null,started:null,face:'unknown',phone:'unknown',telemetry:null,history:[],summary});
}
export function dismissSummary(){publish({summary:null});}

function describe(error:unknown){
  const code=(error as {name?:string}).name;
  if(code==='NotAllowedError'||code==='SecurityError')return 'Camera permission was denied. Allow it in your browser and retry.';
  if(code==='NotFoundError'||code==='OverconstrainedError')return 'No matching camera is available. Choose another camera or resolution.';
  if(code==='NotReadableError'||code==='AbortError')return 'The camera could not start. Close other camera applications and retry.';
  return (error as Error).message || 'Camera or model initialization failed.';
}

export async function startBrowserMonitoring(){
  if(state.phase==='starting'||state.phase==='active')return;
  if(!navigator.mediaDevices?.getUserMedia) {publish({phase:'error',message:'Browser camera access requires HTTPS or localhost.'});return;}
  const current=++generation;
  const config=state.settings;
  publish({phase:'starting',message:'Waiting for camera permission',summary:null,face:'unknown',phone:'unknown'});
  try {
    const acquired=await navigator.mediaDevices.getUserMedia({audio:false,video:{
      ...(config.camera?{deviceId:{exact:config.camera}}:{facingMode:{ideal:'user'}}),
      width:{ideal:config.width},height:{ideal:Math.round(config.width*3/4)},frameRate:{ideal:30,max:30},
    }});
    if(current!==generation){acquired.getTracks().forEach(t=>t.stop());return;}
    stream=acquired;
    for(const track of acquired.getVideoTracks())track.addEventListener('ended',()=>{
      if(current===generation)stopBrowserMonitoring('Camera disconnected. Restart when it is available.');
    },{once:true});
    video=document.createElement('video');video.muted=true;video.playsInline=true;video.srcObject=acquired;
    await video.play();
    if(current!==generation)return;
    publish({stream:acquired,message:'Camera active · Loading browser AI models'});
    const models=await import('./models');
    const [faceResult,phoneResult]=await Promise.allSettled([models.createFaceModel(),models.createPhoneModel()]);
    if(current!==generation){
      if(faceResult.status==='fulfilled')faceResult.value.close();
      if(phoneResult.status==='fulfilled')phoneResult.value.close();
      return;
    }
    face=faceResult.status==='fulfilled'?faceResult.value:null;
    phone=phoneResult.status==='fulfilled'?phoneResult.value:null;
    publish({face:face?'available':'unavailable',phone:phone?'available':'unavailable'});
    if(!face)throw new Error('The face model could not initialize. Check network access and browser graphics support, then retry.');
    id=crypto.randomUUID();engine=new DriverEngine();startedAt=performance.now();epochStart=Date.now()/1000;events=[];validFrames=0;
    publish({phase:'active',message:phone?'Camera active · On-device processing':'Camera active · Phone model unavailable',started:epochStart});
    processFrames(current);
  }catch(error){
    if(current!==generation)return;
    stopBrowserMonitoring();
    publish({phase:'error',message:describe(error)});
  }
}

function updateCalibration(raw:Measurements,stateName:string,now:number){
  if(!calibrating)return;
  const {first,values}=calibrating;
  if(now-first>12000){calibrating=null;publish({message:'Calibration timed out. Check lighting and face visibility.'});return;}
  if(stateName!=='NORMAL'||raw.ear===null||raw.ear<.14||raw.ear>.5||raw.mar===null||raw.mar>.35||
    raw.yaw===null||raw.pitch===null||raw.roll===null||Math.max(Math.abs(raw.yaw),Math.abs(raw.pitch),Math.abs(raw.roll))>15){
    values.length=0;return;
  }
  values.push(raw);
  if(values.length>=state.settings.faceHz*4 && now-first>=4000){
    const neutral=Object.fromEntries(Object.keys(raw).map(key=>{
      const ordered=values.map(v=>v[key as keyof Measurements]!).sort((a,b)=>a-b);
      return [key,ordered[Math.floor(ordered.length/2)]];
    })) as NonNullable<BrowserSettings['neutral']>;
    calibrating=null;
    try{applyBrowserSettings({...state.settings,neutral});publish({message:'Neutral calibration saved for this browser.'});}
    catch{publish({message:'Neutral calibration could not be saved.'});}
  }
}

function processFrames(current:number){
  let lastFace=-Infinity,lastPhone=-Infinity,lastPacket=-Infinity,lastVideo=-1,lastFrame=-Infinity;
  let points:Point[]=[],boxes:Box[]=[],phoneValid=false;
  const cameraTimes:number[]=[],faceTimes:number[]=[],phoneTimes:number[]=[],packetTimes:number[]=[];
  const processing: {time:number;ms:number}[]=[];
  const rate=(times:number[])=>times.length<2?null:(times.length-1)*1000/(times.at(-1)!-times[0]);
  const add=(times:number[],now:number)=>{times.push(now);while(times[0]<now-4000)times.shift();};
  function frame(now:number){
    const v=video, machine=engine;
    if(current!==generation||!v||!machine)return;
    frameRequest=requestAnimationFrame(frame);
    if(v.readyState<2||v.currentTime===lastVideo){
      if(now-lastFrame>1000 && Number.isFinite(lastFrame) && state.telemetry!==null){
        events.push(...machine.finish());
        publish({telemetry:null,message:'Camera frames stalled · Observations unavailable'});
      }
      return;
    }
    lastVideo=v.currentTime;lastFrame=now;add(cameraTimes,now);
    const settings=state.settings;
    if(now-lastFace<1000/settings.faceHz)return;
    const began=performance.now();
    let raw=emptyMeasurements;
    try{
      const result=face?.detectForVideo(v,now);
      points=result?.faceLandmarks.length===1?result.faceLandmarks[0]:[];
      if(points.length)raw=measure(points,v.videoWidth,v.videoHeight,result?.facialTransformationMatrixes[0]?.data);
      if(result) add(faceTimes,now);
    }catch{points=[];if(state.face!=='unavailable')publish({face:'unavailable',message:'Face inference failed · Measurements unavailable'});}
    lastFace=now;
    if(phone && now-lastPhone>=1000/settings.phoneHz){
      lastPhone=now;
      try{
        boxes=phone.detectForVideo(v,now).detections.flatMap(d=>{
          const category=d.categories.find(c=>c.categoryName==='cell phone'),box=d.boundingBox;
          return box && category && category.score>=settings.phone_conf_threshold ? [{...box,score:category.score}] : [];
        });
        phoneValid=true;add(phoneTimes,now);
      }catch{boxes=[];phoneValid=false;if(state.phone!=='unavailable')publish({phone:'unavailable'});}
    }
    const currentBoxes=phoneValid && now-lastPhone<=600 ? boxes : null;
    overlays={points,boxes:currentBoxes??[],width:v.videoWidth,height:v.videoHeight};
    let nearFace:boolean|null=null;
    if(points.length&&currentBoxes?.length){
      const xs=points.map(p=>p.x*v.videoWidth),ys=points.map(p=>p.y*v.videoHeight);
      const [x0,x1,y0,y1]=[Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys)];
      const w=x1-x0,h=y1-y0;
      nearFace=currentBoxes.some(box=>{
        const x=box.originX+box.width/2,y=box.originY+box.height/2;
        return x>=x0-w/2&&x<=x1+w/2&&y>=y0&&y<=y1+h*.65;
      });
    }
    const risk=machine.update(raw,currentBoxes===null?null:currentBoxes.length>0,now/1000,settings);
    if(raw.ear!==null&&raw.mar!==null&&raw.yaw!==null&&raw.pitch!==null&&currentBoxes!==null)validFrames++;
    events.push(...risk.ended);
    updateCalibration(raw,risk.state,now);
    processing.push({time:now,ms:performance.now()-began});
    while(processing[0].time<now-4000)processing.shift();
    if(now-lastPacket<1000/settings.chartHz && state.telemetry?.driver_state===risk.state)return;
    lastPacket=now;add(packetTimes,now);
    const latency=processing.map(frame=>frame.ms).sort((a,b)=>a-b);
    const timestamp=epochStart+(now-startedAt)/1000;
    const {ear,mar,pitch,yaw,roll}=risk.values;
    const packet:TelemetryPacket={
      timestamp,fps:rate(faceTimes)??0,session_id:id,session_started_at:epochStart,session_active:true,
      face_detected:points.length>0,monitoring_status:!points.length?'face_missing':currentBoxes===null?'phone_unavailable':'ready',
      source:'browser',driver_state:risk.state,alert_message:risk.description,ear,mar,pitch,yaw,roll,raw_signals:raw,
      eye_closed_duration:risk.durations[0],mouth_open_duration:risk.durations[1],distraction_duration:risk.durations[2],
      phone_detected:currentBoxes===null?null:currentBoxes.length>0,
      phone_confidence:currentBoxes?.length?Math.max(...currentBoxes.map(b=>b.score)):null,
      phone_near_face:nearFace,telemetry_receive_hz:rate(packetTimes),
      phone_visible_duration:currentBoxes===null?null:risk.durations[3],risk_cues:[...risk.cues],
      active_alert:risk.active?{event_type:risk.active.type,description:risk.active.description,timestamp:epochStart+risk.active.start-startedAt/1000}:null,
      perclos_pct:risk.perclos,perclos_valid_seconds:risk.observed,yawn_count:risk.yawns,
      thresholds:{...settings,ear_threshold:risk.threshold},
      modules:{mediapipe:state.face,yolo:state.phone==='available'?'available':'unavailable'},
      performance:{capture_fps:rate(cameraTimes),jpeg_fps:null,face_inference_hz:rate(faceTimes),phone_inference_hz:rate(phoneTimes),processing_ms:latency.reduce((sum,x)=>sum+x,0)/latency.length,processing_p95_ms:latency[Math.ceil(.95*latency.length)-1]},
      ev:{speed_kph:0,target_speed_kph:0,battery_pct:0,range_km:0,gear:'P',drive_mode:'SIM',power_kw:0,hazard_lights:false,hazard_blink_state:false,autonomous_braking:false,safety_intervention:'inactive'},
    };
    const severity=risk.state==='UNAVAILABLE'?null:risk.state==='NORMAL'?0:risk.state==='CRITICAL'?2:1;
    publish({telemetry:packet,history:[...state.history,{timestamp,ear,mar,yaw,pitch,severity}].slice(-605)});
  }
  frameRequest=requestAnimationFrame(frame);
}

if(typeof document!=='undefined'){
  window.addEventListener('pagehide',()=>stopBrowserMonitoring());
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden && (state.phase==='active'||state.phase==='starting'))stopBrowserMonitoring('Monitoring stopped when the tab was hidden.');
  });
}
