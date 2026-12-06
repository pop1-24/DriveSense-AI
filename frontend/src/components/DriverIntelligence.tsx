import { browserMode } from '../services/mode';
import { Activity, Camera, Cpu, Gauge, ScanFace, Shield, Smartphone, Timer } from 'lucide-react';
import type { TelemetryPacket } from '../types';
import { MetricCard, Panel, Status } from './ui';

const cueLabels: Record<string, string> = {
  eye_closure: 'Eye closure', mouth_opening: 'Sustained mouth opening', head_deviation: 'Head deviation', phone_presence: 'Phone presence',
};
const values = { NORMAL: 0, DROWSY: 1, DISTRACTED: 1, CRITICAL: 2, UNAVAILABLE: -1 };
const fmt = (value: number | null | undefined, digits: number, unit = '') => value == null ? '—' : value.toFixed(digits) + unit;

export function DriverRisk({ telemetry, disconnected }: { telemetry: TelemetryPacket | null; disconnected: boolean }) {
  const state = telemetry?.driver_state ?? 'UNAVAILABLE';
  const status = telemetry?.monitoring_status;
  const cues = telemetry?.risk_cues ?? [];
  const level = values[state];
  const title = disconnected ? 'Connection lost' : state === 'CRITICAL' ? 'Critical risk' :
    cues.length > 1 && level > 0 ? 'Combined warning' : state === 'DROWSY' ? 'Drowsy' : state === 'DISTRACTED' ? 'Distracted' :
    state === 'NORMAL' ? 'Attentive' : status === 'face_missing' ? 'Face unavailable' :
    status === 'camera_unavailable' ? 'Camera unavailable' : status === 'stale' ? 'Telemetry stale' : 'Tracking unavailable';
  const tone = level === 2 ? 'critical' : level === 1 ? 'warning' : level === 0 ? 'success' : 'neutral';
  const labels = ['Clear', 'Warning', 'Critical'];
  const fills = ['bg-ev-success', 'bg-ev-warning', 'bg-ev-danger'];
  return <Panel className="p-4 sm:p-5">
    <div className="flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Shield className="size-4 text-ev-accent" /> Driver risk</h2>
      <Status label={level < 0 ? 'Unavailable' : labels[level]} tone={tone} />
    </div>
    <p className="mb-3 mt-4 text-xl font-semibold">{title}</p>
    <div className="grid grid-cols-3 gap-2" aria-hidden="true">
      {labels.map((label, index) => <div key={label} className="space-y-1">
        <div className={'h-2 rounded-sm ' + (level === index ? fills[index] : 'bg-ev-border')} />
        <p className="text-[11px] text-ev-muted">{label}</p>
      </div>)}
    </div>
    {cues.length > 0 && <p className="mt-3 text-xs leading-5 text-ev-muted">Signals: {cues.map((cue) => cueLabels[cue] ?? cue).join(' · ')}</p>}
    <p className="mt-3 text-xs text-ev-muted">Rule-based alert level for monitored signals.</p>
  </Panel>;
}

export function HeadOrientation({ telemetry }: { telemetry: TelemetryPacket | null }) {
  const yaw = telemetry?.yaw;
  const pitch = telemetry?.pitch;
  const roll = telemetry?.roll;
  const thresholds = telemetry?.thresholds;
  const available = yaw != null && pitch != null;
  const clamp = (n: number) => Math.max(-42, Math.min(42, n));
  const deviated = available && thresholds && (Math.abs(yaw) > thresholds.yaw_threshold_deg ||
    pitch < thresholds.pitch_up_threshold_deg || pitch > thresholds.pitch_down_threshold_deg);
  const movement = available ? 'translate(' + -clamp(yaw) + ' ' + clamp(pitch) + ') rotate(' + clamp(roll ?? 0) + ' 80 60)' : '';
  return <Panel className="p-4 sm:p-5">
    <div className="flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><ScanFace className="size-4 text-ev-accent" /> Head orientation</h2>
      <Status label={!available ? 'Unavailable' : !thresholds ? 'Measured' : deviated ? 'Deviated' : 'Near forward'} tone={deviated ? 'warning' : 'neutral'} />
    </div>
    <div className="mt-3 grid grid-cols-[minmax(90px,1fr)_minmax(100px,1fr)] items-center gap-3">
      <svg viewBox="0 0 160 120" className="w-full max-w-40 text-ev-accent" aria-hidden="true">
        <rect x="1" y="1" width="158" height="118" rx="10" fill="#0B1120" stroke="#2C3A50" />
        <circle cx="80" cy="60" r="38" fill="none" stroke="#2C3A50" strokeDasharray="3 5" />
        <path d="M16 60h128M80 12v96" stroke="#2C3A50" />
        {available && <g transform={movement}>
          <path d="M66 38L94 38 101 48 97 73 89 83 71 83 63 73 59 48Z" fill="#151E2E" stroke="currentColor" strokeWidth="2" />
          <path d="M68 53h8m8 0h8m-12 1-3 10h6m-9 8h12" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </g>}
      </svg>
      <dl className="space-y-2 text-sm">
        {[['Yaw', yaw], ['Pitch', pitch], ['Roll', roll]].map(([label, value]) =>
          <div key={label} className="flex justify-between gap-2"><dt className="text-ev-muted">{label}</dt><dd className="font-mono">{fmt(typeof value === 'number' ? value : null, 1, '°')}</dd></div>)}
      </dl>
    </div>
    <p className="mt-2 text-xs text-ev-muted">Head angle relative to frontal reference.</p>
  </Panel>;
}

export function LiveSignals({ telemetry }: { telemetry: TelemetryPacket | null }) {
  const eye = telemetry?.ear != null;
  const mouth = telemetry?.mar != null;
  const pose = telemetry?.yaw != null && telemetry?.pitch != null;
  const phone = telemetry?.phone_detected;
  const confidence = telemetry?.phone_confidence;
  return <section aria-label="Live signals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
    <MetricCard icon={Activity} label="Eye aspect ratio" value={fmt(telemetry?.ear, 3)} detail={eye ? 'Closed for ' + fmt(telemetry.eye_closed_duration, 1, ' s') : 'Eye signal unavailable'} />
    <MetricCard icon={Activity} label="Mouth aspect ratio" value={fmt(telemetry?.mar, 3)} detail={mouth ? 'Open for ' + fmt(telemetry.mouth_open_duration, 1, ' s') : 'Mouth signal unavailable'} />
    <MetricCard icon={Timer} label="Head deviation" value={fmt(pose ? telemetry.distraction_duration : null, 1, ' s')} detail={pose ? 'Time beyond configured angle' : 'Pose signal unavailable'} />
    <MetricCard icon={Smartphone} label="Phone presence" value={phone == null ? 'Unavailable' : phone ? 'Visible' : 'Clear'}
      detail={confidence == null ? phone === false ? 'No phone detected' : 'Confidence unavailable' : fmt(confidence * 100, 0, '%') + ' box confidence · ' + fmt(telemetry?.phone_visible_duration, 1, ' s')} />
    <MetricCard icon={Activity} label="PERCLOS · 60 s" value={fmt(telemetry?.perclos_pct, 0, '%')}
      detail={telemetry?.perclos_pct == null ? 'Waiting for valid eye coverage' : fmt(telemetry.perclos_valid_seconds, 0, ' s') + ' of valid observations'} />
    <MetricCard icon={Timer} label="Yawn candidates" value={fmt(telemetry?.yawn_count, 0)} detail="Sustained mouth-opening episodes" />
    <MetricCard icon={Smartphone} label="Phone near face" value={telemetry?.phone_near_face == null ? 'Unavailable' : telemetry.phone_near_face ? 'Near' : 'Away'} detail="Image-space proximity estimate" />
  </section>;
}

export function DetectionStatus({ telemetry }: { telemetry: TelemetryPacket | null }) {
  const perf = telemetry?.performance;
  const status = telemetry?.monitoring_status;
  const modules = [
    { icon: Camera, label: 'Camera', value: status === 'stale' ? 'Stale' : ['webcam','browser'].includes(telemetry?.source ?? '') ? 'Streaming' :
      telemetry?.source === 'synthetic' ? 'Preview only' : telemetry?.source === 'camera_unavailable' ? 'Unavailable' : 'Unknown' },
    { icon: ScanFace, label: 'MediaPipe', value: telemetry?.ear != null ? 'Tracking' : telemetry?.modules?.mediapipe === 'available' ? 'Loaded' : 'Unknown' },
    { icon: Cpu, label: browserMode ? 'EfficientDet-Lite0' : 'YOLOv8', value: telemetry?.phone_detected != null ? 'Detecting' :
      telemetry?.modules?.yolo === 'available' ? 'Loaded' : telemetry?.modules?.yolo === 'unavailable' ? 'Unavailable' : 'Unknown' },
  ];
  return <Panel className="p-4 sm:p-5">
    <h2 className="flex items-center gap-2 text-sm font-semibold"><Gauge className="size-4 text-ev-accent" /> Detection pipeline</h2>
    <ul className="mt-3 grid gap-2 sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
      {modules.map(({ icon: Icon, label, value }) => <li key={label} className="flex min-w-0 flex-col items-start gap-2 rounded-md border border-ev-border bg-ev-bg/50 p-2">
        <span className="flex items-center gap-1.5 text-xs text-ev-muted"><Icon className="size-3.5 text-ev-accent" />{label}</span>
        <Status label={value} tone={['Tracking', 'Streaming', 'Detecting'].includes(value) ? 'success' : 'neutral'} />
      </li>)}
    </ul>
    <dl className="mt-3 space-y-1.5 text-xs text-ev-muted">
      {[
        ['Camera capture', fmt(perf?.capture_fps, 1, ' fps')],
        ['Camera read', fmt(perf?.camera_read_ms, 0, ' ms')],
        ['JPEG output', fmt(perf?.jpeg_fps, 1, ' fps')],
        ['Face inference', fmt(perf?.face_inference_hz, 1, ' calls/s')],
        ['Phone inference', fmt(perf?.phone_inference_hz, 1, ' calls/s')],
        ['Frame processing mean / p95', fmt(perf?.processing_ms, 0, ' ms') + ' / ' + fmt(perf?.processing_p95_ms, 0, ' ms')],
        ['MJPEG parts · all clients', fmt(perf?.mjpeg_parts_hz, 1, '/s')],
        [browserMode ? 'Browser telemetry published' : 'WebSocket received', fmt(telemetry?.telemetry_receive_hz, 1, ' msg/s')],
        ['Process CPU · one core = 100%', fmt(perf?.cpu_percent_one_core, 0, '%')],
        ['Process memory', fmt(perf?.rss_mib, 1, ' MiB')],
        ['Overwritten capture frames', fmt(perf?.dropped_frames, 0)],
        ['Capture buffer capacity', fmt(perf?.input_buffer_capacity, 0, ' frame')],
        ['Target video FPS', fmt(telemetry?.performance_config?.video_fps_limit, 0)],
        ['Target telemetry rate', fmt(telemetry?.performance_config?.telemetry_hz, 0, ' msg/s')],
        ['JPEG quality', fmt(telemetry?.performance_config?.jpeg_quality, 0)],
        ['YOLO cadence', fmt(telemetry?.performance_config?.phone_detect_interval, 0, ' frames')],
      ].map(([label, value]) => <div key={label} className="flex justify-between gap-2"><dt>{label}</dt><dd className="font-mono text-ev-text">{value}</dd></div>)}
    </dl>
  </Panel>;
}
