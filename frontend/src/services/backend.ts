import { browserMode } from './mode';
const override = import.meta.env.VITE_API_URL?.replace(/\/+$/, '');

export function backendUrl(path: string) {
  return override ? override + (path === '/health' ? '/' : path) : path;
}

export function telemetryUrl() {
  const url = new URL(backendUrl('/ws/telemetry'), window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

export interface BackendHealth {
  status: 'online';
  active_session: string | null;
  monitoring_status: string;
  fps: number;
}

export async function queryHealth(signal: AbortSignal): Promise<BackendHealth> {
  if (browserMode) return {status:'online',active_session:null,monitoring_status:'inactive',fps:0};
  const response = await fetch(backendUrl('/health'), { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('Backend health check failed');
  const health = await response.json() as BackendHealth;
  if (health.status !== 'online') throw new Error('Backend did not report online');
  return health;
}

const labels: Record<string, string> = {
  ready: 'Live tracking',
  starting: 'Starting',
  synthetic: 'Synthetic preview',
  camera_unavailable: 'Camera unavailable',
  face_missing: 'Face not detected',
  face_ambiguous: 'Multiple faces detected',
  lighting_degraded: 'Lighting degraded',
  landmarks_unreliable: 'Landmarks unreliable',
  invalid_frame: 'Invalid camera frame',
  pose_unavailable: 'Pose unavailable',
  detection_failed: 'Detection unavailable',
  phone_unavailable: 'Phone detector unavailable',
  stale: 'Telemetry stale',
};

export function monitoringLabel(status?: string) {
  return labels[status ?? ''] ?? 'Unavailable';
}
