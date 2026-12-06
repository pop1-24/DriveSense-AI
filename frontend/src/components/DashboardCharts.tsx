import { Activity, BarChart3, PieChart as PieIcon, Shield } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { alertLabel, type Overview } from '../services/dashboard';
import { ChartPanel, EmptyState } from './ui';

const palette = ['#38BDF8', '#F59E0B', '#A78BFA', '#2DD4BF', '#FB7185', '#A3E635', '#F472B6', '#94A3B8'];
const tick = { fill: '#94A3B8', fontSize: 11 };
const tooltip = { background: '#151E2E', border: '1px solid #2C3A50', borderRadius: 8 };

export default function DashboardCharts({ data }: { data: Omit<Overview, 'range'> }) {
  const axisDate = new Intl.DateTimeFormat('en', data.bucket_unit === 'hour'
    ? { hour: '2-digit', hourCycle: 'h23', timeZone: 'UTC' }
    : data.bucket_unit === 'month' ? { month: 'short', year: '2-digit', timeZone: 'UTC' }
    : { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const series = data.buckets.map((bucket) => ({ ...bucket, label: axisDate.format(new Date(bucket.period)) + (data.bucket_unit === 'hour' ? ':00' : '') }));
  const distribution = data.distribution.map((item, index) => ({
    ...item, label: alertLabel(item.event_type), color: palette[index % palette.length],
  }));
  const alerts = distribution.reduce((sum, count) => sum + count.count, 0);
  return <div className="grid gap-4 xl:grid-cols-2">
    <ChartPanel title="Monitoring activity" description="Sessions started by time bucket · UTC">
      {data.totals.sessions ? <div className="h-52 min-w-0" role="img" aria-label={data.totals.sessions + ' recorded sessions. Individual counts are listed beneath the chart.'}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={series} margin={{ top: 8, right: 12, bottom: 4, left: 6 }}>
            <CartesianGrid stroke="#2C3A50" vertical={false} />
            <XAxis dataKey="label" tick={tick} minTickGap={16} />
            <YAxis allowDecimals={false} width={52} tick={tick} label={{ value: 'Sessions', angle: -90, position: 'insideLeft', fill: '#94A3B8', fontSize: 11 }} />
            <Tooltip contentStyle={tooltip} cursor={{ fill: '#263750' }} />
            <Bar dataKey="sessions" name="Sessions" fill="#38BDF8" radius={[4, 4, 0, 0]} maxBarSize={34} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div> : <EmptyState icon={Activity} title="No sessions in this range" description="Completed and in-progress session records appear here after they are saved." />}
      {data.totals.sessions > 0 && <details className="mt-2 text-xs text-ev-muted">
        <summary className="cursor-pointer">View session counts</summary>
        <ul className="mt-2 grid max-h-32 gap-1 overflow-y-auto">{series.filter((point) => point.sessions > 0).map((point) => <li key={point.period}>{point.label} · {point.sessions} sessions</li>)}</ul>
      </details>}
    </ChartPanel>

    <ChartPanel title="Alert frequency" description="Logged events by event time · UTC">
      {alerts ? <>
        <div className="h-52 min-w-0" role="img" aria-label={alerts + ' logged alerts. Individual counts are listed beneath the chart.'}>
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart data={series} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
              <CartesianGrid stroke="#2C3A50" vertical={false} />
              <XAxis dataKey="label" tick={tick} minTickGap={16} />
              <YAxis allowDecimals={false} width={48} tick={tick} label={{ value: 'Alerts', angle: -90, position: 'insideLeft', fill: '#94A3B8', fontSize: 11 }} />
              <Tooltip contentStyle={tooltip} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line dataKey="alerts" name="All alerts" stroke="#94A3B8" strokeDasharray="4 3" dot={series.length === 1} isAnimationActive={false} />
              <Line dataKey="drowsiness" name="Drowsiness" stroke="#38BDF8" strokeWidth={2} dot={series.length === 1} isAnimationActive={false} />
              <Line dataKey="distraction" name="Distraction" stroke="#F59E0B" strokeWidth={2} dot={series.length === 1} isAnimationActive={false} />
              <Line dataKey="critical" name="Critical" stroke="#FB7185" strokeWidth={2} dot={series.length === 1} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <details className="mt-2 text-xs text-ev-muted">
          <summary className="cursor-pointer">View alert counts</summary>
          <ul className="mt-2 grid max-h-32 gap-1 overflow-y-auto">{series.filter((point) => point.alerts > 0).map((point) =>
            <li key={point.period}>{point.label} · {point.alerts} alerts · {point.drowsiness} drowsiness · {point.distraction} distraction · {point.critical} critical</li>)}</ul>
        </details>
      </> : <EmptyState icon={BarChart3} title="No logged alerts in this range" description="Drowsiness, distraction, and critical event counts appear when recorded." />}
    </ChartPanel>

    <ChartPanel title="Alert-type distribution" description="Share of recorded events in the selected period">
      {alerts ? <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="h-48 min-w-0" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <PieChart><Pie data={distribution} dataKey="count" nameKey="label" innerRadius="54%" outerRadius="83%" stroke="#151E2E" isAnimationActive={false}>
              {distribution.map(({ event_type, color }) => <Cell key={event_type} fill={color} />)}
            </Pie><Tooltip contentStyle={tooltip} /></PieChart>
          </ResponsiveContainer>
        </div>
        <ul className="grid gap-2 text-xs">{distribution.map((item) => <li key={item.event_type} className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><i className="size-2 shrink-0 rounded-sm" style={{ background: item.color }} />{item.label}</span>
          <span className="shrink-0 font-mono text-ev-muted">{item.count} · {Math.round(item.count / alerts * 100)}%</span>
        </li>)}</ul>
      </div> : <EmptyState icon={PieIcon} title="No alert types to compare" description="The distribution is calculated from saved events." />}
    </ChartPanel>

    <ChartPanel title="Session score trend" description="Mean stored heuristic score by session start · out of 100">
      {data.totals.scored_sessions ? <div className="h-52 min-w-0" role="img" aria-label={'Average scores from ' + data.totals.scored_sessions + ' completed sessions'}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart data={series} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
            <CartesianGrid stroke="#2C3A50" vertical={false} />
            <XAxis dataKey="label" tick={tick} minTickGap={16} />
            <YAxis domain={[0, 100]} width={42} tick={tick} />
            <Tooltip contentStyle={tooltip} />
            <Line dataKey="average_safety_score" name="Heuristic score" stroke="#A78BFA" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div> : <EmptyState icon={Shield} title="No completed session scores" description="Scores appear after a session has been finalized." />}
    </ChartPanel>
  </div>;
}
