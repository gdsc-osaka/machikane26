import { defineConfig } from "@playwright/test";

// A dedicated local test Worker and Next dev must already be running.
export default defineConfig({
  testDir: "./e2e", testMatch: "staff-hardware.spec.mjs",
  workers: 1, retries: 0, timeout: 90_000,
  expect: { timeout: 15_000 }, reporter: "list",
  use: {
    baseURL: process.env.STAFF_TEST_BASE_URL ?? "http://localhost:3000",
    browserName: "chromium",
    viewport: { width: 1360, height: 900 },
    trace: "off", video: "off", screenshot: "off",
  },
});
