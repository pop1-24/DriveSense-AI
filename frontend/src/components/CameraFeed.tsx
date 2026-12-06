import { memo, useEffect, useRef, useState } from 'react';
import { Camera, Cpu, Crosshair, Eye, Maximize, Minimize, RefreshCw, Smartphone } from 'lucide-react';
import { backendUrl } from '../services/backend';
import type { DriverState, StreamerToggles } from '../types';
import { Button, ErrorState, Panel, Status } from './ui';

const overlays = [
  { key: 'show_mesh', label: 'Mesh', icon: Eye },
  { key: 'show_pose_axes', label: '3D Pose', icon: Crosshair },
  { key: 'show_yolo', label: 'YOLO', icon: Smartphone },
  { key: 'force_synthetic', label: 'Synthetic', icon: Cpu },
] as const;

async function updateToggles(updates: Partial<StreamerToggles>, signal?: AbortSignal) {
  const response = await fetch(backendUrl('/api/toggles'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(updates), signal,
  });
  if (!response.ok) throw new Error('Camera settings request failed');
  return await response.json() as StreamerToggles;
}

export const CameraFeed = memo(function CameraFeed({ driverState, fps, monitoringStatus }: { driverState: DriverState; fps: number | null; monitoringStatus: string }) {
  const viewport = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLImageElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [streamKey, setStreamKey] = useState(0);
  const [imageFailed, setImageFailed] = useState(false);
  const [settings, setSettings] = useState<StreamerToggles | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [controlsRequest, setControlsRequest] = useState(0);

  useEffect(() => {
    const image = video.current;
    if (!image) return;
    const source = image.getAttribute('src');
    const disconnect = () => image.removeAttribute('src');
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted && source) image.setAttribute('src', source);
    };
    // A cached document can keep the stream open after browser-level navigation.
    window.addEventListener('pagehide', disconnect);
    window.addEventListener('pageshow', resume);
    return () => {
      window.removeEventListener('pagehide', disconnect);
      window.removeEventListener('pageshow', resume);
      if (!image.isConnected) disconnect();
    };
  }, [streamKey, imageFailed]);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    updateToggles({}, controller.signal).then((next) => {
      if (!controller.signal.aborted) setSettings(next);
    }).catch(() => {
      if (!controller.signal.aborted) setError('Camera controls could not be loaded.');
    });
    return () => controller.abort();
  }, [controlsRequest]);

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === viewport.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    if (!imageFailed) return;
    const timer = window.setTimeout(reloadStream, 2000);
    return () => window.clearTimeout(timer);
  }, [imageFailed]);

  function reloadStream() {
    setImageFailed(false);
    setStreamKey((previous) => previous + 1);
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement === viewport.current) await document.exitFullscreen();
      else await viewport.current?.requestFullscreen();
    } catch {
      setError('Fullscreen could not be opened in this browser.');
    }
  }

  async function toggle(key: keyof StreamerToggles) {
    if (!settings) return;
    setPending(true);
    setError('');
    try {
      const next = await updateToggles({ [key]: !settings[key] });
      setSettings(next);
    } catch {
      setError('Could not read or update camera controls. Try again.');
    } finally {
      setPending(false);
    }
  }

  const synthetic = monitoringStatus === 'synthetic' || monitoringStatus === 'camera_unavailable';
  return <Panel className="overflow-hidden">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ev-border px-4 py-3">
      <h2 className="flex items-center gap-2 font-semibold"><Camera className="size-4 text-ev-accent" aria-hidden="true" /> Cabin camera</h2>
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs text-ev-muted">{fps !== null && monitoringStatus !== 'stale' ? fps.toFixed(1) + ' JPEG FPS' : 'â€” JPEG FPS'}</span>
        <Button variant="ghost" aria-label="Reload video stream" className="min-h-8 px-2" onClick={reloadStream}>
          <RefreshCw className="size-4" />
        </Button>
        <Button variant="ghost" aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen camera'} disabled={!document.fullscreenEnabled} className="min-h-8 px-2" onClick={toggleFullscreen}>
          {fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
        </Button>
      </div>
    </div>
    <div ref={viewport} className="relative aspect-[4/3] bg-[#080d16] fullscreen:h-screen fullscreen:w-screen">
      {!imageFailed && <img ref={video} src={backendUrl('/video_feed?t=' + streamKey)} alt="Driver monitoring camera feed"
        className="h-full w-full object-contain" onError={() => setImageFailed(true)} />}
      {imageFailed && <p className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-ev-muted">Video stream interrupted. Reconnectingâ€¦</p>}
      <div className="absolute inset-x-3 top-3 flex flex-wrap gap-2">
        <Status label={driverState === 'UNAVAILABLE' ? 'Tracking unavailable' : driverState} tone={driverState === 'CRITICAL' ? 'critical' : 'neutral'} />
        {synthetic && <Status label={monitoringStatus === 'camera_unavailable' ? 'Camera unavailable Â· synthetic preview' : 'Synthetic preview'} tone="info" />}
        {monitoringStatus === 'stale' && <Status label="Video may be stale" tone="warning" />}
        {fullscreen && <Button aria-label="Exit fullscreen" variant="secondary" onClick={toggleFullscreen}><Minimize className="size-4" /></Button>}
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2 border-t border-ev-border p-3">
      <span className="mr-1 text-xs font-medium text-ev-muted">Camera controls</span>
      {overlays.map(({ key, label, icon: Icon }) => <Button key={key} variant={settings?.[key] ? 'secondary' : 'ghost'} aria-pressed={settings ? settings[key] : undefined}
        disabled={pending || !settings} className="min-h-8 px-2 py-1 text-xs" onClick={() => void toggle(key)}><Icon className="size-3.5" />{label}</Button>)}
    </div>
    {error && <div className="space-y-2 p-3 pt-0"><ErrorState message={error} />
      {!settings && <Button onClick={() => setControlsRequest((previous) => previous + 1)}>Retry camera controls</Button>}
    </div>}
  </Panel>;
});
