import { browserMode } from '../services/mode';
import { readPreferences } from '../services/preferences';
import { lazy, Suspense, useState } from 'react';
import { Activity, AlertOctagon, ArrowRight, Camera, Clock3, Database, Eye, Radio, ScanFace, Shield, Smartphone } from 'lucide-react';

import { Button, ButtonLink, DataTable, ErrorState, MetricCard, PageHeader, Panel, Status } from '../components/ui';
import { useDashboard } from '../hooks/useDashboard';
import { useShellBackend } from '../layouts/AppShell';
import { alertLabel, dateRanges, formatDuration, formatTimestamp, type ComponentStatus, type DashboardStatus, type DateRange, type Overview } from '../services/dashboard';

const DashboardCharts = lazy(() => import('../components/DashboardCharts'));
const number = new Intl.NumberFormat();
const labels: Record<ComponentStatus, string> = {
  available: 'Available', active: 'Active', inactive: 'Inactive', unavailable: 'Unavailable', unknown: 'Unknown',
};

function HealthStrip({ connected, checking, status }: { connected: boolean; checking: boolean; status: DashboardStatus | null }) {
  const items = [
    { icon: Radio, name: browserMode ? 'Browser runtime' : 'Backend', value: connected ? 'available' : checking ? 'unknown' : 'unavailable' },
    { icon: Database, name: browserMode ? 'Browser storage' : 'Database', value: status?.database ?? 'unknown' },
    { icon: Camera, name: 'Camera', value: status?.camera ?? 'unknown' },
    { icon: ScanFace, name: 'MediaPipe', value: status?.mediapipe ?? 'unknown' },
    { icon: Smartphone, name: browserMode ? 'EfficientDet' : 'YOLO', value: status?.yolo ?? 'unknown' },
    { icon: Activity, name: 'WebSocket', value: 'inactive' },
  ] as const;
  return <Panel className="overflow-hidden">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ev-border px-4 py-3">
      <h2 className="text-sm font-semibold">System health</h2>
      <Status label={status?.session === 'active' ? 'Session active' : status?.session === 'inactive' ? 'No active session' : 'Session status unknown'}
        tone={status?.session === 'active' ? 'info' : 'neutral'} />
    </div>
    <dl className="grid grid-cols-2 divide-ev-border sm:grid-cols-3 xl:grid-cols-6 xl:divide-x">
      {items.map(({ icon: Icon, name, value }) => <div key={name} className="min-w-0 px-4 py-3">
        <dt className="flex items-center gap-2 text-xs font-medium text-ev-muted"><Icon className="size-4 text-ev-accent" aria-hidden="true" />{name}</dt>
        <dd className="mt-2"><Status label={name === 'WebSocket' ? (browserMode ? 'On-device' : 'Live view only') : labels[value]} tone={value === 'active' || value === 'available' ? 'success' : value === 'unavailable' ? 'warning' : 'neutral'} /></dd>
      </div>)}
    </dl>
  </Panel>;
}

function DashboardSkeleton() {
  return <div role="status" aria-label="Loading dashboard data" className="grid gap-4">
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
      {Array.from({ length: 6 }, (_, index) => <div key={index} className="h-28 animate-pulse rounded-xl border border-ev-border bg-ev-card motion-reduce:animate-none" />)}
    </div>
    <div className="grid gap-4 xl:grid-cols-2"><div className="h-64 animate-pulse rounded-xl bg-ev-card motion-reduce:animate-none" /><div className="h-64 animate-pulse rounded-xl bg-ev-card motion-reduce:animate-none" /></div>
  </div>;
}

function RecentActivity({ data }: { data: Overview }) {
  return <div className="grid gap-4 xl:grid-cols-[1fr_1.35fr]">
    <Panel className="min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h2 className="text-sm font-semibold">Recent sessions</h2><ButtonLink to="/history" variant="ghost">Event History <ArrowRight className="size-4" /></ButtonLink>
      </div>
      <DataTable caption="Recent monitoring sessions" columns={['Started (UTC)', 'Session time', 'Status']} empty="No sessions in the selected range."
        rows={data.recent_sessions.map((item) => ({ id: item.id, cells: [
          <><time className="whitespace-nowrap text-xs" dateTime={new Date(item.start_time * 1000).toISOString()}>{formatTimestamp(item.start_time)}</time><span className="block break-all font-mono text-xs text-ev-muted" title={item.id}>{item.id.slice(0, 16)}</span></>,
          item.duration_seconds === null ? 'Not finalized' : formatDuration(item.duration_seconds),
          <Status label={item.status === 'COMPLETED' ? 'Completed' : item.status === 'ACTIVE' ? 'Open record' : item.status} />,
        ] }))} />
    </Panel>

    <Panel className="min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h2 className="text-sm font-semibold">Recent alerts</h2><ButtonLink to="/history" variant="ghost">Event History <ArrowRight className="size-4" /></ButtonLink>
      </div>
      <DataTable caption="Recent driver alerts" columns={['Event', 'Recorded (UTC)', 'Severity']} empty="No logged alerts in the selected range."
        rows={data.recent_events.map((item) => ({ id: String(item.id), cells: [
          <><span className="font-medium">{alertLabel(item.event_type)}</span>{item.description && <span className="mt-0.5 block text-xs text-ev-muted">{item.description}</span>}</>,
          <time className="text-xs" dateTime={new Date(item.timestamp * 1000).toISOString()}>{formatTimestamp(item.timestamp)}</time>,
          <Status label={item.severity === 'critical' ? 'Critical' : item.severity === 'warning' ? 'Warning' : 'Unknown'}
            tone={item.severity === 'critical' ? 'critical' : item.severity === 'warning' ? 'warning' : 'neutral'} />,
        ] }))} />
    </Panel>
  </div>;
}

export function DashboardPage() {
  const [range, setRange] = useState<DateRange>(() => readPreferences().dashboardRange);
  const { state } = useShellBackend();
  const { data, failed, status, retry } = useDashboard(range, state);
  const totals = data?.totals;

  return <div className="space-y-5">
    <PageHeader title="Overview Dashboard" description="Inspect recorded sessions, driver alerts, and the current monitoring system status."
      actions={<ButtonLink to="/monitor">Open Live Monitoring <ArrowRight className="size-4" aria-hidden="true" /></ButtonLink>} />
    <HealthStrip connected={state === 'online'} checking={state === 'checking'} status={status} />
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div><h2 className="text-lg font-semibold tracking-tight">Monitoring summary</h2>
        <p className="mt-1 text-xs text-ev-muted">Session starts and event timestamps · UTC</p></div>
      <div className="flex flex-wrap gap-1 rounded-lg border border-ev-border bg-ev-card p-1" role="group" aria-label="Monitoring date range">
        {dateRanges.map(({ value, label }) => <Button key={value} variant={range === value ? 'secondary' : 'ghost'}
          className="min-h-8 px-2.5 py-1 text-xs" aria-pressed={range === value} onClick={() => setRange(value)}>{label}</Button>)}
      </div>
    </div>
    {state === 'offline' ? <div className="space-y-2">
      <ErrorState message="Backend offline. Reconnect FastAPI to view recorded sessions and alerts. Connection checks retry automatically." />
    </div> : failed ? <div className="space-y-2">
      <ErrorState message="Session records could not be loaded. Check storage availability and try again." />
      <Button onClick={retry}>Retry dashboard</Button>
    </div> : data && totals ? <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        <MetricCard icon={Activity} label="Recorded sessions" value={number.format(totals.sessions)} detail={totals.completed_sessions + ' finalized'} />
        <MetricCard icon={Clock3} label="Recorded session time" value={formatDuration(totals.session_seconds)} detail="Elapsed time from finalized sessions" />
        <MetricCard icon={Eye} label="Drowsiness events" value={number.format(totals.drowsiness)} detail="Eye closure and yawning warnings" />
        <MetricCard icon={ScanFace} label="Distraction events" value={number.format(totals.distraction)} detail="Head pose and phone warnings" />
        <MetricCard icon={AlertOctagon} label="Critical alerts" value={number.format(totals.critical)} detail="Counted separately from warnings" />
        <MetricCard icon={Shield} label="Mean session score" value={totals.average_safety_score === null ? '—' : totals.average_safety_score.toFixed(1) + ' / 100'}
          detail={totals.scored_sessions ? totals.scored_sessions + ' finalized sessions · heuristic' : 'No finalized session scores'} />
      </div>
      <p className="flex flex-wrap gap-x-6 gap-y-1 text-xs leading-5 text-ev-muted">
        <span>Verified live monitoring duration: unavailable</span><span>Historical session source: unknown</span>
      </p>
      <Suspense fallback={<div role="status" className="h-64 animate-pulse rounded-xl bg-ev-card motion-reduce:animate-none" aria-label="Loading charts" />}><DashboardCharts data={data} /></Suspense>
      <details className="rounded-xl border border-ev-border bg-ev-card px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">How the session score is calculated</summary>
        <p className="mt-2 max-w-3xl text-xs leading-6 text-ev-muted">Each completed session starts at 100. The calculation subtracts 5 per drowsiness warning, 4 per distraction warning, 15 per critical alert, and 2 per second the longest alert exceeds two seconds. The result is bounded to 0–100. The dashboard averages stored scores for completed sessions that started in the range. This heuristic summarizes recorded alerts and has no validated relationship to driver safety or tracking coverage.</p>
      </details>
      <RecentActivity data={data} />
    </> : <DashboardSkeleton />}
  </div>;
}
