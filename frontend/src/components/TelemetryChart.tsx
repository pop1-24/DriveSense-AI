import { useState } from 'react';
import { readPreferences } from '../services/preferences';
import { Activity } from 'lucide-react';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { HistoryPoint } from '../hooks/useWebSocket';
import type { SignalThresholds } from '../types';
import { Button, EmptyState, Panel } from './ui';

const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const timeLabel = (timestamp: number) => clock.format(timestamp * 1000);
const riskLabels = ['Clear', 'Warning', 'Critical'];

export function TelemetryChart({ history, limits }: { history: HistoryPoint[]; limits?: SignalThresholds }) {
  const [windowSeconds, setWindowSeconds] = useState<30 | 60 | 120>(() => readPreferences().chartSeconds);
  const end = history[history.length - 1]?.timestamp ?? 0;
  const start = end - windowSeconds;
  const visible = history.filter((point) => point.timestamp >= start);
  const plots = [
    { title: 'Eye aspect ratio', units: 'Ratio', series: [{ key: 'ear', label: 'EAR', color: '#38BDF8' }], limits: [limits?.ear_threshold] },
    { title: 'Mouth aspect ratio', units: 'Ratio', series: [{ key: 'mar', label: 'MAR', color: '#2DD4BF' }], limits: [limits?.mar_threshold] },
    { title: 'Head orientation', units: 'Degrees', series: [{ key: 'yaw', label: 'Yaw', color: '#38BDF8' }, { key: 'pitch', label: 'Pitch', color: '#A78BFA' }],
      limits: limits ? [-limits.yaw_threshold_deg, limits.yaw_threshold_deg, limits.pitch_up_threshold_deg, limits.pitch_down_threshold_deg] : [] },
    { title: 'Rule-based alert severity', units: 'Level', series: [{ key: 'severity', label: 'Severity', color: '#FBBF24' }], limits: [] },
  ] as const;

  return <Panel className="p-4 sm:p-5">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-semibold">Live signal graphs</h2><p className="mt-1 text-xs text-ev-muted">Dashed lines show configured thresholds. Gaps mark unavailable samples.</p></div>
      <div role="group" aria-label="Live chart time window" className="flex gap-1 rounded-lg border border-ev-border bg-ev-bg p-1">
        {([30, 60, 120] as const).map((seconds) => <Button key={seconds} variant={seconds === windowSeconds ? 'secondary' : 'ghost'}
          className="min-h-8 px-2 py-1 text-xs" aria-pressed={seconds === windowSeconds} onClick={() => setWindowSeconds(seconds)}>{seconds} s</Button>)}
      </div>
    </div>
    {!visible.some((point) => point.ear !== null || point.severity !== null) ?
      <EmptyState icon={Activity} title="Waiting for usable samples" description="Charts fill as the backend reports valid live signals." /> :
      <div className="grid gap-3 lg:grid-cols-2">{plots.map((plot) => <section key={plot.title} className="min-w-0 rounded-lg border border-ev-border bg-ev-bg/60 p-3">
        <h3 className="text-sm font-semibold">{plot.title} <span className="ml-1 text-xs font-normal text-ev-muted">· {plot.units}</span></h3>
        {plot.limits.length > 0 && <p className="mt-1 text-[11px] text-ev-muted">
          {plot.units === 'Degrees' && limits ? 'Yaw ±' + limits.yaw_threshold_deg + '° · Pitch ' + limits.pitch_up_threshold_deg + '° / +' + limits.pitch_down_threshold_deg + '°'
            : plot.limits[0] === undefined ? 'Threshold unavailable' : 'Threshold ' + plot.limits[0]}
        </p>}
        <div className="mt-2 h-40 min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart data={visible} margin={{ top: 8, right: 8, bottom: 3, left: 4 }}>
              <CartesianGrid stroke="#2C3A50" vertical={false} />
              <XAxis type="number" dataKey="timestamp" domain={[start, end]} allowDataOverflow tickFormatter={timeLabel} minTickGap={16} tick={{ fontSize: 10, fill: '#94A3B8' }} />
              <YAxis width={46} domain={plot.units === 'Level' ? [0, 2] : ['auto', 'auto']} ticks={plot.units === 'Level' ? [0, 1, 2] : undefined}
                tickFormatter={(value) => plot.units === 'Level' ? riskLabels[value] : String(value)} tick={{ fontSize: 10, fill: '#94A3B8' }} />
              <Tooltip labelFormatter={(value) => timeLabel(Number(value))} formatter={(value) => plot.units === 'Level' ? riskLabels[Number(value)] : Number(value).toFixed(2)}
                contentStyle={{ background: '#151E2E', borderColor: '#2C3A50' }} />
              {plot.series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {Array.from(new Set<number | undefined>(plot.limits)).map((limit) => limit === undefined ? null :
                <ReferenceLine key={limit} y={limit} stroke="#FBBF24" strokeDasharray="4 3" ifOverflow="extendDomain" />)}
              {plot.series.map((series) => <Line key={series.key} type={plot.units === 'Level' ? 'stepAfter' : 'linear'} dataKey={series.key}
                name={series.label} stroke={series.color} strokeWidth={2} dot={visible.length === 1} connectNulls={false} isAnimationActive={false} />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>)}</div>}
  </Panel>;
}
