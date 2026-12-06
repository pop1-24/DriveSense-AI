import { useEffect, useState } from 'react';
import { Button, PageHeader, Panel } from '../components/ui';
import { audioAlert } from '../utils/audioAlert';
import { readPreferences, storePreferences } from '../services/preferences';
import { clearRecords } from '../vision/browserStore';
import { defaults, numericLimits } from '../vision/browserSettings';
import { applyBrowserSettings, useBrowserRuntime } from '../vision/browserRuntime';

export default function BrowserSettingsPage(){
  const {settings,phase}=useBrowserRuntime();
  const [draft,setDraft]=useState(settings);
  const [preferences,setPreferences]=useState(readPreferences);
  const [notice,setNotice]=useState('');
  const [confirm,setConfirm]=useState(false);
  const [cameras,setCameras]=useState<MediaDeviceInfo[]>([]);
  useEffect(()=>{setDraft(settings);},[settings]);
  useEffect(()=>{
    let active=true;
    navigator.mediaDevices?.enumerateDevices().then(devices=>{if(active)setCameras(devices.filter(d=>d.kind==='videoinput'&&d.deviceId));}).catch(()=>{});
    return ()=>{active=false;};
  },[phase]);
  function save(event:React.FormEvent){
    event.preventDefault();
    try{
      applyBrowserSettings(draft);storePreferences(preferences);
      audioAlert.configure(preferences.volume,preferences.cooldown);
      if(preferences.audible)void audioAlert.enable();else{audioAlert.isMuted=true;audioAlert.stopAll();}
      setNotice('Settings saved in this browser.');
    }catch(error){setNotice((error as Error).message);}
  }
  return <div className="space-y-4">
    <PageHeader title="Settings" description="Tune on-device detection and manage data stored in this browser." />
    <form className="space-y-4" onSubmit={save}>
      <Panel className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(numericLimits).map(([label,[min,max,step]])=>{
          const key=label as keyof typeof numericLimits;
          return <label key={key} className="grid gap-1 text-sm">{label.replaceAll('_',' ')}
            <input className="ds-input" type="number" required min={min} max={max} step={step} value={Number.isFinite(draft[key])?draft[key]:''}
              onChange={event=>setDraft({...draft,[key]:event.currentTarget.valueAsNumber})}/></label>;
        })}
      </Panel>
      <Panel className="space-y-3 p-4">
        <div className="flex flex-wrap gap-2">
          {[['Performance',8,2,480],['Balanced',12,3,640],['Detection-focused',16,4,640]].map(([name,faceHz,phoneHz,width])=>
            <Button key={name} onClick={()=>setDraft({...draft,faceHz:Number(faceHz),phoneHz:Number(phoneHz),width:Number(width)})}>{name}</Button>)}
        </div>
        <label className="grid gap-1 text-sm">Camera device
          <select className="ds-input" value={draft.camera} onChange={e=>setDraft({...draft,camera:e.target.value})}>
            <option value="">Default front-facing preference</option>{cameras.map((camera,i)=><option key={camera.deviceId} value={camera.deviceId}>{camera.label||'Camera '+(i+1)}</option>)}
          </select></label>
        <label className="grid gap-1 text-sm">Requested camera width
          <select className="ds-input" value={draft.width} onChange={e=>setDraft({...draft,width:Number(e.target.value)})}>
            {[480,640,960].map(size=><option key={size}>{size}</option>)}
          </select></label>
        <p className="text-xs text-ev-muted">Camera and resolution changes apply at the next session. Device names may appear only after permission. JPEG, SQLite and Python model settings are available in Local Python Mode.</p>
        <label className="flex gap-2"><input type="checkbox" checked={draft.mesh} onChange={e=>setDraft({...draft,mesh:e.target.checked})}/>Face contours</label>
        <label className="flex gap-2"><input type="checkbox" checked={draft.boxes} onChange={e=>setDraft({...draft,boxes:e.target.checked})}/>Phone boxes</label>
        <label className="flex gap-2"><input type="checkbox" checked={preferences.audible} onChange={e=>setPreferences({...preferences,audible:e.target.checked})}/>Alert audio</label>
        <label className="grid gap-1 text-sm">Alert volume<input type="range" min="0" max="1" step=".05" value={preferences.volume} onChange={e=>setPreferences({...preferences,volume:e.currentTarget.valueAsNumber})}/></label>
        <label className="grid gap-1 text-sm">Chart window
          <select className="ds-input" value={preferences.chartSeconds} onChange={e=>setPreferences({...preferences,chartSeconds:Number(e.target.value) as 30|60|120})}>
            {[30,60,120].map(size=><option key={size}>{size}</option>)}
          </select></label>
        <p>{draft.neutral?'Neutral calibration available':'No neutral reference saved'}</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={()=>setDraft({...draft,neutral:null})}>Clear calibration draft</Button>
          <Button onClick={()=>setDraft({...defaults})}>Load defaults</Button>
          <Button variant="primary" type="submit">Save settings</Button>
        </div>
      </Panel>
    </form>
    <Panel className="space-y-2 p-4"><h2 className="font-semibold">Browser storage</h2>
      <p className="text-sm text-ev-muted">Records stay on this browser profile. Export them before clearing.</p>
      <Button disabled={phase==='active'||phase==='starting'} onClick={()=>setConfirm(true)}>Clear browser records</Button>
      {confirm&&<div role="alert" className="flex flex-wrap items-center gap-2"><span>Delete all saved browser sessions and alerts?</span>
        <Button disabled={phase==='active'||phase==='starting'} onClick={()=>{try{clearRecords();setNotice('Browser records cleared.');setConfirm(false);}catch{setNotice('Browser storage could not be cleared.');}}}>Confirm deletion</Button>
        <Button onClick={()=>setConfirm(false)}>Cancel</Button></div>}
    </Panel>
    {notice&&<p role="status" className="text-sm text-ev-muted">{notice}</p>}
  </div>;
}
