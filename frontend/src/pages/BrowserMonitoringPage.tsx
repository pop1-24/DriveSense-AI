import { useEffect, useRef } from 'react';
import { Camera } from 'lucide-react';
import { AlertBanner } from '../components/AlertBanner';
import { DetectionStatus, DriverRisk, HeadOrientation, LiveSignals } from '../components/DriverIntelligence';
import { MonitoringActions } from '../components/Header';
import { SessionSummaryModal } from '../components/SessionSummaryModal';
import { TelemetryChart } from '../components/TelemetryChart';
import { Button, ButtonLink, EmptyState, PageHeader, Panel, Status } from '../components/ui';
import { alertLabel } from '../services/dashboard';
import { audioAlert } from '../utils/audioAlert';
import { beginNeutralCalibration, dismissSummary, getOverlays, startBrowserMonitoring, stopBrowserMonitoring, useBrowserRuntime } from '../vision/browserRuntime';

const contours=[[33,160,158,133,153,144],[362,385,387,263,373,380],[61,81,13,311,291,402,14,178]];
function BrowserVideo({stream}:{stream:MediaStream}){
  const video=useRef<HTMLVideoElement>(null),canvas=useRef<HTMLCanvasElement>(null),panel=useRef<HTMLDivElement>(null);
  const {settings}=useBrowserRuntime();
  useEffect(()=>{
    const element=video.current!;
    element.srcObject=stream;
    void element.play().catch(()=>{});
    return ()=>{element.srcObject=null;};
  },[stream]);
  useEffect(()=>{
    let frame=0;
    const draw=()=>{
      const layer=canvas.current,context=layer?.getContext('2d'),overlay=getOverlays();
      if(layer&&context&&overlay.width>0&&overlay.height>0){
        if(layer.width!==overlay.width)layer.width=overlay.width;
        if(layer.height!==overlay.height)layer.height=overlay.height;
        context.clearRect(0,0,layer.width,layer.height);context.lineWidth=2;
        if(settings.mesh&&overlay.points.length){
          context.strokeStyle='#38bdf8';
          for(const indices of contours){
            context.beginPath();
            indices.forEach((index,i)=>{
              const point=overlay.points[index];
              if(i===0)context.moveTo(point.x*layer.width,point.y*layer.height);
              else context.lineTo(point.x*layer.width,point.y*layer.height);
            });
            context.closePath();context.stroke();
          }
        }
        if(settings.boxes){
          context.strokeStyle='#f59e0b';context.fillStyle='#f59e0b';context.font='14px sans-serif';
          for(const b of overlay.boxes){
            context.strokeRect(b.originX,b.originY,b.width,b.height);
            context.fillText('Phone '+Math.round(b.score*100)+'%',b.originX,Math.max(14,b.originY-4));
          }
        }
      }
      frame=requestAnimationFrame(draw);
    };
    frame=requestAnimationFrame(draw);
    return ()=>cancelAnimationFrame(frame);
  },[settings.mesh,settings.boxes]);
  return <Panel className="overflow-hidden">
    <div ref={panel} className="relative bg-black">
      <video ref={video} muted autoPlay playsInline aria-label="Browser camera preview" className="w-full" />
      <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" />
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 p-3"><Status label="Camera access active" tone="success" />
      <Button onClick={()=>void (document.fullscreenElement ? document.exitFullscreen() : panel.current?.requestFullscreen())?.catch(()=>{})}>Toggle fullscreen</Button></div>
  </Panel>;
}

export default function BrowserMonitoringPage(){
  const runtime=useBrowserRuntime();
  const {telemetry,phase,history,summary}=runtime;
  const active=phase==='active',waiting=phase==='starting';
  const driver=telemetry?.driver_state??'UNAVAILABLE';
  useEffect(()=>{audioAlert.playAlert(driver);return ()=>{if(driver==='UNAVAILABLE')audioAlert.stopAll();};},[driver]);
  useEffect(()=>()=>audioAlert.stopAll(),[]);
  const elapsed=runtime.started&&telemetry?Math.floor(Math.max(0,telemetry.timestamp-runtime.started)):null;
  return <div className="space-y-5">
    <PageHeader title="Live Monitoring" description="Browser AI processes your camera on this device. Only session summaries and alerts are saved locally."
      actions={<><MonitoringActions connected={!waiting} active={active} pending={waiting} onSession={()=>active?stopBrowserMonitoring():void startBrowserMonitoring()} onSettings={beginNeutralCalibration} />
        {waiting&&<Button onClick={()=>stopBrowserMonitoring('Camera start cancelled')}>Cancel camera start</Button>}</>} />
    <p className="text-xs text-ev-muted">Starting camera inference loads provider models. The MediaPipe SDK may send usage and performance metrics. <a className="text-ev-accent underline" href="/licenses/mediapipe/NOTICE" target="_blank" rel="noreferrer">Provider privacy notice</a></p>
    <div className="flex flex-wrap gap-2" role="status"><Status label={runtime.message} tone={phase==='error'?'critical':'info'} />
      <Status label={elapsed===null?'Session duration unavailable':elapsed+' s elapsed'} />
      <Status label="EV simulation only" /></div>
    <AlertBanner state={driver} message={telemetry?.alert_message??runtime.message} eyeClosedDuration={telemetry?.eye_closed_duration??0}
      distractionDuration={telemetry?.distraction_duration??0} phoneDetected={telemetry?.phone_detected??false} />
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        {runtime.stream?<BrowserVideo stream={runtime.stream}/>:<Panel><EmptyState icon={Camera} title="Camera inactive"
          description="Select Start Session to grant camera access. Monitor while stationary." /></Panel>}
        <LiveSignals telemetry={telemetry}/>
      </div>
      <div className="min-w-0 space-y-4">
        <DriverRisk telemetry={telemetry} disconnected={false}/>
        <HeadOrientation telemetry={telemetry}/>
        <DetectionStatus telemetry={telemetry}/>
      </div>
    </div>
    <TelemetryChart history={history} limits={telemetry?.thresholds}/>
    <Panel className="space-y-2 p-4">
      <h2 className="font-semibold">Session alert timeline</h2>
      <p className="text-sm text-ev-muted">{telemetry?.active_alert?alertLabel(telemetry.active_alert.event_type)+' · active':'No active alert'}. Finalized episodes appear in Event History after stopping.</p>
      <ButtonLink to="/simulator">Open EV simulator</ButtonLink>
    </Panel>
    {summary&&<SessionSummaryModal summary={summary} isOpen onClose={dismissSummary} onRestartSession={()=>void startBrowserMonitoring()}/>}
  </div>;
}
