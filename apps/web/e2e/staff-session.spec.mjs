import { test, expect } from "@playwright/test";

const origin = "http://localhost:3000";
async function login(page) {
  await page.goto("/staff");
  await page.getByLabel("共通パスワード", { exact: true }).fill("local-staff-password");
  await page.getByRole("button", { name: "ログイン", exact: true }).click();
  await expect(page.getByRole("heading", { name: "セッション管理", exact: true })).toBeVisible();
}
async function post(context, path, data) {
  const response = await context.request.post(`${origin}${path}`, { headers: { Origin: origin }, data });
  expect(response.ok(), `${path} status ${response.status()}`).toBeTruthy();
  return response.json();
}
async function management(context) {
  const response = await context.request.get(`${origin}/api/admin/session-management`);
  expect(response.ok()).toBeTruthy();
  return response.json();
}

test("Staff login, shared preparation, confirmed switching, cue following and reload recovery", async ({ browser, page, context }, testInfo) => {
  const errors = [];
  const unauthenticatedAdminRequests = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const recordUnauthenticated = (request) => { if (new URL(request.url()).pathname.startsWith("/api/admin/")) unauthenticatedAdminRequests.push(request.url()); };
  page.on("request", recordUnauthenticated);
  const other = await browser.newContext({ baseURL: origin, viewport: { width: 393, height: 759 } });
  try {
    await page.goto("/staff");
    await expect(page).toHaveURL(/\/staff\/login$/);
    await page.getByLabel("共通パスワード", { exact: true }).fill("wrong-password");
    await page.getByRole("button", { name: "ログイン", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "パスワード" })).toBeVisible();
    expect(unauthenticatedAdminRequests).toEqual([]);
    page.off("request", recordUnauthenticated);
    await login(page);
    await expect(page.getByRole("button", { name: "ログアウト", exact: true })).toHaveCount(1);
    // Dedicated local D1 only: register four fresh offline devices to make PENDING visible.
    const run = Date.now().toString(36);
    for (const team of ["A", "B", "C", "D"]) await post(context, "/api/admin/devices", { clientId: `browser-${run}-${team}`, teamSlot: team });
    const panel = page.getByRole("region", { name: "セッション管理" });
    const initialCurrent = (await management(context)).currentSession?.sessionId ?? null;
    await expect(panel.getByRole("heading", { name: "現在のセッション", exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "次のセッションを準備", exact: true }).click();
    await expect(panel.getByRole("button", { name: "このセッションへ切り替える", exact: true })).toBeEnabled();
    const prepared = (await management(context)).nextSession.sessionId;
    await page.reload();
    await expect(panel.getByText(prepared, { exact: true })).toBeVisible();
    const cuePage = await other.newPage();
    cuePage.on("pageerror", (error) => errors.push(error.message));
    await login(cuePage);
    await expect(cuePage.getByText(prepared, { exact: true })).toBeVisible();
    await page.route("**/api/admin/session-management", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "UNAVAILABLE" }) }));
    await expect(panel.getByRole("button", { name: "このセッションへ切り替える", exact: true })).toBeDisabled();
    await page.unroute("**/api/admin/session-management");
    await expect(panel.getByRole("button", { name: "このセッションへ切り替える", exact: true })).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath("staff-desktop.png"), fullPage: true });
    await panel.getByRole("button", { name: "このセッションへ切り替える", exact: true }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await page.getByRole("button", { name: "キャンセル", exact: true }).click();
    expect((await management(context)).currentSession?.sessionId ?? null).toBe(initialCurrent);
    await panel.getByRole("button", { name: "このセッションへ切り替える", exact: true }).click();
    await page.getByRole("button", { name: "終了して切り替える", exact: true }).click();
    await expect(panel.getByText("準備完了 0/4", { exact: true })).toBeVisible();
    await expect.poll(async () => (await management(context)).currentSession?.sessionId).toBe(prepared);
    await cuePage.goto("/staff/cue");
    await expect(cuePage.getByText(prepared, { exact: true })).toBeVisible();

    // Make this local session active, so preparing the next one must leave it active.
    const activated = await context.request.post(`http://127.0.0.1:8788/_test/sessions/${prepared}/state`, {
      headers: { "X-Test-Signal-Token": "local-test-signal" }, data: { status: "ACTIVE", phase: "ANALYSIS" },
    });
    expect(activated.ok()).toBeTruthy();
    await cuePage.reload();
    await panel.getByRole("button", { name: "次のセッションを準備", exact: true }).click();
    await expect(panel.getByRole("button", { name: "このセッションへ切り替える", exact: true })).toBeEnabled();
    const next = (await management(context)).nextSession.sessionId;
    expect(next).not.toBe(prepared);
    expect((await management(context)).currentSession.status).toBe("ACTIVE");
    await panel.getByRole("button", { name: "このセッションへ切り替える", exact: true }).click();
    await expect(page.getByRole("alertdialog").getByText("未完了の切替を打ち切り", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "終了して切り替える", exact: true }).click();
    await expect(cuePage.getByText(next, { exact: true })).toBeVisible();
    await expect(cuePage.getByText(prepared, { exact: true })).toHaveCount(0);
    await page.reload();
    await expect(panel.getByText("準備完了 0/4", { exact: true })).toBeVisible();

    for (const viewport of [{ width: 412, height: 915 }, { width: 393, height: 759 }]) {
      await page.setViewportSize(viewport);
      await expect(panel.getByRole("heading", { name: "セッション管理", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`staff-${viewport.width}.png`), fullPage: true });
    }
    const cookies = await context.cookies();
    expect(cookies.find((cookie) => cookie.name === "machikane26_staff_session")?.httpOnly).toBe(true);
    await page.getByRole("button", { name: "ログアウト", exact: true }).click();
    await expect(page.getByRole("heading", { name: "スタッフログイン" })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "Serverに接続できません" })).toHaveCount(0);
    expect((await context.request.get(`${origin}/api/admin/session-management`)).status()).toBe(401);
    expect((await other.request.get(`${origin}/api/admin/session-management`)).status()).toBe(200);
    expect(errors).toEqual([]);
  } finally { await other.close(); }
});

test("Staff authentication logout also stops another tab", async ({ page, context }) => {
  await login(page);
  const otherTab = await context.newPage();
  await otherTab.goto("/staff/cue");
  await expect(otherTab.getByRole("button", { name: "ログアウト", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "ログアウト", exact: true }).click();
  await expect(page).toHaveURL(/\/staff\/login$/);
  await expect(otherTab).toHaveURL(/\/staff\/login\?next=%2Fstaff%2Fcue$/);
  expect((await context.request.get(`${origin}/api/auth/staff/session`)).status()).toBe(401);
});

test("Staff authentication expiry and management API revocation return to the shared login", async ({ page, context }) => {
  await login(page);
  const expiry = Date.now() + 1_500;
  await page.route("**/api/auth/staff/session", (route) => route.fulfill({
    status: Date.now() >= expiry ? 401 : 200,
    contentType: "application/json",
    body: JSON.stringify(Date.now() >= expiry ? { error: "UNAUTHENTICATED" } : { expiresAt: new Date(expiry).toISOString() }),
  }));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page).toHaveURL(/\/staff\/login$/);
  await expect(page.getByRole("heading", { name: "セッション管理", exact: true })).toHaveCount(0);
  // The browser-only expiry simulation leaves the real Cookie valid; clear it before a new login.
  expect((await context.request.post(`${origin}/api/auth/staff/logout`, { headers: { Origin: origin } })).status()).toBe(204);
  await page.unroute("**/api/auth/staff/session");

  await login(page);
  // A logout performed outside this tab revokes the actual D1 cookie.
  const logout = await context.request.post(`${origin}/api/auth/staff/logout`, { headers: { Origin: origin } });
  expect(logout.status()).toBe(204);
  await expect(page).toHaveURL(/\/staff\/login$/);
  await expect(page.getByRole("heading", { name: "セッション管理", exact: true })).toHaveCount(0);
});

test("Staff rescue clears interference offline and handles READY refusal and acceptance", async ({ page, context }, testInfo) => {
  const requests = [];
  let latest = null;
  page.on("websocket", (socket) => {
    if (new URL(socket.url()).pathname !== "/ws") return;
    socket.on("framesent", ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (["INTERFERENCE_CLEAR_OVERRIDE_REQUESTED", "TEAM_READY_OVERRIDE_REQUESTED"].includes(message.type)) requests.push(message);
    });
    socket.on("framereceived", ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === "STATE_SYNC" && message.payload.role === "STAFF_WEB") latest = message.payload;
    });
  });
  await login(page);
  const run = Date.now().toString(36);
  for (const team of ["A", "B", "C", "D"]) await post(context, "/api/admin/devices", { clientId: `rescue-${run}-${team}`, teamSlot: team });
  const { preparation } = await post(context, "/api/admin/sessions/next", { requestId: crypto.randomUUID() });
  await post(context, "/api/admin/device-switches", { requestId: crypto.randomUUID(), targetSessionId: preparation.sessionId, replaceIncomplete: true });
  async function setState(teams) {
    const response = await context.request.post(`http://127.0.0.1:8788/_test/sessions/${preparation.sessionId}/state`, {
      headers: { "X-Test-Signal-Token": "local-test-signal" }, data: { status: "ACTIVE", phase: "INTERFERENCE", teams },
    });
    expect(response.ok()).toBeTruthy();
  }
  await setState({ A: { interferenceCleared: false, finalPuzzleUnlocked: false, coordinatesRevealed: false, ready: false } });
  // チームの進行状況と救済操作は /staff/teams にある（/staff は開場前の準備専用）
  await page.goto("/staff/teams");
  const team = page.getByRole("region", { name: "チーム A の進行状況", exact: true });
  await team.getByRole("button", { name: /進行が止まった場合の対応/ }).click();
  await expect(team.getByRole("button", { name: "READYにする", exact: true })).toBeDisabled();
  await expect(team.getByText("座標表示が解禁されると操作できます。", { exact: true })).toBeVisible();
  expect((await management(context)).deviceSwitch.devices.every((device) => !device.gameConnected)).toBe(true);
  await team.getByRole("button", { name: "中謎クリア扱いにする", exact: true }).click();
  await expect(team.getByRole("button", { name: "中謎解除済み", exact: true })).toBeDisabled();
  expect(latest.teams.find((entry) => entry.teamId === "A")).toMatchObject({ interferenceCleared: true, finalPuzzleUnlocked: true, coordinatesRevealed: false, ready: false });
  expect(latest.teams.find((entry) => entry.teamId === "B").finalPuzzleUnlocked).toBe(false);

  await setState({ A: { coordinatesRevealed: true } });
  await page.reload();
  await team.getByRole("button", { name: /進行が止まった場合の対応/ }).click();
  const ready = team.getByRole("button", { name: "READYにする", exact: true });
  await expect(ready).toBeEnabled();
  // Change the Server only, leaving a stale enabled button to verify a real refusal.
  await setState({ A: { coordinatesRevealed: false } });
  await ready.click();
  await expect(team.getByRole("alert")).toContainText("READYの強制指定");
  await expect(team.getByRole("button", { name: "READY済み", exact: true })).toHaveCount(0);
  await setState({ A: { coordinatesRevealed: true } });
  await ready.click();
  await expect(team.getByRole("button", { name: "READY済み", exact: true })).toBeDisabled();
  expect(latest.teams.find((entry) => entry.teamId === "A").ready).toBe(true);
  expect(latest.teams.find((entry) => entry.teamId === "B").ready).toBe(false);
  expect(requests.map((request) => request.type)).toEqual(["INTERFERENCE_CLEAR_OVERRIDE_REQUESTED", "TEAM_READY_OVERRIDE_REQUESTED", "TEAM_READY_OVERRIDE_REQUESTED"]);
  expect(new Set(requests.map((request) => request.requestId)).size).toBe(3);
  for (const request of requests) {
    expect(request.sessionId).toBe(preparation.sessionId);
    expect(request.teamId).toBeNull();
    expect(request.payload).toEqual({ teamId: "A" });
  }
  for (const viewport of [{ width: 412, height: 915 }, { width: 393, height: 759 }]) {
    await page.setViewportSize(viewport);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await team.screenshot({ path: testInfo.outputPath(`staff-rescue-${viewport.width}.png`) });
  }
});
