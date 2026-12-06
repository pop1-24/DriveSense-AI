import type { HistorySession, HistoryEvent } from '../services/history';

type Archive={sessions:HistorySession[];events:HistoryEvent[];nextId:number};
const key='drivesense-browser-records-v1';
const limit=250;
const newArchive=():Archive=>({sessions:[],events:[],nextId:1});
function read():Archive {
  const value=localStorage.getItem(key);
  return value ? JSON.parse(value) as Archive : newArchive();
}
export function records():Archive {
  return read();
}
export function storageStatus() {
  try {localStorage.setItem(key,JSON.stringify(read()));return true;} catch{return false;}
}
export function saveRecord(session:HistorySession, events:Omit<HistoryEvent,'id'|'session_id'>[]) {
  const archive=read();
  const sessions=[session,...archive.sessions.filter(s=>s.id!==session.id)].slice(0,limit);
  const ids=new Set(sessions.map(s=>s.id));
  const existing=archive.events.filter(e=>e.session_id!==session.id && ids.has(e.session_id));
  const next=events.map(e=>({...e,session_id:session.id,id:archive.nextId++}));
  localStorage.setItem(key,JSON.stringify({sessions,events:[...next,...existing],nextId:archive.nextId}));
}
export function clearRecords(){localStorage.removeItem(key);}
