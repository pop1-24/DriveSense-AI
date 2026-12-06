import { useEffect, useState } from 'react';
import { RotateCcw, Save, Volume2 } from 'lucide-react';
import { Button, ErrorState, LoadingState, PageHeader, Panel, Status } from '../components/ui';
import { NeutralCalibration } from '../components/NeutralCalibration';
import { useResource } from '../hooks/useResource';
import { dateRanges } from '../services/dashboard';
import { requestJson } from '../services/history';
import { preferenceDefaults, readPreferences, storePreferences, type Preferences } from '../services/preferences';
import { audioAlert } from '../utils/audioAlert';

type MonitoringSettings = { config: Record<string, number | null>; show_mesh: boolean; show_pose_axes: boolean; show_yolo: boolean };

const presets = {
  Performance: { phone_detect_interval: 6, jpeg_quality: 60, video_fps_limit: 16, telemetry_hz: 6 },
  Balanced: { phone_detect_interval: 4, jpeg_quality: 75, video_fps_limit: 30, telemetry_hz: 10 },
  'Detection-focused': { phone_detect_interval: 2, jpeg_quality: 85, video_fps_limit: 30, telemetry_hz: 15 },
};
const transportControls = [
  ['jpeg_quality', 'JPEG quality', 45, 95], ['video_fps_limit', 'Video FPS limit', 5, 30],
  ['telemetry_hz', 'Telemetry target (messages/s)', 3, 25],
] as const;
const groups = [
  { title: 'Drowsiness detection', fields: [
    ['ear_threshold','EAR threshold',.01], ['ear_time_threshold_sec','Eye closure warning (s)',.1],
    ['ear_critical_time_sec','Eye closure critical (s)',.1], ['mar_threshold','MAR threshold',.01],
    ['mar_time_threshold_sec','Mouth opening persistence (s)',.1],
  ] },
  { title: 'Distraction detection', fields: [
    ['yaw_threshold_deg','Yaw threshold (°)',1], ['pitch_up_threshold_deg','Upward pitch threshold (°)',1],
    ['pitch_down_threshold_deg','Downward pitch threshold (°)',1], ['pose_time_threshold_sec','Head deviation warning (s)',.1],
    ['distraction_critical_sec','Head deviation critical (s)',.1], ['phone_conf_threshold','Phone detection confidence',.01],
    ['phone_time_threshold_sec','Phone presence persistence (s)',.1],
  ] },
] as const;

export default function SettingsPage() {
  const source = useResource<MonitoringSettings>('/api/settings');
  const [value, setValue] = useState<MonitoringSettings | null>(null);
  const [prefs, setPrefs] = useState(readPreferences);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { if (source.data) setValue(source.data); }, [source.data]);

  function setConfig(key: string, number: number) {
    setValue((current) => current ? { ...current, config: { ...current.config, [key]: number } } : current);
  }

  async function save() {
    if (!value) return;
    if (Object.values(value.config).some((number) => number !== null && !Number.isFinite(number))) {
      setError('Enter a numeric value for every detection setting.');
      return;
    }
    setBusy(true);
    setError('');
    setNote('');
    try {
      setValue(await requestJson<MonitoringSettings>('/api/settings', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
      }));
      try { storePreferences(prefs); }
      catch { setError('Monitoring settings were saved. Browser preferences could not be persisted.'); }
      audioAlert.configure(prefs.volume, prefs.cooldown);
      if (prefs.audible) await audioAlert.enable();
      else { audioAlert.isMuted = true; audioAlert.stopAll(); }
      setNote(prefs.audible && audioAlert.isMuted ? 'Monitoring settings saved. Enable audio from Live Monitoring if the browser blocks playback.' : 'Settings saved.');
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  async function reset() {
    setBusy(true);
    setError('');
    setNote('');
    try {
      setValue(await requestJson<MonitoringSettings>('/api/settings/defaults'));
      setPrefs({ ...preferenceDefaults });
      setNote('Defaults loaded. Save to apply them.');
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  return <div className="space-y-5">
    <PageHeader title="Settings" description="Configure real detection thresholds, live cockpit preferences, and a neutral driver reference." />
    {source.error && <div className="space-y-2"><ErrorState message={source.error} /><Button onClick={source.retry}>Retry settings</Button></div>}
    {!value && !source.error && <LoadingState label="Loading monitoring settings…" />}
    {value && <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <fieldset disabled={busy} className="grid min-w-0 gap-4 xl:grid-cols-2">
        {groups.map(({ title, fields }) => <Panel key={title} className="space-y-4 p-5">
          <h2 className="font-semibold">{title}</h2>
          <div className="grid gap-3 sm:grid-cols-2">{fields.map(([key,label,step]) =>
            <label key={key} className="grid gap-2 text-xs font-medium">{label}<input id={key} className="ds-input" type="number" required step={step}
              value={value.config[key] != null && Number.isFinite(value.config[key]) ? (value.config[key] ?? '') : ''} onChange={(event) => setConfig(key,event.currentTarget.valueAsNumber)} /></label>
          )}</div>
        </Panel>)}
        <Panel className="space-y-4 p-5">
          <h2 className="font-semibold">Alert and workspace preferences</h2>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prefs.audible} onChange={(e) => setPrefs({ ...prefs, audible:e.target.checked })} />Enable live alert audio</label>
          <label className="grid gap-2 text-sm">Alert volume · {Math.round(prefs.volume*100)}%<input type="range" min={0} max={1} step={.05} value={prefs.volume} className="accent-ev-accent" onChange={(e) => setPrefs({ ...prefs, volume:e.currentTarget.valueAsNumber })} /></label>
          <label className="grid gap-2 text-sm">Warning cooldown (s)<input required type="number" min={1.5} max={10} step={.1} className="ds-input" value={Number.isFinite(prefs.cooldown) ? prefs.cooldown : ''} onChange={(e) => setPrefs({ ...prefs, cooldown:e.currentTarget.valueAsNumber })} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prefs.showAlertDuration} onChange={(e) => setPrefs({ ...prefs, showAlertDuration:e.target.checked })} />Show durations on live warning banners</label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-2 text-xs font-medium">Default live chart window<select className="ds-input" value={prefs.chartSeconds} onChange={(e) => setPrefs({ ...prefs, chartSeconds:Number(e.target.value) as 30|60|120 })}>
              {[30,60,120].map((seconds) => <option key={seconds} value={seconds}>{seconds} seconds</option>)}</select></label>
            <label className="grid gap-2 text-xs font-medium">Default overview date range<select className="ds-input" value={prefs.dashboardRange} onChange={(e) => setPrefs({ ...prefs, dashboardRange:e.target.value as Preferences['dashboardRange'] })}>
              {dateRanges.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}</select></label>
          </div>
          <Button onClick={async () => setNote(await audioAlert.testAudio(prefs.volume) ? 'Audio test played.' : 'Audio test unavailable.')}><Volume2 className="size-4" />Test audio</Button>
        </Panel>
        <Panel className="space-y-4 p-5">
          <h2 className="font-semibold">Camera and performance</h2>
          {([['show_mesh','Facial landmarks'],['show_pose_axes','Head pose axes'],['show_yolo','Phone bounding boxes']] as const).map(([key,label]) =>
            <label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value[key]} onChange={(e) => setValue({ ...value, [key]: e.target.checked })} />{label}</label>)}
          <label className="grid gap-2 text-sm">YOLO cadence (eligible frames per inference)<input type="number" min={1} max={30} required className="ds-input"
            value={Number.isFinite(value.config.phone_detect_interval) ? (value.config.phone_detect_interval ?? '') : ''} onChange={(e) => setConfig('phone_detect_interval',e.currentTarget.valueAsNumber)} /></label>
          <div className="flex flex-wrap gap-2" aria-label="Performance presets">
            {Object.entries(presets).map(([name, config]) => <Button key={name} type="button"
              onClick={() => { setValue({ ...value, config: { ...value.config, ...config } }); setNote(name + ' loaded. Save to apply.'); }}>{name}</Button>)}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">{transportControls.map(([key, label, min, max]) =>
            <label key={key} className="grid gap-2 text-xs font-medium">{label}<input className="ds-input" type="number" required min={min} max={max}
              value={value.config[key] != null && Number.isFinite(value.config[key]) ? (value.config[key] ?? '') : ''} onChange={(event) => setConfig(key, event.currentTarget.valueAsNumber)} /></label>)}</div>
          <p className="text-xs text-ev-muted">More frequent YOLO inference uses more CPU. Higher JPEG quality increases bandwidth. The FPS and telemetry limits are targets.</p>
          <div className="flex flex-wrap gap-2"><Status label="Camera selection unavailable" /><Status label="Resolution controls unavailable" /></div>
          <p className="text-sm text-ev-muted">The Windows worker opens its configured camera at startup and requests 640 × 480. Detection and overlay settings apply at runtime.</p>
        </Panel>
      </fieldset>
      {error && <ErrorState message={error} />}
      {note && <p role="status" className="text-sm text-ev-muted">{note}</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void reset()}><RotateCcw className="size-4" />Load defaults</Button>
        <Button type="submit" variant="primary" disabled={busy}><Save className="size-4" />Save settings</Button>
      </div>
    </form>}
    <NeutralCalibration onProfile={value && !busy ? (profile) => {
      setValue({ ...value, config: { ...value.config, ...Object.fromEntries(
        (['ear', 'mar', 'yaw', 'pitch', 'roll'] as const).map((key) => ['neutral_' + key, profile?.[key] ?? null])
      ) } });
      setNote('Neutral reference prepared. Save settings to apply it.');
    } : undefined} />
  </div>;
}
