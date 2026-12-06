import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, Battery, Gauge, Power, Radio, Shield, Volume2, VolumeX } from 'lucide-react';
import { Button, DataTable, EmptyState, MetricCard, PageHeader, Panel, Status } from '../components/ui';
import { browserMode } from '../services/mode';
import { useBrowserRuntime } from '../vision/browserRuntime';
import { useWebSocket } from '../hooks/useWebSocket';
import { advanceSpeed, liveScenario, safetyResponse, scenarios, type Scenario } from '../services/simulation';
import { AudioAlertManager } from '../utils/audioAlert';

const number = (value: number | null, unit: string) => value === null ? '—' : Math.round(value) + unit;
const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
type Message = { timestamp: number; source: string; driver: string; severity: string; response: string; request: number | null };

function Speedometer({ speed }: { speed: number | null }) {
  const value = speed === null ? 0 : Math.max(0, Math.min(160, speed));
  return <div className="relative mx-auto w-full max-w-[22rem]">
    <svg viewBox="0 -24 320 228" className="w-full" aria-hidden="true">
      <path d="M49 171 A126 126 0 1 1 271 171" pathLength="100" stroke="#2C3A50" strokeWidth="12" fill="none" />
      {speed !== null && <path d="M49 171 A126 126 0 1 1 271 171" pathLength="100" stroke="#38BDF8" strokeWidth="12" fill="none"
        strokeDasharray={value / 1.6 + ' 100'} className="transition-[stroke-dasharray] duration-200 motion-reduce:transition-none" />}
      {[0, 20, 40, 60, 80, 100, 120, 140, 160].map((tick) => {
        const angle = (151 + tick * 238 / 160) * Math.PI / 180;
        return <text key={tick} x={160 + 103 * Math.cos(angle)} y={111 + 103 * Math.sin(angle)}
          textAnchor="middle" dominantBaseline="middle" fill="#94A3B8" fontSize="11" className="font-mono">{tick}</text>;
      })}
    </svg>
    <div className="absolute inset-x-0 bottom-8 text-center">
      <p className="font-mono text-6xl font-semibold tracking-tight">{speed === null ? '—' : Math.round(speed)}</p>
      <p className="mt-2 text-xs font-medium text-ev-muted">km/h · simulated</p>
    </div>
  </div>;
}

export default function SimulatorPage() {
  const [mode, setMode] = useState<'manual' | 'live'>('manual');
  const [manual, setManual] = useState<Scenario>('normal');
  const [ignition, setIgnition] = useState(false);
  const [target, setTarget] = useState(75);
  const [speed, setSpeed] = useState(0);
  const [charge, setCharge] = useState(80);
  const [now, setNow] = useState(Date.now() / 1000);
  const [muted, setMuted] = useState(true);
  const [rows, setRows] = useState<Message[]>([]);
  const lastMessage = useRef('');
  const audio = useMemo(() => new AudioAlertManager(), []);
  const local = useWebSocket(mode === 'live', false);
  const browser = useBrowserRuntime();
  const live = browserMode ? {telemetry:browser.telemetry,connectionStatus:browser.phase==='active'?'connected':'disconnected'} : local;
  const packet = mode === 'live' ? live.telemetry : null;
  const scenario = mode === 'manual' ? manual : liveScenario(packet, live.connectionStatus === 'connected', now);
  const driverLabel = mode === 'live' && scenario === 'critical' && (packet?.risk_cues?.length ?? 0) < 2 ? 'Critical driver alert' : scenarios[scenario];
  const ev = mode === 'live' && scenario !== 'unavailable' ? packet?.ev : undefined;
  const on = mode === 'live' ? !!ev : ignition;
  const decision = safetyResponse(scenario, mode === 'live' ? true : ignition, ev?.target_speed_kph ?? target,
    scenario !== 'unavailable' && (packet?.risk_cues?.length ?? 0) > 1);
  const displaySpeed = mode === 'manual' ? speed : ev?.speed_kph ?? null;
  const battery = mode === 'manual' ? charge : ev?.battery_pct ?? null;
  const gear = mode === 'manual' ? (ignition && speed >= 1 ? 'D' : 'P') : ev?.gear ?? '—';

  useEffect(() => {
    if (mode !== 'live') return;
    const timer = window.setInterval(() => setNow(Date.now() / 1000), 500);
    return () => window.clearInterval(timer);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'manual') return;
    if (!ignition) { setSpeed(0); return; }
    let last = performance.now();
    const timer = window.setInterval(() => {
      const at = performance.now();
      const elapsed = (at - last) / 1000;
      last = at;
      setSpeed((previous) => advanceSpeed(previous, decision.request, elapsed, scenario === 'critical'));
    }, 100);
    return () => window.clearInterval(timer);
  }, [decision.request, ignition, mode, scenario]);

  useEffect(() => {
    const source = mode === 'manual' ? 'Manual demo' : 'Live AI';
    const driver = driverLabel;
    const key = [source, driver, decision.severity, decision.response, decision.request].join('|');
    if (lastMessage.current === key) return;
    lastMessage.current = key;
    setRows((previous) => [{ timestamp: Date.now(), source, driver, severity: decision.severity,
      response: decision.response, request: decision.request }, ...previous].slice(0, 40));
  }, [mode, driverLabel, decision.severity, decision.response, decision.request]);

  useEffect(() => {
    if (muted || !on) return;
    const warning = scenario === 'critical' ? 'CRITICAL' : scenario === 'drowsy' || scenario === 'yawn' ? 'DROWSY' :
      decision.severity === 'Escalated warning' ? 'DISTRACTED' : 'UNAVAILABLE';
    audio.playAlert(warning);
    const timer = window.setInterval(() => audio.playAlert(warning), 1600);
    return () => { window.clearInterval(timer); audio.stopAll(); };
  }, [audio, muted, on, scenario, decision.severity]);

  async function toggleAudio() {
    if (muted) await audio.enable();
    else { audio.isMuted = true; audio.stopAll(); }
    setMuted(audio.isMuted);
  }

  return <div className="space-y-5">
    <PageHeader title="EV Safety Simulator" description="Observe how a virtual vehicle responds to a selected scenario or verified live driver telemetry."
      actions={<Status label="Software simulation only" tone="info" />} />
    <Panel className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div role="group" aria-label="Simulation mode" className="flex flex-wrap gap-2">
        <Button aria-pressed={mode === 'manual'} variant={mode === 'manual' ? 'primary' : 'secondary'} onClick={() => setMode('manual')}>Manual demonstration</Button>
        <Button aria-pressed={mode === 'live'} variant={mode === 'live' ? 'primary' : 'secondary'} onClick={() => setMode('live')}>Live AI mode</Button>
      </div>
      <Button aria-pressed={!muted} onClick={() => void toggleAudio()}>{muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}{muted ? 'Enable demo audio' : 'Mute demo audio'}</Button>
    </Panel>
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
      <Panel className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 font-semibold"><Gauge className="size-5 text-ev-accent" />Virtual instrument cluster</h2>
          <Status label={mode === 'live' && !ev ? 'Vehicle input unavailable' : on ? 'Virtual ignition on' : 'Virtual ignition off'} tone={on ? 'info' : 'neutral'} /></div>
        <Speedometer speed={displaySpeed} />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <MetricCard icon={Battery} label="Charge" value={number(battery, '%')} detail="Simulated SOC" />
          <MetricCard icon={Activity} label="Range" value={number(mode === 'manual' ? charge * 4.2 : ev?.range_km ?? null, ' km')} detail="Simulated estimate" />
          <MetricCard icon={Power} label="Gear" value={gear} detail={mode === 'live' && !ev ? 'Input unavailable' : on ? 'Virtual ignition on' : 'Parked'} />
          <MetricCard icon={AlertTriangle} label="Hazards" value={mode === 'live' && !ev ? '—' : (mode === 'manual' ? ignition && scenario === 'critical' : ev?.hazard_lights) ? 'Active' : 'Off'} detail="Virtual indicator" />
        </div>
      </Panel>
      <div className="space-y-4">
        <Panel className="space-y-3 p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Shield className="size-5 text-ev-accent" />Safety response</h2>
          <div className="flex flex-wrap items-center gap-2"><Status label={driverLabel} /><Status label={decision.severity}
            tone={decision.severity === 'Critical' ? 'critical' : decision.severity.includes('warning') || decision.severity === 'Warning' ? 'warning' : 'neutral'} /></div>
          <p className="text-lg font-semibold">{decision.response}</p><p className="text-sm leading-6 text-ev-muted">{decision.reason}</p>
          <p className="font-mono text-sm">Virtual speed request: {number(decision.request, ' km/h')}</p>
          <p className="text-xs text-ev-muted">Demonstration policy only.</p>
        </Panel>
        <Panel className="space-y-4 p-5">
          <h2 className="font-semibold">{mode === 'manual' ? 'Scenario inputs' : 'Live driver input'}</h2>
          {mode === 'manual' ? <>
            <label className="grid gap-1 text-sm">Simulated driver scenario<select className="ds-input" value={manual} onChange={(e) => setManual(e.target.value as Scenario)}>
              {Object.entries(scenarios).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label className="grid gap-1 text-sm">Cruise target · {target} km/h<input type="range" min={0} max={160} value={target} className="accent-ev-accent" onChange={(e) => setTarget(e.currentTarget.valueAsNumber)} /></label>
            <label className="grid gap-1 text-sm">Virtual battery · {charge}%<input type="range" min={0} max={100} value={charge} className="accent-ev-accent" onChange={(e) => setCharge(e.currentTarget.valueAsNumber)} /></label>
            <Button aria-pressed={ignition} onClick={() => setIgnition(!ignition)}><Power className="size-4" />{ignition ? 'Turn ignition off' : 'Turn ignition on'}</Button>
          </> : <p className="text-sm leading-6 text-ev-muted">{scenario === 'unavailable' ? 'Live driver information is unavailable. An active session with fresh webcam telemetry is required.' : 'Driver state comes from the existing monitoring stream. The instruments show the backend simulator telemetry.'}</p>}
        </Panel>
      </div>
    </div>
    <Panel className="min-w-0 overflow-hidden">
      <div className="border-b border-ev-border p-4"><h2 className="flex items-center gap-2 font-semibold"><Radio className="size-4 text-ev-accent" />Virtual CAN demonstration</h2>
        <p className="mt-2 text-xs text-ev-muted">Demo identifier 0xD501 represents a driver safety response transition inside this page.</p></div>
      <DataTable caption="Virtual vehicle response transitions" columns={['Time', 'Demo ID', 'Signal', 'Driver input', 'Severity', 'Response', 'Speed request']}
        empty={<EmptyState icon={Radio} title="No transitions yet" description="Change a scenario or enter live mode to see simulated response transitions." />}
        rows={rows.map((row,index) => ({ id: String(row.timestamp) + index, cells: [
          clock.format(row.timestamp), '0xD501', 'Safety response · ' + row.source, row.driver, row.severity, row.response, number(row.request, ' km/h'),
        ] }))} />
    </Panel>
  </div>;
}
