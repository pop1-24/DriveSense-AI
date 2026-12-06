import { browserMode } from './mode';
import { backendUrl } from './backend';

export const dateRanges = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
] as const;

export type DateRange = typeof dateRanges[number]['value'];
export type ComponentStatus = 'available' | 'active' | 'inactive' | 'unavailable' | 'unknown';

export interface DashboardStatus {
  database: ComponentStatus;
  camera: ComponentStatus;
  mediapipe: ComponentStatus;
  yolo: ComponentStatus;
  session: ComponentStatus;
  session_id: string | null;
}

export interface Overview {
  range: DateRange;
  bucket_unit: 'hour' | 'day' | 'month';
  totals: {
    sessions: number;
    completed_sessions: number;
    session_seconds: number;
    drowsiness: number;
    distraction: number;
    critical: number;
    average_safety_score: number | null;
    scored_sessions: number;
  };
  buckets: {
    period: string;
    sessions: number;
    session_seconds: number;
    alerts: number;
    drowsiness: number;
    distraction: number;
    critical: number;
    average_safety_score: number | null;
  }[];
  distribution: { event_type: string; count: number }[];
  recent_sessions: { id: string; start_time: number; duration_seconds: number | null; status: string }[];
  recent_events: { id: number; timestamp: number; event_type: string; description: string; severity: 'warning' | 'critical' | 'unknown' }[];
}

async function dashboardRequest<T>(path: string, signal: AbortSignal): Promise<T> {
  if (browserMode) return (await import('../vision/browserReports')).browserRequest<T>(path);
  const response = await fetch(backendUrl(path), { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('Dashboard data unavailable');
  return await response.json() as T;
}

export const fetchOverview = (range: DateRange, signal: AbortSignal) =>
  dashboardRequest<Overview>('/api/dashboard/overview?range=' + range, signal);

export const fetchDashboardStatus = (signal: AbortSignal) =>
  dashboardRequest<DashboardStatus>('/api/dashboard/status', signal);

export function alertLabel(type: string) {
  const labels: Record<string, string> = {
    DROWSY_EYES: 'Eye closure', DROWSY_YAWN: 'Yawning',
    DISTRACTED_HEAD_POSE: 'Head-pose distraction', DISTRACTED_PHONE: 'Phone detected',
    CRITICAL_COMBINED: 'Critical combined risk', CRITICAL_DROWSY: 'Critical drowsiness', CRITICAL_DISTRACTED: 'Critical distraction',
    CRITICAL_HIGH_SPEED_DROWSY: 'Critical high-speed drowsiness',
  };
  return labels[type] ?? type.toLowerCase().replace(/_/g, ' ');
}

const timestamp = new Intl.DateTimeFormat(undefined, {
  timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
});
export const formatTimestamp = (seconds: number) => timestamp.format(seconds * 1000);

export function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours) return hours + ' h ' + minutes % 60 + ' min';
  if (minutes) return minutes + ' min';
  return Math.floor(seconds) + ' s';
}
