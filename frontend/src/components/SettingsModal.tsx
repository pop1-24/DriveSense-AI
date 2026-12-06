import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Sliders, X } from 'lucide-react';
import { backendUrl } from '../services/backend';
import type { DMSConfig } from '../types';
import { Button, ErrorState, LoadingState } from './ui';

const defaults: DMSConfig = {
  ear_threshold: 0.22, ear_time_threshold_sec: 1.5, ear_critical_time_sec: 3.5,
  mar_threshold: 0.65, mar_time_threshold_sec: 1.8, yaw_threshold_deg: 22,
  pitch_down_threshold_deg: 20, pose_time_threshold_sec: 2, distraction_critical_sec: 4.5,
};

const sliders = [
  { field: 'ear_threshold', label: 'Eye aspect ratio threshold', min: 0.15, max: 0.32, step: 0.01, digits: 2, unit: '' },
  { field: 'ear_time_threshold_sec', label: 'Eyes closed alert duration', min: 0.8, max: 3, step: 0.1, digits: 1, unit: ' s' },
  { field: 'mar_threshold', label: 'Mouth aspect ratio threshold', min: 0.45, max: 0.85, step: 0.02, digits: 2, unit: '' },
  { field: 'yaw_threshold_deg', label: 'Head turn yaw angle', min: 15, max: 40, step: 1, digits: 0, unit: '°' },
] as const;

export function SettingsModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [config, setConfig] = useState<DMSConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    if (!isOpen || !element) return;
    element.showModal();
    setConfig(null);
    setError('');
    const controller = new AbortController();

    fetch(backendUrl('/api/config'), { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error('Could not fetch calibration');
        const settings = await res.json() as DMSConfig;
        if (!controller.signal.aborted) setConfig(settings);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load calibration. Check the backend and reopen this dialog.');
      });

    return () => {
      controller.abort();
      element.close();
    };
  }, [isOpen]);

  async function save() {
    if (!config) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch(backendUrl('/api/config'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config),
      });
      if (!response.ok) throw new Error('Could not apply calibration');
      onClose();
    } catch {
      setError('Could not apply calibration. Check the backend connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  return <dialog ref={dialog} aria-label="Detection calibration" className="ds-dialog"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className="mb-5 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Sliders className="size-5 text-ev-accent" /> Detection calibration</h2>
      <Button aria-label="Close calibration" variant="ghost" onClick={onClose}><X className="size-5" /></Button>
    </div>
    {error && <ErrorState message={error} />}
    {!config && !error && <LoadingState label="Loading current thresholds…" />}
    {config && <form onSubmit={(event) => { event.preventDefault(); void save(); }} className="mt-4 grid gap-5">
      {sliders.map(({ field, label, min, max, step, digits, unit }) =>
        <label key={field} className="grid gap-2 text-sm font-medium">
          <span className="flex justify-between gap-2">{label}<span className="font-mono text-ev-accent">{config[field].toFixed(digits)}{unit}</span></span>
          <input type="range" min={min} max={max} step={step} value={config[field]} className="w-full accent-ev-accent"
            onChange={(event) => setConfig({ ...config, [field]: event.currentTarget.valueAsNumber })} />
        </label>)}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ev-border pt-4">
        <Button variant="ghost" onClick={() => setConfig(defaults)} disabled={saving}><RotateCcw className="size-4" /> Restore defaults</Button>
        <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Applying…' : 'Apply calibration'}</Button>
      </div>
    </form>}
  </dialog>;
}
