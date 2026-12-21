import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { assertBuildAllowed } from './src/buildGuard';

export default defineConfig(({ command, mode }) => {
  assertBuildAllowed(command, loadEnv(mode, process.cwd(), 'VITE_'));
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
    },
  };
});
