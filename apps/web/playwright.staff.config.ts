import { defineConfig } from "@playwright/test";

// Dedicated local Worker and Next dev must already be running. Never targets production.
export default defineConfig({
  testDir: "./e2e", testMatch: "staff-session.spec.mjs",
  workers: 1, retries: 0, timeout: 90_000,
  expect: { timeout: 15_000 }, reporter: "list",
  use: {
    baseURL: "http://localhost:3000", browserName: "chromium",
    channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL,
    viewport: { width: 1360, height: 900 },
    trace: "off", video: "off", screenshot: "off",
  },
});
