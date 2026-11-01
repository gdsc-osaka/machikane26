import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "nova-audio.spec.mjs",
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    baseURL: "http://localhost:3010",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      // Exercise media lifecycle races independently of autoplay permission.
      args: ["--autoplay-policy=no-user-gesture-required"],
    },
  },
  webServer: {
    command: "npm run dev -- --port 3010",
    url: "http://localhost:3010/staff/nova/output",
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 720 } } },
    { name: "pixel-width", use: { viewport: { width: 412, height: 915 } } },
    { name: "iphone-width", use: { viewport: { width: 393, height: 759 } } },
  ],
});
