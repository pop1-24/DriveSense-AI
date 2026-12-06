import { browserMode } from './mode';
import type { DateRange, Overview } from './dashboard';
import { backendUrl } from './backend';

export type HistoryRange = DateRange | 'custom';
export type Resource = 'sessions' | 'events';
export type HistorySession = { id: string; start_time: number; end_time: number | null; duration_seconds: number | null; safety_score: number | null; status: string; event_count: number };
export type HistoryEvent = { id: number; timestamp: number; session_id: string; event_type: string; severity: string; duration_sec: number; peak_metric: number | null; description: string | null; vehicle_speed: number | null };
export type Analytics = Omit<Overview, 'range'> & { range: HistoryRange; average_event_seconds: number | null; longest_event_seconds: number | null; severity_counts: Record<string, number> };
export type HistoryResult = { total: number; items: (HistorySession | HistoryEvent)[] };

export async function requestJson<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (browserMode) return (await import('../vision/browserReports')).browserRequest<T>(path);
  const response = await fetch(backendUrl(path), { cache: 'no-store', ...options });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const details = Array.isArray(body?.detail) ? body.detail.map((entry: { msg: string }) => entry.msg).join(' ') : body?.detail;
    throw new Error(typeof details === 'string' ? details : 'Request failed (' + response.status + ').');
  }
  return await response.json() as T;
}

export function reportParams(range: HistoryRange, start: string, end: string) {
  return new URLSearchParams(range === 'custom' ? { range, start, end } : { range });
}
