import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 8181);

/**
 * End-to-end: the production build (web dist served by the Node server) with four
 * isolated browser contexts. Deterministic deals are enabled only for this test server.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 240_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  // protocol: four Socket.IO clients, no browser or WebGL (runs anywhere).
  // visual:   four Chrome pages rendering the 3D client; needs a GPU-backed browser to be fast
  //           (E2E_CHANNEL=chrome, E2E_GL_ARGS), see docs/testing.md.
  projects: [
    { name: 'protocol', testMatch: /protocol\.spec\.ts$/ },
    { name: 'visual', testMatch: /fourPlayers\.spec\.ts$/ },
  ],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 960, height: 600 },
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    // E2E_CHANNEL=chrome uses an installed Google Chrome instead of Playwright's bundled Chromium.
    channel: process.env.E2E_CHANNEL || undefined,
    launchOptions: { args: (process.env.E2E_GL_ARGS ?? '--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist').split(' ').filter(Boolean) },
  },
  webServer: {
    command: 'npm run build -w @jade/web && npm run build -w @jade/server && node apps/server/dist/main.js',
    url: `http://127.0.0.1:${PORT}/healthz`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: { PORT: String(PORT), HOST: '127.0.0.1', JADE_TEST_DEALS: 'rotating-win' },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
