import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (mode === 'production' && env.VITE_AUTH_MODE === 'dev') {
    throw new Error("VITE_AUTH_MODE=dev can't be used in a production build");
  }
  return {
    plugins: [react()],
    server: {
      port: 5173,
      host: true,
    },
  };
});
