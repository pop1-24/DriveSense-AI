import { useEffect, useRef, useState } from 'react';
import { readPreferences } from '../services/preferences';
import { Camera, Gauge, List, Timer } from 'lucide-react';
import { AlertBanner } from '../components/AlertBanner';
import { CameraFeed } from '../components/CameraFeed';
import { DetectionStatus, DriverRisk, HeadOrientation, LiveSignals } from '../components/DriverIntelligence';
import { EVCockpit } from '../components/EVCockpit';
import { MonitoringActions } from '../components/Header';
import { SessionSummaryModal } from '../components/SessionSummaryModal';
import { SettingsModal } from '../components/SettingsModal';
import { TelemetryChart } from '../components/TelemetryChart';
import { EmptyState, ErrorState, PageHeader, Panel, Status } from '../components/ui';
import { useWebSocket } from '../hooks/useWebSocket';
import { backendUrl } from '../services/backend';
import { alertLabel } from '../services/dashboard';
import type { ActiveAlert, SessionSummary } from '../types';

const eventClock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function AlertTimeline({ record, alert, error }: { record: SessionSummary | null; alert?: ActiveAlert | null; error: boolean }) {
  const saved = record?.events ?? [];
  const current = alert && !saved.some((event) => event.timestamp === alert.timestamp && event.event_type === alert.event_type) ? alert : null;
  const entries = [
    ...(current ? [{ ...current, key: 'active', duration: null }] : []),
    ...saved.slice().reverse().map((event) => ({ ...event, key: String(event.id), duration: event.duration_sec })),
  ];
  return <Panel className="p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><List className="size-4 text-ev-accent" /> Session alert timeline</h2>
      <Status label={record?.event_count == null ? 'Count unavailable' : record.event_count + ' saved' + (current ? ' Â· 1 active' : '')} />
    </div>
    {error && <div className="mt-3"><ErrorState message="Saved alerts could not be loaded. Retrying automatically." /></div>}
    {entries.length === 0 && !error ? <EmptyState icon={List} title={record ? 'No alerts recorded' : 'Waiting for session data'}
      description={record ? 'Active alerts appear as they occur. Completed alerts are saved by the backend.' : 'Session history will appear when the backend responds.'} /> :
      <ol className="mt-3 max-h-80 divide-y divide-ev-border overflow-y-auto">
        {entries.map((event) => {
          const critical = event.event_type.startsWith('CRITICAL');
          return <li key={event.key} className="grid gap-2 py-3 sm:grid-cols-[1fr_auto]">
            <div><p className="text-sm font-medium">{alertLabel(event.event_type)}</p>
              <p className="mt-0.5 break-words text-xs text-ev-muted">{event.description}</p></div>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <time dateTime={new Date(event.timestamp * 1000).toISOString()} className="font-mono text-xs text-ev-muted">{eventClock.format(event.timestamp * 1000)}</time>
              <Status label={(critical ? 'Critical' : 'Warning') + (event.key === 'active' ? ' Â· active' : '')} tone={critical ? 'critical' : 'warning'} />
              {event.duration !== null && <span className="font-mono text-xs text-ev-muted">{event.duration.toFixed(1)} s</span>}
            </div>
          </li>;
        })}
      </ol>}
  </Panel>;
}

export default function LiveMonitoringPage() {
  const { telemetry, history, connectionStatus } = useWebSocket();
  const [showAlertDuration] = useState(() => readPreferences().showAlertDuration);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [record, setRecord] = useState<SessionSummary | null>(null);
  const [eventError, setEventError] = useState(false);
  const [actionError, setActionError] = useState('');
  const [pending, setPending] = useState(false);
  const action = useRef<AbortController | null>(null);
  useEffect(() => () => action.current?.abort(), []);

  const sessionId = telemetry?.session_id;
  const active = telemetry?.session_active ?? false;
  const connected = connectionStatus === 'connected';

  useEffect(() => {
    setRecord(null);
    setEventError(false);
    if (!sessionId) return;
    const controller = new AbortController();
    let timer: number | undefined;

    async function refresh() {
      try {
        const response = await fetch(backendUrl('/api/session/' + sessionId + '/summary?event_limit=30'), { signal: controller.signal });
        if (!response.ok) throw new Error('History unavailable');
        const data = await response.json() as SessionSummary;
        if (!controller.signal.aborted) {
          setRecord(data);
          setEventError(false);
        }
      } catch {
        if (!controller.signal.aborted) setEventError(true);
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 2500);
      }
    }

    void refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [sessionId, active]);

  async function runAction(path: '/api/session/start' | '/api/session/end' | '/api/ev/reset') {
    if (action.current) return;
    const controller = new AbortController();
    action.current = controller;
    setPending(true);
    setActionError('');
    try {
      const suffix = path === '/api/session/start' ? '?resume_only=true' : '';
      const response = await fetch(backendUrl(path + suffix), { method: 'POST', signal: controller.signal });
      if (!response.ok) throw new Error('Request failed');
      if (path === '/api/session/end') setSummary(await response.json() as SessionSummary);
      if (path === '/api/session/start') setSummary(null);
    } catch {
      if (!controller.signal.aborted) setActionError('The action could not be completed. Check the backend connection and try again.');
    } finally {
      action.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  const driverState = telemetry?.driver_state ?? 'UNAVAILABLE';
  const sessionStart = telemetry?.session_started_at ?? record?.start_time;
  const elapsed = active && sessionStart != null && telemetry && telemetry.monitoring_status !== 'stale'
    ? Math.max(0, Math.floor(telemetry.timestamp - sessionStart))
    : null;
  const time = elapsed === null ? null : Math.floor(elapsed / 60) + ':' + String(elapsed % 60).padStart(2, '0');

  const jpegFps = telemetry?.performance?.jpeg_fps;

  return <div className="space-y-5">
    <PageHeader title="Live Monitoring" description="Track driver signals, current alert level, and simulated EV response."
      actions={<MonitoringActions connected={connected && !!sessionId} active={active} pending={pending}
        onSession={() => void runAction(active ? '/api/session/end' : '/api/session/start')} onSettings={() => setSettingsOpen(true)} />} />
    <div className="flex flex-wrap items-center gap-2">
      <Status label={connected ? 'Telemetry connected' : connectionStatus === 'connecting' ? 'Connecting telemetry' : 'Telemetry reconnecting'} tone={connected ? 'success' : 'neutral'} />
      <Status label={!sessionId ? 'Session status unknown' : active ? 'Session active' : 'No active session'} tone={active ? 'info' : 'neutral'} />
      {time !== null && <span className="inline-flex items-center gap-1.5 rounded-md border border-ev-border px-2.5 py-1.5 font-mono text-xs"><Timer className="size-3.5 text-ev-accent" />{time} elapsed</span>}
      <Status label="EV simulation only" tone="info" />
    </div>
    {actionError && <ErrorState message={actionError} />}
    <AlertBanner state={driverState} message={telemetry?.alert_message ?? (connected ? 'Waiting for monitoring data' : 'Waiting for telemetry connection')}
      eyeClosedDuration={showAlertDuration ? telemetry?.eye_closed_duration ?? 0 : 0} distractionDuration={showAlertDuration ? telemetry?.distraction_duration ?? 0 : 0}
      phoneDetected={telemetry?.phone_detected ?? false} />
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        {connected ? <CameraFeed driverState={driverState} fps={jpegFps == null ? null : Math.round(jpegFps)} monitoringStatus={telemetry?.monitoring_status ?? 'starting'} /> :
          <Panel><EmptyState icon={Camera} title="Camera feed unavailable" description="The camera view will reconnect when the telemetry service returns." /></Panel>}
        <LiveSignals telemetry={telemetry} />
      </div>
      <div className="min-w-0 space-y-4">
        <DriverRisk telemetry={telemetry} disconnected={connectionStatus === 'disconnected'} />
        <HeadOrientation telemetry={telemetry} />
        <DetectionStatus telemetry={telemetry} />
      </div>
    </div>
    <TelemetryChart history={history} limits={telemetry?.thresholds} />
    <div className="grid gap-4 xl:grid-cols-2">
      <AlertTimeline record={record} alert={telemetry?.active_alert} error={eventError} />
      {telemetry?.ev ? <EVCockpit ev={telemetry.ev} onResetEV={() => void runAction('/api/ev/reset')} /> :
        <Panel><EmptyState icon={Gauge} title="Simulated telemetry unavailable" description="The vehicle simulator is waiting for backend telemetry." /></Panel>}
    </div>
    {summary && <SessionSummaryModal summary={summary} isOpen onClose={() => setSummary(null)}
      onRestartSession={() => void runAction('/api/session/start')} />}
    <SettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
  </div>;
}
