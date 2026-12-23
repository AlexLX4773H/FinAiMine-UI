import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { assertBuildAllowed } from './src/buildGuard';

export default defineConfig(({ command, mode }) => {
  const loaded = loadEnv(mode, process.cwd(), '');
  assertBuildAllowed(command, loaded);
  const dataTarget = (loaded.DATA_URL || 'http://localhost:8090').replace(/\/+$/, '');
  const aiTarget = (loaded.AI_URL || 'http://localhost:8000').replace(/\/+$/, '');
  const dataProxy = { target: dataTarget, changeOrigin: false };
  const aiProxy = { target: aiTarget, changeOrigin: false, ws: true };

  return {
    plugins: [react()],
    build: {
      // The app ships as one script by the owner's decision: code-splitting would need a dynamic `import()`, which the
      // imports rule forbids. The limit sits just above today's ~1,145 kB (the Assistant's markdown renderer added about
      // 100 kB), so the warning comes back if the bundle grows.
      chunkSizeWarningLimit: 1200,
    },
    server: {
      port: 5173,
      host: true,
      proxy: {
        '/health/data': { ...dataProxy, rewrite: () => '/api/health' },
        '/health/ai': { ...aiProxy, rewrite: () => '/api/health' },
        '/api/chat': aiProxy,
        '/ws': aiProxy,
        '/api': dataProxy,
        '/login': dataProxy,
        '/logout': dataProxy,
        '/account': dataProxy,
        '/static': dataProxy,
        '/partials': dataProxy,
        '/jobs': dataProxy,
        '/runs': dataProxy,
        '/schedules': dataProxy,
        '/pipelines': dataProxy,
        '/notebooks': dataProxy,
        '/storage': dataProxy,
        '/tables': dataProxy,
        '/sql': dataProxy,
        '/config': dataProxy,
        '/settings': dataProxy,
        '/users': dataProxy,
        '/workspace': { ...dataProxy, rewrite: (path) => path.replace(/^\/workspace\/?/, '/') },
      },
    },
  };
});
