import { defineConfig } from "@playwright/test";

// Start the local test Worker and next dev separately; this command never deploys or starts them.
export default defineConfig({
  testDir: "./e2e",
  testMatch: "coordinates.spec.mjs",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    baseURL: "http://localhost:3000",
    browserName: "chromium",
    // QR join URLs contain one-time credentials; don't save them in traces/videos.
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  projects: [
    { name: "pixel-width", use: { viewport: { width: 412, height: 915 } } },
    { name: "iphone-width", use: { viewport: { width: 393, height: 759 } } },
  ],
});
