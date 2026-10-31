import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { connectClient } from "../../game-server/tests/support/websocket-client.mjs";

const worker = process.env.HARDWARE_TEST_BASE_URL ?? "http://127.0.0.1:8788";
const origin = process.env.STAFF_TEST_BASE_URL ?? "http://localhost:3000";
for (const value of [worker, origin]) {
  if (!["localhost", "127.0.0.1"].includes(new URL(value).hostname)) throw new Error("Local test services required");
}

async function writeConfiguration(context, configuration) {
  const latest = await context.request.get(`${origin}/api/admin/hardware`);
  expect(latest.status()).toBe(200);
  const expectedConfiguration = (await latest.json()).configuration;
  const response = await context.request.post(`${origin}/api/admin/hardware`, {
    headers: { Origin: origin }, data: { configuration, expectedConfiguration },
  });
  expect(response.status()).toBe(200);
  return response.json();
}

test("Staff monitors real Hardware HELLO, disconnect, ID configuration, recovery and mobile layout", async ({ page, context }, testInfo) => {
  const clients = [];
  const errors = [];
  let originalConfiguration;
  page.on("pageerror", (error) => errors.push(error.message));
  const updateConfiguration = (data) => writeConfiguration(context, data);
  try {
    expect((await context.request.get(`${origin}/api/admin/hardware`)).status()).toBe(401);
    await page.goto("/staff");
    await page.getByLabel("共通パスワード", { exact: true }).fill("local-staff-password");
    await page.getByRole("button", { name: "ログイン", exact: true }).click();
    const panel = page.getByRole("region", { name: "Hardware接続状態", exact: true });
    await expect(panel).toBeVisible();
    originalConfiguration = (await (await context.request.get(`${origin}/api/admin/hardware`)).json()).configuration;
    await updateConfiguration({ soundClientId: "status-sound-test", ledClientId: "status-led-test" });
    await page.reload();
    await expect(panel.getByText("未接続", { exact: true })).toHaveCount(2);
    const sound = await connectClient(worker, "", {}, "/ws/hardware");
    clients.push(sound);
    // An open socket without CLIENT_HELLO does not count as connected.
    await expect(panel.getByText("未接続", { exact: true })).toHaveCount(2);
    const hello = (clientId) => JSON.stringify({
      protocolVersion: "0.1", type: "CLIENT_HELLO", requestId: randomUUID(),
      sessionId: null, teamId: null, timestamp: new Date().toISOString(),
      payload: { role: "HARDWARE", clientId, clientVersion: "test", deviceToken: "local-hardware-token" },
    });
    sound.socket.send(hello("status-sound-test"));
    await sound.wait("CLIENT_HELLO_RESULT");
    await expect(panel.getByText("接続済み", { exact: true })).toHaveCount(1);
    await expect(panel.getByText("未接続", { exact: true })).toHaveCount(1);
    const led = await connectClient(worker, "", {}, "/ws/hardware");
    clients.push(led);
    led.socket.send(hello("status-led-test"));
    await led.wait("CLIENT_HELLO_RESULT");
    await expect(panel.getByText("接続済み", { exact: true })).toHaveCount(2);

    await panel.getByText("確認対象の端末IDを設定", { exact: true }).click();
    const soundInput = panel.getByLabel("音PCのclientId", { exact: true });
    await soundInput.fill("new-sound-test");
    // Polling must not overwrite an in-progress edit.
    await page.waitForTimeout(3_500);
    await expect(soundInput).toHaveValue("new-sound-test");
    await panel.getByRole("button", { name: "端末IDを保存", exact: true }).click();
    await expect(panel.getByText("確認対象の端末IDを保存しました。", { exact: true })).toBeVisible();
    await expect(panel.getByText("未接続", { exact: true })).toHaveCount(1);
    await expect(panel.getByText("設定以外の接続中端末：status-sound-test", { exact: true })).toBeVisible();
    await page.reload();
    await expect(panel.getByText("new-sound-test", { exact: true })).toBeVisible();
    led.socket.close();
    await expect(panel.getByText("未接続", { exact: true })).toHaveCount(2);

    await page.route("**/api/admin/hardware", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "UNAVAILABLE" }) }));
    await expect(panel.getByText("未確認", { exact: true })).toHaveCount(2);
    await expect(panel.getByText("接続済み", { exact: true })).toHaveCount(0);
    await page.unroute("**/api/admin/hardware");
    await expect(panel.getByText("未接続", { exact: true })).toHaveCount(2);
    for (const width of [412, 393]) {
      await page.setViewportSize({ width, height: 915 });
      await expect(panel).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      await panel.screenshot({ path: testInfo.outputPath(`hardware-${width}.png`) });
    }
    expect(errors).toEqual([]);
  } finally {
    for (const client of clients) client.socket.close();
    if (originalConfiguration) await updateConfiguration(originalConfiguration);
  }
});

test("shared Hardware settings follow external updates and reject edits made against stale settings", async ({ page, context }) => {
  let originalConfiguration;
  try {
    await page.goto("/staff");
    await page.getByLabel("共通パスワード", { exact: true }).fill("local-staff-password");
    await page.getByRole("button", { name: "ログイン", exact: true }).click();
    const panel = page.getByRole("region", { name: "Hardware接続状態", exact: true });
    await expect(panel).toBeVisible();
    originalConfiguration = (await (await context.request.get(`${origin}/api/admin/hardware`)).json()).configuration;
    await writeConfiguration(context, { soundClientId: "shared-sound", ledClientId: "shared-led" });
    await page.reload();
    await panel.getByText("確認対象の端末IDを設定", { exact: true }).click();
    const sound = panel.getByLabel("音PCのclientId", { exact: true });
    const led = panel.getByLabel("LEDのclientId", { exact: true });
    await expect(sound).toHaveValue("shared-sound");
    await writeConfiguration(context, { soundClientId: "shared-sound", ledClientId: "external-led" });
    await expect(led).toHaveValue("external-led");
    await sound.fill("draft-sound");
    await writeConfiguration(context, { soundClientId: "shared-sound", ledClientId: "external-led-2" });
    const save = panel.getByRole("button", { name: "端末IDを保存", exact: true });
    const reload = panel.getByRole("button", { name: "入力を破棄して最新設定を読み込む", exact: true });
    await expect(save).toBeDisabled();
    await expect(reload).toBeVisible();
    await expect(sound).toHaveValue("draft-sound");
    await expect(led).toHaveValue("external-led");
    await reload.click();
    await expect(sound).toHaveValue("shared-sound");
    await expect(led).toHaveValue("external-led-2");
    await expect(save).toBeEnabled();

    // Another Staff save after the last poll is still rejected by the DO's comparison.
    await sound.fill("would-overwrite");
    await page.route("**/api/admin/hardware", async (route) => {
      if (route.request().method() === "POST") {
        await writeConfiguration(context, { soundClientId: "shared-sound", ledClientId: "won-the-race" });
      }
      await route.continue();
    });
    const conflictResponse = page.waitForResponse((response) => response.url().endsWith("/api/admin/hardware") && response.request().method() === "POST" && response.status() === 409);
    await save.click();
    await conflictResponse;
    await expect(save).toBeDisabled();
    await expect(reload).toBeEnabled();
    await reload.click();
    await expect(sound).toHaveValue("shared-sound");
    await expect(led).toHaveValue("won-the-race");
    const saved = (await (await context.request.get(`${origin}/api/admin/hardware`)).json()).configuration;
    expect(saved).toEqual({ soundClientId: "shared-sound", ledClientId: "won-the-race" });
  } finally {
    await page.unroute("**/api/admin/hardware");
    if (originalConfiguration) await writeConfiguration(context, originalConfiguration);
  }
});
