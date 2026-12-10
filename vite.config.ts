import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { assertBuildAllowed } from './src/buildGuard';

export default defineConfig(({ command, mode }) => {
  assertBuildAllowed(command, loadEnv(mode, process.cwd(), 'VITE_'));
  return {
    plugins: [react()],
    server: {
      port: 5173,
      host: true,
    },
  };
});
