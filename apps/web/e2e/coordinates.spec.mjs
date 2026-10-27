import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";
import { connectClient } from "../../game-server/tests/support/websocket-client.mjs";

// Local-only test values representing what the AR displays. These are NOT production answers
// and do not inspect or execute the native AR renderer (see docs/coordinate-integration-test.md).
const arDisplayFixture = Object.freeze({ ra: 200, dec: -25 });
const server = "http://127.0.0.1:8788";
const origin = "http://localhost:3000";
const serverDirectory = fileURLToPath(new URL("../../game-server/", import.meta.url));
const wranglerBin = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin", "wrangler.js");

function envelope(type, sessionId, teamId, payload = {}) {
  return { protocolVersion: "0.1", type, requestId: crypto.randomUUID(), sessionId, teamId,
    timestamp: new Date().toISOString(), payload };
}

async function send(client, message) {
  client.socket.send(JSON.stringify(message));
  return client.wait((reply) => reply.requestId === message.requestId);
}

async function post(request, path, data, cookie) {
  const response = await request.post(`${server}${path}`, {
    headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}) }, data,
  });
  expect(response.status(), `${path} HTTP status`).toBe(200);
  return response;
}

// No fixture Cookie: login, session preparation, QR issuance and Participant Cookie exchange
// all use the real handlers and local D1. Only pre-coordinate game progress uses a test hook.
async function prepare(request, sockets) {
  const login = await post(request, "/api/auth/staff/login", { password: "local-staff-password" });
  const cookie = login.headers()["set-cookie"].split(";")[0];
  const puzzle = { observationYaw: 210, wavelength: 590, sensitivity: "High", ...arDisplayFixture };
  const response = await post(request, "/api/admin/sessions", {
    requestId: crypto.randomUUID(),
    teams: Object.fromEntries(["A", "B", "C", "D"].map((team) => [team, puzzle])),
  }, cookie);
  const { sessionId, status } = await response.json();
  expect(status).toBe("PREPARED");
  assert.match(sessionId, /^[A-Za-z0-9_-]{1,64}$/);

  const staff = await connectClient(server, `role=STAFF_WEB&sessionId=${sessionId}`, { Origin: origin, Cookie: cookie });
  sockets.push(staff.socket);
  await staff.wait("STATE_SYNC");
  // An unregistered test AR with the shared LOCAL credential: no device-slot reassignment.
  const ar = await connectClient(server, `sessionId=${sessionId}&teamId=A`);
  sockets.push(ar.socket);
  const hello = await send(ar, envelope("CLIENT_HELLO", null, null, {
    role: "AR", clientId: `coordinate-${crypto.randomUUID()}`, clientVersion: "coordinate-test", deviceToken: "local-ar-token",
  }));
  expect(hello.type).toBe("CLIENT_HELLO_RESULT");
  await ar.wait("STATE_SYNC");

  const progressed = await request.post(`${server}/_test/sessions/${sessionId}/state`, {
    headers: { "X-Test-Signal-Token": "local-test-signal" },
    data: { status: "ACTIVE", phase: "INTERFERENCE",
      teams: { A: { interferenceCleared: true, finalPuzzleUnlocked: true } } },
  });
  expect(progressed.status()).toBe(200);
  // AR reports completion without sending coordinates; Server only unlocks their display (#19).
  const completed = await send(ar, envelope("FINAL_PUZZLE_COMPLETED", sessionId, "A"));
  expect(completed.type).toBe("FINAL_PUZZLE_COMPLETED_RESULT");
  expect(completed.payload).toEqual({ accepted: true });

  const issued = await send(staff, envelope("PARTICIPANT_JOIN_QR_REQUESTED", sessionId, null, { teamId: "A" }));
  expect(issued.type).toBe("PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
  const qr = await ar.wait("PARTICIPANT_JOIN_QR_SET");
  const joinUrl = new URL(qr.payload.joinUrl);
  expect(joinUrl.origin).toBe(origin);
  expect(joinUrl.pathname).toBe("/join");
  const joinCode = joinUrl.searchParams.get("code");
  assert.ok(joinCode);
  return { sessionId, staff, joinCode };
}

function observe(page) {
  const sent = [];
  const received = [];
  page.on("websocket", (socket) => {
    // next dev also opens its own HMR socket; only game traffic belongs to this check.
    if (new URL(socket.url()).pathname.startsWith("/_next/")) return;
    // Fail rather than accidentally testing a mock or a different Worker.
    expect(socket.url()).toBe("ws://localhost:8788/ws?role=PARTICIPANT_WEB");
    socket.on("framesent", ({ payload }) => sent.push(JSON.parse(String(payload))));
    socket.on("framereceived", ({ payload }) => received.push(JSON.parse(String(payload))));
  });
  return { sent, received };
}

async function openTarget(page, context, sessionId, joinCode, received) {
  // Same HTTP exchange as the QR join screen, without putting the one-time code in a recorded URL.
  const joined = await context.request.post(`${origin}/api/auth/participant/join`, {
    headers: { Origin: origin }, data: { joinCode },
  });
  expect(joined.status()).toBe(200);
  expect(await joined.json()).toEqual({ sessionId, teamId: "A" });
  await page.goto("/teamA/mission3/target");
  await expect.poll(() => received.some((message) => message.type === "STATE_SYNC"
    && message.sessionId === sessionId && message.payload.coordinatesRevealed)).toBe(true);
  await expect(page.getByRole("heading", { name: "停止信号の送信先を入力" })).toBeVisible();
}

async function fillCoordinates(page, negative) {
  await page.getByLabel("RA 赤経", { exact: true }).fill(String(arDisplayFixture.ra));
  await page.getByLabel("DEC 赤緯", { exact: true }).fill(String(Math.abs(arDisplayFixture.dec)));
  await page.getByLabel("赤緯の符号", { exact: true }).selectOption(negative ? "-" : "+");
}

test("負のDECを参加者Webから送信し、正誤・TEAM_READY・入力確定まで反映する", async ({ page, context, request }) => {
  const sockets = [];
  try {
    const { sessionId, staff, joinCode } = await prepare(request, sockets);
    const { sent, received } = observe(page);
    await openTarget(page, context, sessionId, joinCode, received);
    // Wrong sign must not be accepted. RA alone is locked; DEC remains editable.
    await fillCoordinates(page, false);
    await page.getByRole("button", { name: "照準を固定する", exact: true }).click();
    await expect(page).toHaveURL(/\/mission3\/target\/mismatch$/);
    await expect.poll(() => received.find((message) => message.type === "COORDINATES_SUBMITTED_RESULT")?.payload)
      .toEqual({ correct: false, raCorrect: true, decCorrect: false });
    expect(received.some((message) => message.type === "TEAM_READY")).toBe(false);
    await expect(page.getByLabel("RA 赤経", { exact: true })).toHaveAttribute("readonly", "");
    await expect(page.getByLabel("赤緯の符号", { exact: true })).toBeEnabled();

    await page.getByLabel("赤緯の符号", { exact: true }).selectOption("-");
    await page.getByRole("button", { name: "照準を固定する", exact: true }).click();
    await expect.poll(() => sent.filter((message) => message.type === "COORDINATES_SUBMITTED").length).toBe(2);
    const submitted = sent.filter((message) => message.type === "COORDINATES_SUBMITTED").at(-1);
    expect(submitted.sessionId).toBe(sessionId);
    expect(submitted.payload.coordinates).toEqual(arDisplayFixture);
    await expect.poll(() => received.find((message) => message.requestId === submitted.requestId)?.payload)
      .toEqual({ correct: true, raCorrect: true, decCorrect: true });
    await expect.poll(() => received.find((message) => message.type === "TEAM_READY")?.payload).toEqual({ ready: true });
    const staffReady = await staff.wait("TEAM_READY");
    expect(staffReady.teamId).toBe("A");
    expect(staffReady.sessionId).toBe(sessionId);
    await expect(page.getByText("照準を固定しました。研究室の合図を待っています", { exact: true })).toBeVisible();
    await expect(page.getByLabel("DEC 赤緯", { exact: true })).toHaveAttribute("readonly", "");
    await expect(page.getByLabel("赤緯の符号", { exact: true })).toHaveValue("-");
    await expect(page.getByLabel("赤緯の符号", { exact: true })).toBeDisabled();
  } finally {
    for (const socket of sockets) socket.terminate();
  }
});

test("旧形式の回は座標を判定せず、参加者にスタッフへの相談を案内する", async ({ page, context, request }) => {
  const sockets = [];
  try {
    const { sessionId, staff, joinCode } = await prepare(request, sockets);
    // Reproduce a migrated legacy config in this test's new session only. Never use --remote.
    execFileSync(process.execPath, [wranglerBin, "d1", "execute", "game-server-db", "--local",
      "--config", "tests/wrangler.jsonc", "--persist-to", ".wrangler/integration-tests", "--command",
      `UPDATE team_puzzle_configs SET correct_ra=12, correct_dec=35, coordinate_format='legacy' WHERE session_id='${sessionId}' AND team_id='A'`,
    ], { cwd: serverDirectory, stdio: ["ignore", "pipe", "inherit"], timeout: 30_000 });
    const { received } = observe(page);
    await openTarget(page, context, sessionId, joinCode, received);
    await fillCoordinates(page, true);
    await page.getByRole("button", { name: "照準を固定する", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText("この回の座標設定を確認する必要があります。近くのスタッフに声をかけてください。");
    await expect.poll(() => received.find((message) => message.type === "ERROR")?.payload)
      .toMatchObject({ code: "INVALID_STATE", retryable: false, details: { field: "coordinateFormat" } });
    expect(received.some((message) => message.type === "TEAM_READY")).toBe(false);
    expect(received.some((message) => message.type === "COORDINATES_SUBMITTED_RESULT")).toBe(false);
    staff.socket.send(JSON.stringify(envelope("STATE_SYNC_REQUESTED", sessionId, null)));
    const synced = await staff.wait("STATE_SYNC");
    expect(synced.payload.teams.find((team) => team.teamId === "A").ready).toBe(false);
  } finally {
    for (const socket of sockets) socket.terminate();
  }
});
