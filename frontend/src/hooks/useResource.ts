import { useEffect, useState } from 'react';
import { requestJson } from '../services/history';

export function useResource<T>(path: string | null) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ path: string; version: number; data?: T; error?: string }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let disposed = false;
    const timer = window.setTimeout(() => controller.abort(), 8000);
    requestJson<T>(path, { signal: controller.signal }).then((data) => {
      if (!disposed) setResult({ path, version, data });
    }).catch((error: unknown) => {
      if (!disposed) setResult({ path, version, error: controller.signal.aborted ? 'Request timed out.' : (error as Error).message });
    }).finally(() => window.clearTimeout(timer));
    return () => { disposed = true; controller.abort(); window.clearTimeout(timer); };
  }, [path, version]);
  return {
    data: result?.path === path && result.version === version ? result.data : undefined,
    error: result?.path === path && result.version === version ? result.error : undefined,
    retry: () => setVersion((current) => current + 1),
  };
}
