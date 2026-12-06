import { useEffect, useState } from 'react';
import { queryHealth, type BackendHealth } from '../services/backend';

type BackendState =
  | { state: 'checking' | 'offline'; health: null }
  | { state: 'online'; health: BackendHealth };

export function useBackendHealth() {
  const [backend, setBackend] = useState<BackendState>({ state: 'checking', health: null });

  useEffect(() => {
    let stopped = false;
    let next: number | undefined;
    let request: AbortController | undefined;

    async function poll() {
      request = new AbortController();
      const deadline = window.setTimeout(() => request?.abort(), 2500);
      try {
        const health = await queryHealth(request.signal);
        if (!stopped) setBackend({ state: 'online', health });
      } catch {
        if (!stopped) setBackend({ state: 'offline', health: null });
      } finally {
        window.clearTimeout(deadline);
        if (!stopped) next = window.setTimeout(poll, 4000);
      }
    }

    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(next);
      request?.abort();
    };
  }, []);

  return backend;
}
