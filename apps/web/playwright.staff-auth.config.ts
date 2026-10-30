import { defineConfig } from "@playwright/test";

// The Staff login screens against mocked /api/auth/staff/* responses (no Game Server needed).
// The real Server side is covered by apps/game-server/tests/staff-login-integration.mjs.
const port = 3100;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "staff-auth.spec.mjs",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    baseURL: `http://localhost:${port}`,
    browserName: "chromium",
    // Requests carry the (test) password; don't save them in traces.
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  projects: [{ name: "iphone-width", use: { viewport: { width: 393, height: 759 } } }],
  webServer: {
    command: `npx next dev --port ${port}`,
    url: `http://localhost:${port}/staff/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    // Empty values keep the Staff screens on the mock GameApi and disable the dev API rewrites,
    // even when .env.local points at a local Server.
    env: { NEXT_PUBLIC_GAME_SERVER_URL: "", NEXT_PUBLIC_GAME_SERVER_WS_URL: "" },
  },
});
