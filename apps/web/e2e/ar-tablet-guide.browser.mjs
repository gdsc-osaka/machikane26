// Local fixture only: verify the staff-facing AR setup guide and legacy fallback.
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
const base = process.env.AR_GUIDE_TEST_URL ?? "http://127.0.0.1:8797";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Local test only");
const options = { headless: true };
if (process.env.AR_GUIDE_BROWSER_EXECUTABLE) options.executablePath = process.env.AR_GUIDE_BROWSER_EXECUTABLE;
const browser = await chromium.launch(options);
try {
  for (const viewport of [{width:412,height:915}, {width:393,height:759}, {width:1360,height:900}]) {
    const context = await browser.newContext({viewport});
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async value => { window.copiedArEndpoint = value; } } });
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${base}/staff`);
    const guide = page.getByRole("region", {name:"iPadの接続"});
    await guide.waitFor();
    await page.waitForFunction(() => document.querySelector('[data-testid="ar-management-endpoint"]')?.textContent?.startsWith("ws://"));
    assert.equal(await guide.getByTestId("ar-management-endpoint").textContent(), "ws://127.0.0.1:8797/ws/device-control");
    assert.equal(await guide.getByText("端末用トークンの発行は不要です。", {exact:false}).count(), 1);
    await guide.getByRole("button", {name:"URLをコピー"}).click();
    assert.equal(await page.evaluate(() => window.copiedArEndpoint), "ws://127.0.0.1:8797/ws/device-control");
    await guide.getByText("URLをコピーしました。").waitFor();
    const legacy = page.getByText("旧方式の端末設定", {exact:true});
    await legacy.waitFor();
    assert.equal(await page.getByRole("heading", {name:"AR端末管理"}).isVisible(), false);
    await legacy.click();
    assert.equal(await page.getByRole("heading", {name:"AR端末管理"}).isVisible(), true);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log("PASS: local mock Staff guide, URL and legacy panel at 412×915 / 393×759 / 1360×900");
} finally { await browser.close(); }
