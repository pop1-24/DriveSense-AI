import { defineConfig, loadEnv, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const target = loadEnv(mode, '.', 'DRIVESENSE_').DRIVESENSE_BACKEND_URL || 'http://127.0.0.1:8000';
  const proxy: Record<string, ProxyOptions> = {
    '/health': { target, rewrite: () => '/' },
    '/api': { target },
    '/video_feed': {
      target,
      configure(proxy) {
        proxy.on('proxyRes', (upstream, _request, response) => {
          response.once('close', () => {
            if (!response.writableFinished) upstream.destroy();
          });
        });
      },
    },
    '/ws': { target, ws: true },
  };
  return {
    plugins: [react()],
    server: { port: 5173, host: '127.0.0.1', proxy },
    preview: { host: '127.0.0.1', proxy },
  };
});
