import { browserMode } from '../services/mode';
import { useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, Clock3, Download, Filter, History, Shield, X } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import DashboardCharts from '../components/DashboardCharts';
import { Button, ChartPanel, DataTable, EmptyState, ErrorState, LoadingState, MetricCard, PageHeader, Panel, Status, TextInput } from '../components/ui';
import { useResource } from '../hooks/useResource';
import { alertLabel, dateRanges, formatDuration, formatTimestamp } from '../services/dashboard';
import { backendUrl } from '../services/backend';
import { reportParams, type Analytics, type HistoryEvent, type HistoryRange, type HistoryResult, type HistorySession, type Resource } from '../services/history';
import type { SessionSummary } from '../types';

function useRange(initial: HistoryRange) {
  const [range, setRange] = useState<HistoryRange>(initial);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  return { range, setRange, start, setStart, end, setEnd,
    valid: range !== 'custom' || (!!start && !!end && start <= end) };
}

type RangeProps = ReturnType<typeof useRange>;
function RangeControl({ range, setRange, start, setStart, end, setEnd, valid }: RangeProps) {
  return <div className="flex flex-wrap items-end gap-3">
    <label className="grid gap-2 text-xs font-medium">Date range (UTC)
      <select className="ds-input" value={range} onChange={(event) => setRange(event.target.value as HistoryRange)}>
        {dateRanges.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        <option value="custom">Custom range</option>
      </select>
    </label>
    {range === 'custom' && <>
      <TextInput id="range-start" label="Start date" type="date" value={start} onChange={(event) => setStart(event.target.value)} />
      <TextInput id="range-end" label="End date" type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
      {!valid && <p className="text-xs text-ev-muted">Choose a start and end date in order.</p>}
    </>}
  </div>;
}

function failed(message: string, retry: () => void) {
  return <div className="space-y-2"><ErrorState message={message} /><Button onClick={retry}>Retry</Button></div>;
}

const seconds = (value: number | null) => value === null ? '—' : value.toFixed(1) + ' s';

export function AnalyticsPage() {
  const filters = useRange('7d');
  const [selected, setSelected] = useState<string[]>([]);
  const { data, error, retry } = useResource<Analytics>(filters.valid ? '/api/analytics?' + reportParams(filters.range, filters.start, filters.end) : null);
  const totals = data?.totals;
  const sessions = useResource<HistoryResult>(filters.valid ? '/api/history/sessions?limit=50&' + reportParams(filters.range, filters.start, filters.end) : null);
  const completed = (sessions.data?.items as HistorySession[] | undefined)?.filter((row) => row.duration_seconds !== null) ?? [];
  const choice = completed.filter((row) => selected.includes(row.id));
  const rows = choice.length ? choice : completed.slice(0, 6);
  const severity = Object.entries(data?.severity_counts ?? {}).map(([level, count]) => ({ level, count }));

  return <div className="space-y-5">
    <PageHeader title="Analytics" description="Review recorded sessions, logged alerts, and stored heuristic scores." />
    <Panel className="p-4"><RangeControl {...filters} /></Panel>
    {filters.valid && (error ? failed(error, retry) : !data || !totals ? <LoadingState label="Loading session analytics…" /> : <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricCard icon={Activity} label="Recorded sessions" value={String(totals.sessions)} detail={totals.completed_sessions + ' finalized'} />
        <MetricCard icon={Clock3} label="Recorded session time" value={formatDuration(totals.session_seconds)} detail="Elapsed time from finalized sessions" />
        <MetricCard icon={Activity} label="Drowsiness warnings" value={String(totals.drowsiness)} detail="Eye closure and yawning" />
        <MetricCard icon={Filter} label="Distraction warnings" value={String(totals.distraction)} detail="Head pose and phone presence" />
        <MetricCard icon={AlertTriangle} label="Critical alerts" value={String(totals.critical)} detail="Counted separately from warnings" />
        <MetricCard icon={Clock3} label="Average logged event" value={seconds(data.average_event_seconds)} detail="Mean event duration" />
        <MetricCard icon={Clock3} label="Longest logged event" value={seconds(data.longest_event_seconds)} detail="Maximum event duration" />
        <MetricCard icon={Shield} label="Mean heuristic score" value={totals.average_safety_score === null ? '—' : totals.average_safety_score + ' / 100'} detail="Stored finalized scores" />
      </div>
      <p className="text-xs leading-6 text-ev-muted">Filters use UTC session starts and event timestamps. Custom end dates include the full UTC day. Verified live duration, historical input source, and time spent in each driver state are unavailable. The heuristic score summarizes recorded alerts.</p>
      <DashboardCharts data={data} />
      <div className="grid gap-4 xl:grid-cols-2">
        <ChartPanel title="Alert severity" description="Counts of saved events by severity">
          {severity.length ? <div className="h-52"><ResponsiveContainer width="100%" height="100%" minWidth={0}><BarChart data={severity}>
            <XAxis dataKey="level" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="count" name="Alerts" fill="#38BDF8" isAnimationActive={false} />
          </BarChart></ResponsiveContainer></div> : <EmptyState icon={AlertTriangle} title="No alerts in this range" description="Recorded warnings and critical alerts appear here." />}
        </ChartPanel>
        <ChartPanel title="Session comparison" description="Compare up to four finalized sessions. The default view shows the six latest.">
          {sessions.error ? failed(sessions.error, sessions.retry) : !sessions.data ? <LoadingState label="Loading sessions…" /> :
          !completed.length ? <EmptyState icon={Clock3} title="No finalized sessions" description="Complete a monitoring session to compare its recorded duration." /> : <>
            <div className="mb-3 flex flex-wrap gap-2"><label className="text-xs text-ev-muted">Add session
              <select className="ds-input mt-1" value="" disabled={choice.length >= 4} onChange={(event) => {
                const id = event.target.value;
                if (id) setSelected([...choice.map((item) => item.id), id]);
              }}><option value="">Choose date and ID</option>{completed.filter((item) => !selected.includes(item.id)).map((item) =>
                <option key={item.id} value={item.id}>{formatTimestamp(item.start_time)} · {item.id.slice(-6)}</option>)}</select>
            </label>{choice.map((item) => <Button key={item.id} onClick={() => setSelected(selected.filter((id) => id !== item.id))}>{item.id.slice(-6)} <X className="size-3" /></Button>)}</div>
            <div className="h-44"><ResponsiveContainer width="100%" height="100%" minWidth={0}><BarChart data={rows.map((item) => ({ id: item.id.slice(-6), minutes: Number((item.duration_seconds! / 60).toFixed(2)) }))}>
              <XAxis dataKey="id" /><YAxis /><Tooltip /><Bar dataKey="minutes" name="Recorded minutes" fill="#38BDF8" isAnimationActive={false} />
            </BarChart></ResponsiveContainer></div>
            <DataTable caption="Comparison session values" columns={['Session', 'Recorded time', 'Heuristic score']} empty="No sessions"
              rows={rows.map((item) => ({ id: item.id, cells: [item.id.slice(-6), formatDuration(item.duration_seconds!), item.safety_score ?? '—'] }))} />
          </>}
        </ChartPanel>
      </div>
    </>)}
  </div>;
}

function Details({ item, close }: { item: HistorySession | HistoryEvent; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const isEvent = 'event_type' in item;
  const session = useResource<SessionSummary>(isEvent ? null : '/api/session/' + encodeURIComponent(item.id) + '/summary?event_limit=30');
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="ds-dialog" aria-label="Record details" onCancel={(event) => { event.preventDefault(); close(); }}>
    <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">{isEvent ? alertLabel(item.event_type) : 'Session details'}</h2><Button aria-label="Close details" onClick={close}><X className="size-4" /></Button></div>
    {isEvent ? <dl className="mt-4 space-y-2 text-sm">
      <dt className="text-ev-muted">Recorded</dt><dd>{formatTimestamp(item.timestamp)}</dd>
      <dt className="text-ev-muted">Session</dt><dd className="break-all">{item.session_id}</dd>
      <dt className="text-ev-muted">Severity and duration</dt><dd>{item.severity} · {seconds(item.duration_sec)}</dd>
      <dt className="text-ev-muted">Details</dt><dd>{item.description || 'Unavailable'}</dd>
      <dt className="text-ev-muted">Stored peak metric · type-dependent</dt><dd>{item.peak_metric ?? 'Unavailable'}</dd>
      <dt className="text-ev-muted">Simulated speed</dt><dd>{item.vehicle_speed === null ? 'Unavailable' : item.vehicle_speed + ' km/h'}</dd>
    </dl> : <>
      <p className="mt-4 break-all font-mono text-xs text-ev-muted">{item.id}</p>
      <p className="mt-2 text-sm">{formatTimestamp(item.start_time)} · {item.duration_seconds === null ? 'Open record' : formatDuration(item.duration_seconds)}</p>
      <p className="mt-2 text-sm">Stored heuristic score: {item.safety_score ?? 'Unavailable'} · Logged events: {item.event_count}</p>
      <p className="text-xs text-ev-muted">Historical input source and verified tracking duration are unknown.</p>
      {session.error ? failed(session.error, session.retry) : !session.data ? <LoadingState label="Loading saved alerts…" /> :
        <ul className="mt-4 divide-y divide-ev-border text-sm">{session.data.events?.slice().reverse().map((event) =>
          <li className="py-2" key={event.id}>{alertLabel(event.event_type)} · {formatTimestamp(event.timestamp)}</li>)}</ul>}
    </>}
  </dialog>;
}

export function HistoryPage() {
  const range = useRange('all');
  const [resource, setResource] = useState<Resource>('sessions');
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [severity, setSeverity] = useState('');
  const [session, setSession] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [item, setItem] = useState<HistorySession | HistoryEvent | null>(null);
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);
  const params = reportParams(range.range, range.start, range.end);
  for (const [key, value] of Object.entries({ q: search, event_type: type, severity, session, sort })) if (value) params.set(key, value);
  const query = params.toString();
  useEffect(() => { setPage(1); setExportError(''); }, [query, resource]);
  const { data, error, retry } = useResource<HistoryResult>(range.valid ? '/api/history/' + resource + '?' + query + '&page=' + page : null);
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 15));
  const columns = resource === 'events' ? ['Time', 'Event', 'Severity', 'Duration', 'Session', 'Details'] : ['Started', 'Session', 'Duration', 'Status', 'Alerts', 'Details'];

  async function download() {
    setExporting(true);
    setExportError('');
    try {
      const response = browserMode
        ? new Response((await import('../vision/browserReports')).browserCsv(resource, params), {headers:{'Content-Type':'text/csv'}})
        : await fetch(backendUrl('/api/history/' + resource + '/csv?' + query));
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(failure?.detail || 'Export unavailable');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'drivesense-' + resource + '.csv';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) { setExportError((failure as Error).message); }
    finally { setExporting(false); }
  }

  return <div className="space-y-5">
    <PageHeader title="Event History" description="Search, inspect, and export recorded monitoring activity." actions={<Button disabled={!range.valid || !data?.total || exporting} onClick={() => void download()}><Download className="size-4" />{exporting ? 'Exporting…' : 'Export filtered CSV'}</Button>} />
    <Panel className="space-y-4 p-4">
      <div role="group" aria-label="History records" className="flex gap-2">{(['sessions','events'] as const).map((value) =>
        <Button key={value} aria-pressed={resource === value} variant={resource === value ? 'primary' : 'secondary'} onClick={() => setResource(value)}>{value === 'sessions' ? 'Sessions' : 'Detection events'}</Button>)}</div>
      <RangeControl {...range} />
      <div className="grid gap-3 sm:grid-cols-3">
        <TextInput id="history-search" label="Search records" value={search} onChange={(event) => setSearch(event.target.value)} />
        <TextInput id="history-session" label="Exact session ID" value={session} onChange={(event) => setSession(event.target.value)} />
        <label className="grid gap-2 text-xs font-medium">Sort<select className="ds-input" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="newest">Newest</option><option value="oldest">Oldest</option><option value="longest">Longest duration</option></select></label>
        {resource === 'events' && <>
          <label className="grid gap-2 text-xs font-medium">Event type<select className="ds-input" value={type} onChange={(event) => setType(event.target.value)}><option value="">All types</option>
            {['DROWSY_EYES','DROWSY_YAWN','DISTRACTED_HEAD_POSE','DISTRACTED_PHONE','CRITICAL_DROWSY','CRITICAL_DISTRACTED','CRITICAL_HIGH_SPEED_DROWSY','CRITICAL_COMBINED'].map((key) => <option key={key} value={key}>{alertLabel(key)}</option>)}</select></label>
          <label className="grid gap-2 text-xs font-medium">Severity<select className="ds-input" value={severity} onChange={(event) => setSeverity(event.target.value)}>
            <option value="">All severities</option><option value="warning">Warning</option><option value="critical">Critical</option><option value="unknown">Unknown</option></select></label>
        </>}
      </div>
    </Panel>
    {exportError && <ErrorState message={exportError} />}
    {range.valid && (error ? failed(error, retry) : !data ? <LoadingState label="Loading history…" /> :
      <Panel className="min-w-0 overflow-hidden">
        <DataTable caption={'Recorded ' + resource} columns={columns} empty={<EmptyState icon={History} title="No matching records" description="Change the date range or clear a filter." />}
          rows={data.items.map((row) => {
            const inspect = <Button onClick={() => setItem(row)}>Inspect</Button>;
            return { id: String(row.id), cells: 'event_type' in row
              ? [formatTimestamp(row.timestamp), alertLabel(row.event_type), <Status label={row.severity} tone={row.severity === 'critical' ? 'critical' : 'neutral'} />, seconds(row.duration_sec),
                <Button onClick={() => setSession(row.session_id)} title={row.session_id}>{row.session_id.slice(-8)}</Button>, inspect]
              : [formatTimestamp(row.start_time), <span title={row.id}>{row.id.slice(-12)}</span>, row.duration_seconds === null ? 'Not finalized' : formatDuration(row.duration_seconds),
                row.status, row.event_count, inspect] };
          })} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ev-border p-4">
          <span role="status" className="text-sm text-ev-muted">{data.total} records · Page {page} of {pages}</span>
          <div className="flex gap-2"><Button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button><Button disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button></div>
        </div>
      </Panel>)}
    {item && <Details item={item} close={() => setItem(null)} />}
  </div>;
}
