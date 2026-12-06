import { defineConfig } from '@playwright/test';

// `npm run -w @hearthpulse/player shots`: the dev server on its own port with the pack of HP_ASSETS_DIR; PNGs and
// network.json go to SHOTS_DIR (default packages/player/shots/, ignored by git). Run it under the machine's check
// mutex; it refuses to run while Hearthstone.exe does (e2e/no-game.ts).
const port = 5183;

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/no-game.ts',
  outputDir: 'test-results',
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1600, height: 1000 },
    browserName: 'chromium',
  },
  webServer: {
    command: `npx vite --port ${port} --strictPort`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
