import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  // The Android app has no website origin to fall back on: it must be told
  // where the live API is, and must reach it over HTTPS.
  if (mode === 'app') {
    for (const key of ['VITE_API_URL', 'VITE_PUBLIC_SITE_URL']) {
      if (!/^https:\/\/[^\s/]+/.test(env[key] ?? '')) {
        throw new Error(
          `${key} must be set to an https:// address in client/.env.app before building the app. ` +
            'Copy client/.env.app.example to client/.env.app and fill it in.'
        );
      }
    }
  }

  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: env.VITE_API_PROXY_TARGET || 'http://localhost:4000',
          changeOrigin: true,
        },
      },
    },
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 900,
    },
  };
});
