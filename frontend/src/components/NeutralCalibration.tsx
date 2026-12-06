import { useEffect, useRef, useState } from 'react';
import { ScanFace } from 'lucide-react';
import type { TelemetryPacket } from '../types';
import { useWebSocket } from '../hooks/useWebSocket';
import { Button, Panel, Status } from './ui';

type Pose = { ear: number; mar: number; yaw: number; pitch: number; roll: number };
type Baseline = Pose & { samples: number; savedAt: string };
const fields = ['ear','mar','yaw','pitch','roll'] as const;
const storageKey = 'drivesense-neutral-reference';

export function neutralSample(packet: TelemetryPacket): Pose | null {
  const { ear, mar, yaw, pitch, roll } = packet.raw_signals ?? packet;
  if (packet.source !== 'webcam' || packet.monitoring_status !== 'ready' || packet.driver_state !== 'NORMAL' || Boolean(packet.risk_cues?.length) ||
      ear == null || mar == null || yaw == null || pitch == null || roll == null ||
      ![ear, mar, yaw, pitch, roll].every(Number.isFinite) || ear < .12 || ear > .65 || mar < 0 || mar > .45 ||
      Math.abs(yaw) > 15 || Math.abs(pitch) > 15 || Math.abs(roll) > 12) return null;
  return { ear, mar, yaw, pitch, roll };
}

function summarize(samples: Pose[]) {
  const tolerance: Pose = { ear: .18, mar: .15, yaw: 15, pitch: 15, roll: 12 };
  const output = {} as Pose;
  for (const key of fields) {
    const values = samples.map((sample) => sample[key]).sort((a,b) => a-b);
    if (values[values.length - 1] - values[0] > tolerance[key]) return null;
    const half = Math.floor(values.length / 2);
    output[key] = values.length % 2 ? values[half] : (values[half - 1] + values[half]) / 2;
  }
  return output;
}

export function NeutralCalibration({ onProfile }: { onProfile?: (profile: Pose | null) => void }) {
  const [collecting, setCollecting] = useState(false);
  const [samples, setSamples] = useState(0);
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<Pose | null>(null);
  const [saved, setSaved] = useState<Baseline | null>(() => {
    try {
      const candidate = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Baseline | null;
      return candidate && fields.every((field) => Number.isFinite(candidate[field])) ? candidate : null;
    } catch { return null; }
  });
  const capture = useRef<{ first: number; last: number; data: Pose[] }>({ first: 0, last: 0, data: [] });
  const { telemetry, connectionStatus } = useWebSocket(collecting, false);

  useEffect(() => {
    if (!collecting) return;
    const timer = window.setTimeout(() => {
      setCollecting(false);
      setMessage('Too few stable webcam samples. Check camera availability, lighting, and head position, then retry.');
    }, 20000);
    return () => window.clearTimeout(timer);
  }, [collecting]);

  useEffect(() => {
    if (!collecting || !telemetry || telemetry.timestamp <= capture.current.last) return;
    const result = neutralSample(telemetry);
    const state = capture.current;
    if (state.last && telemetry.timestamp - state.last > 1.5) {
      state.first = 0;
      state.data = [];
      setSamples(0);
    }
    state.last = telemetry.timestamp;
    if (!result) {
      state.first = 0;
      state.data = [];
      setSamples(0);
      setMessage('Waiting for valid frontal webcam samples.');
      return;
    }
    state.first ||= telemetry.timestamp;
    if (state.data.length < 60) state.data.push(result);
    setSamples(state.data.length);
    setMessage('Keep the same neutral posture.');
    if (state.data.length >= 20 && telemetry.timestamp - state.first >= 4) {
      const reference = summarize(state.data);
      if (reference) {
        setDraft(reference);
        setCollecting(false);
        setMessage('Reference captured. Review the medians before saving.');
      } else {
        state.first = 0;
        state.data = [];
        setSamples(0);
        setMessage('Movement exceeded the stability checks. Keep still and look forward.');
      }
    }
  }, [collecting, telemetry]);

  function start() {
    capture.current = { first: 0, last: 0, data: [] };
    setSamples(0);
    setDraft(null);
    setCollecting(true);
    setMessage('Waiting for live webcam data.');
  }
  function save() {
    if (!draft) return;
    const value = { ...draft, samples, savedAt: new Date().toISOString() };
    try {
      localStorage.setItem(storageKey, JSON.stringify(value));
      setSaved(value);
      setDraft(null);
      setMessage('Neutral reference saved in this browser.');
    } catch { setMessage('Browser storage is unavailable. The reference was not saved.'); }
  }
  const display = draft ?? saved;
  return <Panel className="space-y-4 p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 font-semibold"><ScanFace className="size-5 text-ev-accent" />Neutral driver reference</h2>
      <Status label={collecting ? (connectionStatus === 'connected' ? 'Collecting' : 'Waiting for telemetry') : draft ? 'Ready to save' : saved ? 'Reference saved' : 'No reference'} />
    </div>
    <p className="text-sm leading-6 text-ev-muted">While stationary, face the camera with relaxed eyes and a closed mouth. Hold still for at least four seconds in even lighting. Capture records medians from valid webcam samples. Apply the reference and save settings to set a personalized EAR limit and neutral head angles. MAR is recorded for review.</p>
    {collecting && <progress className="w-full accent-ev-accent" aria-label="Accepted neutral samples" value={Math.min(samples, 20)} max={20} />}
    {message && <p role="status" className="text-sm text-ev-muted">{message} {collecting && samples + ' accepted samples.'}</p>}
    {display && <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">{fields.map((key) => <div key={key} className="rounded-lg border border-ev-border p-2">
      <dt className="uppercase text-xs text-ev-muted">{key}</dt><dd className="font-mono">{display[key].toFixed(key === 'ear' || key === 'mar' ? 3 : 1)}{key === 'ear' || key === 'mar' ? '' : '°'}</dd>
    </div>)}</dl>}
    {saved && !draft && <p className="text-xs text-ev-muted">Saved {new Date(saved.savedAt).toLocaleString()} · {saved.samples} accepted samples.</p>}
    <div className="flex flex-wrap gap-2">
      {collecting ? <Button onClick={() => { setCollecting(false); setMessage('Calibration cancelled.'); }}>Cancel capture</Button> : <Button onClick={start}>Capture neutral baseline</Button>}
      {draft && <Button variant="primary" onClick={save}>Save reference</Button>}
      {display && onProfile && <Button disabled={collecting} onClick={() => onProfile(display)}>Apply reference</Button>}
      {onProfile && <Button disabled={collecting} onClick={() => onProfile(null)}>Clear applied calibration</Button>}
      {saved && <Button disabled={collecting} onClick={() => {
        try { localStorage.removeItem(storageKey); setSaved(null); setDraft(null); setMessage('Saved reference cleared.'); }
        catch { setMessage('Browser storage is unavailable.'); }
      }}>Reset reference</Button>}
    </div>
  </Panel>;
}
