import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
// A frozen layout depends on the renderer and its styles as well as its token values.
const rendering = createHash('sha256');
for (const file of ['frontend/pages/ServiceCase.tsx', 'frontend/pages/StimulusPage.tsx', 'frontend/pages/serviceCases.css', 'frontend/styles.css', 'frontend/study/Study.tsx', 'frontend/optimizer/RenderRoute.tsx', 'package-lock.json']) {
  rendering.update(readFileSync(new URL(file, import.meta.url)));
}
export default defineConfig({
  define: { 'import.meta.env.GAZECRAFT_RENDER_REVISION': JSON.stringify(rendering.digest('hex')) },
  plugins: [react(), tailwindcss()],
  // Prebundle worker-only dependencies before the first consented start;
  // discovering them lazily otherwise reloads the app during initialization.
  optimizeDeps: { include: ['@tensorflow/tfjs', '@mediapipe/tasks-vision', 'ml-matrix'] },
  test: { environment: 'jsdom', setupFiles: ['./tests/setup.ts'], include: ['tests/**/*.test.{ts,tsx}'] },
});
