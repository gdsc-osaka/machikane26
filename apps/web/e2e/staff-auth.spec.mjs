import { test, expect } from "@playwright/test";

// Staff login screens in a real browser. /api/auth/staff/* is mocked per test so expiry,
// revocation and failures can be produced on demand; the Staff screens use the mock GameApi.
const T0 = new Date("2026-10-30T10:00:00.000Z");

/** Routes the three Staff auth endpoints for every page in the context. */
async function mockStaffAuth(context, initial = {}) {
  const state = {
    session: "none", // "active" | "none" | "unavailable" | "hanging"
    expiresAt: new Date(T0.getTime() + 10 * 3_600_000).toISOString(),
    login: 200,
    logout: 204,
    holdLogin: null,
    loginBodies: [],
    logoutCount: 0,
    ...initial,
  };
  const json = (route, status, body) => route.fulfill({
    status, contentType: "application/json", headers: { "Cache-Control": "no-store" }, body: JSON.stringify(body),
  });
  await context.route("**/api/auth/staff/session", (route) => {
    if (state.session === "hanging") return new Promise(() => {});
    if (state.session === "active") return json(route, 200, { expiresAt: state.expiresAt });
    if (state.session === "unavailable") return json(route, 503, { error: "UNAVAILABLE" });
    return json(route, 401, { error: "UNAUTHENTICATED" });
  });
  await context.route("**/api/auth/staff/login", async (route) => {
    state.loginBodies.push(route.request().postDataJSON());
    if (state.holdLogin) await state.holdLogin;
    if (state.login === 200) {
      state.session = "active";
      return json(route, 200, { expiresAt: state.expiresAt });
    }
    return json(route, state.login, { error: "X" });
  });
  await context.route("**/api/auth/staff/logout", (route) => {
    state.logoutCount++;
    if (state.logout !== 204) return json(route, state.logout, { error: "UNAVAILABLE" });
    state.session = "none";
    return route.fulfill({ status: 204 });
  });
  return state;
}

const logoutButton = (page) => page.getByRole("button", { name: "ログアウト", exact: true });

async function login(page, password = "correct horse") {
  await page.getByLabel("共通パスワード").fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
}

test("未ログインの /staff と /staff/cue は Basic 認証なしでログイン画面へ進む", async ({ page, context }) => {
  await mockStaffAuth(context);
  for (const [path, expected] of [["/staff", /\/staff\/login$/], ["/staff/cue", /\/staff\/login\?next=%2Fstaff%2Fcue$/]]) {
    const response = await page.goto(path);
    expect(response.status()).toBe(200);
    expect(response.headers()["www-authenticate"]).toBeUndefined();
    await expect(page).toHaveURL(expected);
    await expect(page.getByRole("heading", { name: "スタッフログイン" })).toBeVisible();
    await expect(logoutButton(page)).toHaveCount(0);
  }
});

test("誤入力・試行制限・Server 障害を出し分け、送信中は二度送らない", async ({ page, context }) => {
  const state = await mockStaffAuth(context);
  await page.goto("/staff/login");
  for (const [status, message] of [
    [401, "パスワードが違います。"],
    [429, "試行回数の上限に達しました。しばらく待ってください。"],
    [503, "ログイン用サーバーを利用できません。しばらくしてからお試しください。"],
  ]) {
    state.login = status;
    await login(page, "wrong");
    await expect(page.locator("form").getByRole("alert")).toHaveText(message);
    await expect(page.getByLabel("共通パスワード")).toHaveValue("");
  }

  state.login = 200;
  let release;
  state.holdLogin = new Promise((resolve) => { release = resolve; });
  const before = state.loginBodies.length;
  await login(page);
  await expect(page.getByRole("button", { name: "確認中…" })).toBeDisabled();
  await page.locator("form").evaluate((form) => form.requestSubmit());
  release();
  await expect(page).toHaveURL(/\/staff$/);
  expect(state.loginBodies.length - before).toBe(1);
});

test("ログインすると開いていた画面に戻り、再読み込みしてもログインしたまま", async ({ page, context }) => {
  const state = await mockStaffAuth(context);
  await page.goto("/staff/cue");
  await expect(page).toHaveURL(/\/staff\/login\?next=%2Fstaff%2Fcue$/);
  await login(page);
  await expect(page).toHaveURL(/\/staff\/cue$/);
  await expect(logoutButton(page)).toBeVisible();
  expect(state.loginBodies).toEqual([{ password: "correct horse" }]);

  await page.reload();
  await expect(page).toHaveURL(/\/staff\/cue$/);
  await expect(logoutButton(page)).toBeVisible();
  // ログイン中にログイン画面を開いたら、そのまま戻す
  await page.goto("/staff/login?next=%2Fstaff%2Fcue");
  await expect(page).toHaveURL(/\/staff\/cue$/);
});

test("開いたままの期限切れで、ログインし直しを案内する", async ({ page, context }) => {
  await page.clock.install({ time: T0 });
  await mockStaffAuth(context, { session: "active", expiresAt: new Date(T0.getTime() + 5 * 60_000).toISOString() });
  await page.goto("/staff");
  await expect(logoutButton(page)).toBeVisible();
  await page.clock.runFor(5 * 60_000 + 1_000);
  await expect(page).toHaveURL(/\/staff\/login$/);
});

test("別端末での失効を、次の照会（60秒以内）で検出する", async ({ page, context }) => {
  await page.clock.install({ time: T0 });
  const state = await mockStaffAuth(context, { session: "active" });
  await page.goto("/staff/cue");
  await expect(logoutButton(page)).toBeVisible();
  state.session = "none";
  await page.clock.runFor(60_000);
  await expect(page).toHaveURL(/\/staff\/login\?next=%2Fstaff%2Fcue$/);
});

test("表示に戻ったタブで失効を検出する", async ({ page, context }) => {
  const state = await mockStaffAuth(context, { session: "active" });
  await page.goto("/staff");
  await expect(logoutButton(page)).toBeVisible();
  state.session = "none";
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page).toHaveURL(/\/staff\/login$/);
});

test("照会できないときは操作を止め、再試行できる", async ({ page, context }) => {
  const state = await mockStaffAuth(context, { session: "unavailable" });
  await page.goto("/staff");
  await expect(page.getByRole("heading", { name: "ログイン状態を確認できません" })).toBeVisible();
  await expect(logoutButton(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/staff$/);
  state.session = "active";
  await page.getByRole("button", { name: "再試行" }).click();
  await expect(logoutButton(page)).toBeVisible();
});

test("開いた画面の session 照会が止まっても、期限内に操作を止める", async ({ page, context }) => {
  const state = await mockStaffAuth(context, { session: "active" });
  await page.clock.install({ time: T0 });
  await page.goto("/staff");
  await expect(logoutButton(page)).toBeVisible();
  state.session = "hanging";
  await page.clock.runFor(56_000);
  await expect(page.getByRole("heading", { name: "ログイン状態を確認できません" })).toBeVisible();
  await expect(logoutButton(page)).toHaveCount(0);
});

test("ログアウトすると、同じブラウザの別タブもログイン画面に戻る", async ({ page, context }) => {
  const state = await mockStaffAuth(context, { session: "active" });
  const other = await context.newPage();
  await page.goto("/staff");
  await other.goto("/staff/cue");
  await expect(logoutButton(page)).toBeVisible();
  await expect(logoutButton(other)).toBeVisible();
  await logoutButton(page).click();
  await expect(page).toHaveURL(/\/staff\/login$/);
  await expect(other).toHaveURL(/\/staff\/login\?next=%2Fstaff%2Fcue$/);
  expect(state.logoutCount).toBe(1);
});

test("ログアウトに失敗したら、ログイン中のまま再試行を促す", async ({ page, context }) => {
  const state = await mockStaffAuth(context, { session: "active", logout: 503 });
  await page.goto("/staff");
  await logoutButton(page).click();
  await expect(page.getByRole("heading", { name: "ログアウトできませんでした" })).toBeVisible();
  await expect(page.getByText("この端末はまだログイン中です。", { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/\/staff$/);
  state.logout = 204;
  await page.getByRole("button", { name: "ログアウトを再試行" }).click();
  await expect(page).toHaveURL(/\/staff\/login$/);
  expect(state.logoutCount).toBe(2);
});

test("ログイン画面はスマホ幅で横にはみ出さない", async ({ page, context }) => {
  await mockStaffAuth(context);
  await page.goto("/staff/login");
  await expect(page.getByLabel("共通パスワード")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
