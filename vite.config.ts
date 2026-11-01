import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Prebundle worker-only dependencies before the first consented start;
  // discovering them lazily otherwise reloads the app during initialization.
  optimizeDeps: { include: ['@tensorflow/tfjs', '@mediapipe/tasks-vision', 'ml-matrix'] },
  test: { environment: 'jsdom', setupFiles: ['./tests/setup.ts'], include: ['tests/**/*.test.{ts,tsx}'] },
});
