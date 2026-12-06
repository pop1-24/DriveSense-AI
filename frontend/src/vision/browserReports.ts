import type { DashboardStatus, Overview } from '../services/dashboard';
import type { Analytics, HistoryEvent, HistorySession } from '../services/history';
import { browserSnapshot } from './browserRuntime';
import { records, storageStatus } from './browserStore';

const DAY=86400;
function rangeBounds(query:URLSearchParams,now:number){
  const range=query.get('range')??'7d';
  const today=Math.floor(now/DAY)*DAY;
  if(range==='custom'){
    const start=Date.parse((query.get('start')??'')+'T00:00:00Z')/1000;
    const end=Date.parse((query.get('end')??'')+'T00:00:00Z')/1000+DAY;
    if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end)throw new Error('Choose a valid date range.');
    return [start,end] as const;
  }
  return [range==='all'?0:today-(range==='30d'?29:range==='7d'?6:0)*DAY,now+1] as const;
}
const round=(n:number)=>Math.round(n*100)/100;
function counts(events:HistoryEvent[]){
  return {
    drowsiness:events.filter(x=>x.event_type.startsWith('DROWSY')).length,
    distraction:events.filter(x=>x.event_type.startsWith('DISTRACTED')).length,
    critical:events.filter(x=>x.event_type.startsWith('CRITICAL')).length,
  };
}
const scores=(sessions:HistorySession[])=>sessions.flatMap(s=>s.safety_score===null?[]:[s.safety_score]);
const average=(xs:number[])=>xs.length?round(xs.reduce((a,b)=>a+b,0)/xs.length):null;
const seconds=(ss:HistorySession[])=>ss.reduce((sum,s)=>sum+(s.duration_seconds??0),0);
const dateKey=(timestamp:number,unit:Overview['bucket_unit'])=>new Date(timestamp*1000).toISOString().slice(0,unit==='hour'?13:unit==='day'?10:7)+(unit==='hour'?':00:00Z':unit==='month'?'-01':'');
export function aggregate(query:URLSearchParams, now=Date.now()/1000):Analytics {
  const [start,end]=rangeBounds(query,now), archive=records();
  const sessions=archive.sessions.filter(s=>s.start_time>=start&&s.start_time<end).sort((a,b)=>b.start_time-a.start_time);
  const events=archive.events.filter(e=>e.timestamp>=start&&e.timestamp<end).sort((a,b)=>b.timestamp-a.timestamp);
  const range=(query.get('range')??'7d') as Analytics['range'];
  const unit=range==='today'?'hour':range==='all'||end-start>60*DAY?'month':'day';
  const labels=new Set([...sessions.map(s=>dateKey(s.start_time,unit)),...events.map(e=>dateKey(e.timestamp,unit))]);
  if(start>0){
    const step=unit==='hour'?3600:unit==='day'?DAY:28*DAY;
    for(let point=start;point<end && labels.size<730;point+=step)labels.add(dateKey(point,unit));
  }
  const distribution=[...new Set(events.map(e=>e.event_type))].map(event_type=>({event_type,count:events.filter(e=>e.event_type===event_type).length}));
  return {range,bucket_unit:unit,totals:{sessions:sessions.length,completed_sessions:sessions.filter(s=>s.status==='COMPLETED').length,
    session_seconds:seconds(sessions),...counts(events),average_safety_score:average(scores(sessions)),scored_sessions:scores(sessions).length},
    buckets:[...labels].sort().map(period=>{
      const ss=sessions.filter(s=>dateKey(s.start_time,unit)===period),es=events.filter(e=>dateKey(e.timestamp,unit)===period);
      return {period,sessions:ss.length,session_seconds:seconds(ss),alerts:es.length,...counts(es),average_safety_score:average(scores(ss))};
    }),
    distribution,recent_sessions:sessions.slice(0,6),
    recent_events:events.slice(0,8).map(e=>({...e,description:e.description??'',severity:e.severity==='critical'?'critical':'warning'})),
    average_event_seconds:average(events.map(e=>e.duration_sec)),
    longest_event_seconds:events.length?Math.max(...events.map(e=>e.duration_sec)):null,
    severity_counts:Object.fromEntries([...new Set(events.map(e=>e.severity))].map(s=>[s,events.filter(e=>e.severity===s).length])),
  };
}

function filtered(resource:'events'|'sessions',query:URLSearchParams){
  const [start,end]=rangeBounds(query,Date.now()/1000);
  const lookup=query.get('q')?.trim().toLowerCase()??'';
  const session=query.get('session'), type=query.get('event_type'), severity=query.get('severity');
  const archive=records();
  const entries=resource==='sessions'
    ? archive.sessions.filter(row=>row.start_time>=start&&row.start_time<end&&row.id.toLowerCase().includes(lookup)&&(!session||row.id===session))
    : archive.events.filter(row=>row.timestamp>=start&&row.timestamp<end&&
      (!session||row.session_id===session)&&(!type||row.event_type===type)&&(!severity||row.severity===severity)&&
      [row.session_id,row.event_type,row.description??''].join(' ').toLowerCase().includes(lookup));
  const stamp=(row:HistoryEvent|HistorySession)=>'timestamp'in row?row.timestamp:row.start_time;
  const duration=(row:HistoryEvent|HistorySession)=>('timestamp'in row?row.duration_sec:row.duration_seconds)??0;
  const order=query.get('sort');
  return entries.sort((a,b)=>order==='oldest'?stamp(a)-stamp(b):order==='longest'?duration(b)-duration(a):stamp(b)-stamp(a));
}

function csvCell(value:unknown) {
  let cell=value==null?'':String(value);
  if(typeof value==='string' && /^[\\s]*[=+@-]|^[\\t\\r\\n]/.test(cell))cell="'"+cell;
  return '"'+cell.replaceAll('"','""')+'"';
}
export function browserCsv(resource:'events'|'sessions',query:URLSearchParams) {
  const columns=resource==='events'
    ? ['id','timestamp','session_id','event_type','severity','duration_sec','peak_metric','description','vehicle_speed']
    : ['id','start_time','end_time','duration_seconds','safety_score','status','event_count'];
  const timestamps=new Set(['timestamp','start_time','end_time']);
  return [columns.map(col=>col+(timestamps.has(col)?'_utc':'')).join(','),
    ...filtered(resource,query).map(row=>columns.map(col=>{
      const value=(row as unknown as Record<string,unknown>)[col];
      return csvCell(timestamps.has(col)&&typeof value==='number'?new Date(value*1000).toISOString():value);
    }).join(','))].join('\r\n');
}

export function browserStatus():DashboardStatus {
  const runtime=browserSnapshot();
  return {database:storageStatus()?'available':'unavailable',camera:runtime.stream?'active':runtime.phase==='error'?'unavailable':'inactive',
    mediapipe:runtime.face,yolo:runtime.phone,session:runtime.started?'active':'inactive',session_id:runtime.telemetry?.session_id??null};
}

export async function browserRequest<T>(path:string):Promise<T>{
  const {pathname,searchParams}=new URL(path,'https://local.invalid');
  if(pathname==='/api/dashboard/overview'||pathname==='/api/analytics')return aggregate(searchParams) as T;
  if(pathname==='/api/dashboard/status')return browserStatus() as T;
  if(pathname==='/api/history/sessions'||pathname==='/api/history/events'){
    const rows=filtered(pathname.endsWith('events')?'events':'sessions',searchParams);
    const limit=Number(searchParams.get('limit')??15), offset=(Number(searchParams.get('page')??1)-1)*limit;
    return {total:rows.length,items:rows.slice(offset,offset+limit)} as T;
  }
  const detail=pathname.match(/^\/api\/session\/([^/]+)\/summary$/);
  if(detail){
    const archive=records();
    const session=archive.sessions.find(row=>row.id===decodeURIComponent(detail[1]));
    if(!session)throw new Error('Session record unavailable.');
    const events=archive.events.filter(row=>row.session_id===session.id).slice(0,30)
      .map(row=>({...row,peak_metric:row.peak_metric??0,description:row.description??'',vehicle_speed:row.vehicle_speed??0}));
    return {...session,session_id:session.id,event_count:session.event_count,events} as T;
  }
  throw new Error('This operation requires Local Python Mode.');
}
