import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // Component rules are real in tests, so a test can read the computed style a class gives.
    // The tokens and base styles too, so a test can read the real token values (`tokens.css?raw`) and the app's focus ring (`base.css?raw`) rather than copies of them.
    css: { include: [/\.module\.css$/, /tokens\.css/, /base\.css/] },
  },
});
