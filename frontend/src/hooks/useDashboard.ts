import { useEffect, useState } from 'react';
import { fetchDashboardStatus, fetchOverview, type DashboardStatus, type DateRange, type Overview } from '../services/dashboard';

export function useDashboard(range: DateRange, connection: 'checking' | 'online' | 'offline') {
  const [result, setResult] = useState<{ range: DateRange; data?: Overview; failed?: boolean } | null>(null);
  const [status, setStatus] = useState<DashboardStatus | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (connection !== 'online') {
      setResult(null);
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    let disposed = false;
    setResult(null);
    fetchOverview(range, controller.signal)
      .then((data) => { if (!disposed) setResult({ range, data }); })
      .catch(() => { if (!disposed) setResult({ range, failed: true }); })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      disposed = true;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [range, connection, attempt]);

  useEffect(() => {
    if (connection !== 'online') {
      setStatus(null);
      return;
    }
    let disposed = false;
    let timer: number | undefined;
    let abort: AbortController | undefined;
    let timeout: number | undefined;

    async function poll() {
      abort = new AbortController();
      timeout = window.setTimeout(() => abort?.abort(), 3000);
      try {
        const data = await fetchDashboardStatus(abort.signal);
        if (!disposed) setStatus(data);
      } catch {
        if (!disposed) setStatus(null);
      } finally {
        window.clearTimeout(timeout);
        if (!disposed) timer = window.setTimeout(poll, 5000);
      }
    }
    void poll();
    return () => {
      disposed = true;
      abort?.abort();
      window.clearTimeout(timeout);
      window.clearTimeout(timer);
    };
  }, [connection, attempt]);

  const current = connection === 'online' && result?.range === range ? result : null;
  return {
    data: current?.data, failed: current?.failed, status: connection === 'online' ? status : null,
    retry: () => {
      setResult(null);
      setAttempt((previous) => previous + 1);
    },
  };
}
