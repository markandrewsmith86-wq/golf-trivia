import { defineConfig } from '@playwright/test';

// specs/M1.md §12: run against the built app (vite build + vite preview), reduced motion by default.
// Only the motion spec (AC 56–58) overrides reducedMotion.
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/.results',
  use: {
    baseURL: 'http://localhost:5179',
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 5179 --strictPort',
    url: 'http://localhost:5179',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
