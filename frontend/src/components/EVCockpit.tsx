import { Battery, Gauge, AlertTriangle, Zap } from 'lucide-react';
import type { EVTelemetry } from '../types';
import { Button, Panel, Status } from './ui';

export function EVCockpit({ ev, onResetEV }: { ev: EVTelemetry; onResetEV: () => void }) {
  const metrics = [
    { title: 'Battery', value: ev.battery_pct.toFixed(1) + '%', icon: Battery },
    { title: 'Est. range', value: ev.range_km.toFixed(0) + ' km', icon: Gauge },
    { title: 'Motor power', value: ev.power_kw.toFixed(0) + ' kW', icon: Zap },
  ];
  return <Panel className="p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Simulated EV telemetry</h2>
      <Status label={ev.hazard_lights ? 'Simulated hazards active' : 'Simulation only'} tone={ev.hazard_lights && ev.hazard_blink_state ? 'warning' : 'info'} />
    </div>
    <div className="my-5 flex flex-wrap items-end justify-between gap-3 border-y border-ev-border py-4">
      <div><p className="text-xs text-ev-muted">Simulated speed</p><p className="font-mono text-4xl font-semibold">{ev.speed_kph.toFixed(0)} <span className="text-sm text-ev-muted">km/h</span></p></div>
      <div className="text-xs leading-6 text-ev-muted"><p>Cruise target <span className="font-mono text-ev-text">{ev.target_speed_kph} km/h</span></p><p>Gear <span className="font-mono text-ev-text">{ev.gear}</span></p></div>
    </div>
    {ev.autonomous_braking && <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ev-danger/35 bg-ev-danger/10 p-3">
      <p className="flex items-center gap-2 text-sm text-red-200"><AlertTriangle className="size-4" /> Simulated slowdown active</p>
      <Button onClick={onResetEV}>Reset simulation</Button>
    </div>}
    <dl className="grid grid-cols-3 gap-2">
      {metrics.map(({ title, value, icon: Icon }) => <div key={title} className="min-w-0 rounded-lg border border-ev-border bg-ev-bg/70 p-2 sm:p-3">
        <dt className="flex flex-wrap items-center gap-1.5 text-xs text-ev-muted"><Icon className="size-3.5 text-ev-accent" aria-hidden="true" />{title}</dt>
        <dd className="mt-1.5 break-words font-mono text-sm font-semibold sm:text-base">{value}</dd>
      </div>)}
    </dl>
  </Panel>;
}
