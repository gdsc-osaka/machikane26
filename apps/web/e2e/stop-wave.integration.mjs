// Manual, local-only integration: real Worker entry, D1 auth, Durable Objects and WebSocket.
// No mock client, test HTTP state hook, production URL, deployment or CI configuration.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { connectClient } from "../../game-server/tests/support/websocket-client.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const serverDirectory = join(root, "apps/game-server");
const sessionId = `web-stop-wave-${crypto.randomUUID()}`;
// Wrangler appends SQLite/DO paths; a deep checkout can exceed Windows native path limits.
const runtime = await mkdtemp(join(tmpdir(), "e37-"));
const configFile = join(runtime, "wrangler.json");
const persist = join(runtime, "state");
const children = [];
const sockets = [];
const password = "local-unified-staff-password";
const operatorToken = "local-stop-wave-operator";
let browser;

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function freePort() {
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
function start(args, options) {
  const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"], ...options });
  children.push(child);
  child.on("error", () => {});
  // Drain output, but never print credentials/cookies/join URLs or environment bindings.
  child.stdout.resume(); child.stderr.resume();
  return child;
}
async function ready(url, child, expectedStatus) {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw Error(`Local process exited before ${new URL(url).pathname} became ready`);
    try { if ((await fetch(url)).status === expectedStatus) return; } catch {}
    await delay(500);
  }
  throw Error(`Local service did not become ready: ${new URL(url).pathname}`);
}
function message(type, payload = {}) {
  return { protocolVersion: "0.1", type, requestId: crypto.randomUUID(), sessionId, teamId: null,
    timestamp: new Date().toISOString(), payload };
}
async function send(client, value) {
  client.socket.send(JSON.stringify(value));
  const result = await client.wait(reply => reply.requestId === value.requestId);
  assert.notEqual(result.type, "ERROR");
  assert.equal(result.payload.ok, true);
  return result;
}
function observe(page, socketURL) {
  const frames = [], errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("websocket", socket => {
    if (new URL(socket.url()).pathname.startsWith("/_next/")) return;
    assert.equal(socket.url(), socketURL, "Must connect to the real local Worker, not a mock");
    socket.on("framereceived", ({ payload }) => frames.push(JSON.parse(String(payload))));
  });
  return { frames, errors };
}
async function until(predicate, label, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await predicate()) return; await delay(50); }
  throw Error(`Timed out: ${label}`);
}

try {
  const serverPort = await freePort(), webPort = await freePort();
  const serverURL = `http://127.0.0.1:${serverPort}`;
  const webURL = `http://127.0.0.1:${webPort}`;
  const socketURL = `ws://127.0.0.1:${serverPort}/ws?role=PARTICIPANT_WEB`;
  await writeFile(configFile, JSON.stringify({
    name: "stop-wave-browser-local", main: join(serverDirectory, "src/index.ts"),
    compatibility_date: "2026-09-26",
    vars: { APP_ENV: "development", DEV_ALLOWED_ORIGINS: webURL,
      AR_DEVICE_TOKEN: "local-stop-wave-ar", HARDWARE_DEVICE_TOKEN: "local-stop-wave-hardware",
      AR_INTEGRATION_OPERATOR_TOKEN: operatorToken, AR_INTEGRATION_SESSION_ID: sessionId,
      STAFF_PASSWORD_HASH: "pbkdf2-sha256$100000$XpZqM_SLFRgDFpOmNwLP5w$7RBHFdwqNZbrgnr0yj8r8SVbnRJtagTc16yRh3-zw5o" },
    migrations: [{ tag: "v1", new_sqlite_classes: ["GameState", "DeviceManager", "HardwareHub"] }],
    durable_objects: { bindings: [
      { name: "GAME_STATE", class_name: "GameState" },
      { name: "DEVICE_MANAGER", class_name: "DeviceManager" },
      { name: "HARDWARE_HUB", class_name: "HardwareHub" },
    ] },
    d1_databases: [{ binding: "game_server_db", database_name: "game-server-db",
      database_id: "00000000-0000-0000-0000-000000000001", migrations_dir: join(serverDirectory, "migrations") }],
  }));
  // This helper can only target local D1; capture one-time codes without logging them.
  const issued = execFileSync(process.execPath, [join(serverDirectory, "scripts/dev-issue-join-codes.mjs"),
    "--session", sessionId, "--teams", "A,B", "--web-origin", webURL,
    "--config", configFile, "--persist-to", persist],
  { cwd: serverDirectory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });
  const codes = [...issued.matchAll(/join\?code=(\S+)/g)].map(match => match[1]);
  assert.equal(codes.length, 2);
  const worker = start([join(root, "node_modules/wrangler/bin/wrangler.js"), "dev", "--local",
    "--config", configFile, "--ip", "127.0.0.1", "--port", String(serverPort),
    "--local-upstream", `127.0.0.1:${serverPort}`, "--upstream-protocol", "http", "--persist-to", persist], { cwd: root });
  await ready(`${serverURL}/ws`, worker, 426);
  const ops = async operation => {
    const response = await fetch(`${serverURL}/api/ops/ar-integration/sessions/${sessionId}/${operation}`, {
      method: "POST", headers: { Authorization: `Bearer ${operatorToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ requestId: crypto.randomUUID() }),
    });
    assert.equal(response.status, 200, operation);
    return response.json();
  };
  await ops("prepare"); await ops("interference/start");

  const web = start([join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", String(webPort)], {
    cwd: join(root, "apps/web"), env: { ...process.env, NEXT_PUBLIC_GAME_SERVER_WS_URL: `ws://127.0.0.1:${serverPort}/ws` },
  });
  await ready(`${webURL}/setup`, web, 200);
  const login = await fetch(`${webURL}/api/auth/staff/login`, {
    method: "POST", headers: { Origin: webURL, "Content-Type": "application/json" }, body: JSON.stringify({ password }),
  });
  assert.equal(login.status, 200, "Staff must log in through the real D1 handler");
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const staff = await connectClient(serverURL, `role=STAFF_WEB&sessionId=${sessionId}`, { Origin: webURL, Cookie: cookie });
  sockets.push(staff.socket);
  assert.equal((await staff.wait("STATE_SYNC")).payload.role, "STAFF_WEB");
  await send(staff, message("FINAL_TRANSMISSION_REQUESTED"));
  const browserOptions = { headless: true };
  if (process.env.E37_BROWSER_EXECUTABLE) browserOptions.executablePath = process.env.E37_BROWSER_EXECUTABLE;
  browser = await chromium.launch(browserOptions);
  const participants = [];
  for (const [index, viewport] of [{ width: 412, height: 915 }, { width: 393, height: 759 }].entries()) {
    const context = await browser.newContext({ viewport });
    const joined = await context.request.post(`${webURL}/api/auth/participant/join`, {
      headers: { Origin: webURL }, data: { joinCode: codes[index] },
    });
    assert.equal(joined.status(), 200);
    assert.deepEqual(await joined.json(), { sessionId, teamId: index === 0 ? "A" : "B" });
    const page = await context.newPage(), observed = observe(page, socketURL);
    await page.goto(`${webURL}/team${index === 0 ? "A" : "B"}/mission3/stop-signal`);
    await until(() => observed.frames.some(m => m.type === "STATE_SYNC" && m.sessionId === sessionId), "authenticated participant STATE_SYNC");
    await page.getByRole("button", { name: "停止波を送信（下から上へスワイプ）" }).press("Enter");
    await page.getByText("研究室の合図を待っています", { exact: true }).waitFor();
    await page.getByText("操作済み・結果待ち", { exact: true }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "未知信号の停止に成功！" }).count(), 0,
      "Local send must not show success before server clear");
    assert.equal(await page.locator('section[aria-label="停止波送信演出"]').count(), 0);
    participants.push({ context, page, observed, viewport, team: index === 0 ? "A" : "B" });
  }
  const reserved = await send(staff, message("STOP_WAVE_EFFECT_REQUESTED"));
  const { startedAt, endsAt } = reserved.payload;
  assert.equal(Date.parse(endsAt) - Date.parse(startedAt), 15000);
  for (const participant of participants) {
    await until(() => participant.observed.frames.some(m => m.type === "STOP_WAVE_EFFECT_STARTED"), "stop-wave reservation event");
    const event = participant.observed.frames.find(m => m.type === "STOP_WAVE_EFFECT_STARTED");
    assert.equal(event.payload.startedAt, startedAt); assert.equal(event.payload.endsAt, endsAt);
    // Until startedAt the stop-signal screen stays: NOVA counts down and participants swipe on "送信！".
    await participant.page.getByText("操作済み・結果待ち", { exact: true }).waitFor();
    assert.ok(Date.now() < Date.parse(startedAt), "No playback before scheduled start");
    assert.equal(await participant.page.locator('section[aria-label="停止波送信演出"]').count(), 0);
  }
  const repeated = await send(staff, message("STOP_WAVE_EFFECT_REQUESTED"));
  assert.equal(repeated.payload.startedAt, startedAt);
  assert.equal(repeated.payload.endsAt, endsAt);
  const canvas = page => page.locator('section[aria-label="停止波送信演出"] canvas');
  for (const p of participants) await canvas(p.page).waitFor();
  await delay(Math.max(0, Date.parse(startedAt) + 6500 - Date.now()));
  for (const p of participants) {
    assert.ok(!p.page.url().endsWith("/complete"), "Must wait for server clear");
    assert.equal(await p.page.getByRole("heading", { name: "未知信号の停止に成功！" }).count(), 0,
      "Playing the stop wave must not show success before server clear");
  }
  // Actually close the browser's game WebSocket. The returning page has no stored mock state.
  const returning = participants[0];
  await returning.page.close();
  await delay(500);
  returning.page = await returning.context.newPage(); returning.observed = observe(returning.page, socketURL);
  await returning.page.goto(`${webURL}/teamA/mission3/stop-signal`);
  await until(() => returning.observed.frames.some(m => m.type === "STATE_SYNC"), "real-server reconnect snapshot");
  const recovered = returning.observed.frames.find(m => m.type === "STATE_SYNC");
  assert.equal(recovered.payload.stopWaveEffectStartedAt, startedAt);
  assert.equal(recovered.payload.stopWaveEffectEndsAt, endsAt);
  await canvas(returning.page).waitFor();
  const resumedPhase = await canvas(returning.page).evaluate(node => node.parentElement.dataset.phase);
  assert.notEqual(resumedPhase, "azimuth-slew-and-vernier", "Must not replay the opening on return");
  const clearEvent = await staff.wait("GAME_CLEARED", 20000);
  assert.equal(clearEvent.payload.clearedAt, endsAt);
  for (const p of participants) {
    await p.page.getByRole("heading", { name: "未知信号の停止に成功！", exact: true }).waitFor();
    const cleared = p.observed.frames.find(m => m.type === "GAME_CLEARED");
    assert.equal(cleared.payload.clearedAt, endsAt);
    assert.equal(await canvas(p.page).count(), 0);
    assert.deepEqual(p.observed.errors, []);
  }
  // The actual server's post-completion snapshot must not replay the film.
  await returning.page.close();
  const finishedPage = await returning.context.newPage(), finishedObserved = observe(finishedPage, socketURL);
  await finishedPage.goto(`${webURL}/teamA/mission3/stop-signal`);
  await finishedPage.getByRole("heading", { name: "未知信号の停止に成功！", exact: true }).waitFor();
  const finished = finishedObserved.frames.find(m => m.type === "STATE_SYNC");
  assert.equal(finished.payload.gameClearedAt, endsAt);
  assert.equal(finished.payload.phase, "FINISHED");
  assert.equal(await canvas(finishedPage).count(), 0);
  assert.deepEqual(finishedObserved.errors, []);
  console.log(JSON.stringify({ result: "PASS", server: "real local workerd + D1; no mock or test state hook",
    viewports: participants.map(p => p.viewport), startedAt, endsAt, resumedPhase,
    clearEvent: "GAME_CLEARED", postClearSnapshot: "FINISHED; no replay" }));
} finally {
  if (browser) await browser.close();
  for (const socket of sockets) socket.terminate();
  for (const child of children.reverse()) {
    if (child.exitCode !== null) continue;
    if (process.platform === "win32") {
      try { execFileSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
    } else child.kill("SIGTERM");
  }
}
