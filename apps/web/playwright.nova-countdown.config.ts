import { defineConfig } from "@playwright/test";

// Run Next dev and the normal local Worker (game-server's dev:local) first.
// This suite never deploys and does not use the fault-injection test entry.
export default defineConfig({
  testDir: "./e2e", testMatch: "nova-countdown.spec.mjs", workers: 1,
  timeout: 60_000, expect: { timeout: 15_000 }, reporter: "list",
  use: {
    baseURL: process.env.NOVA_TEST_WEB_URL ?? "http://localhost:3010",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
    trace: "off", video: "off", screenshot: "off",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 900 } } },
    { name: "pixel-width", use: { viewport: { width: 412, height: 915 } } },
    { name: "iphone-width", use: { viewport: { width: 393, height: 759 } } },
  ],
});
