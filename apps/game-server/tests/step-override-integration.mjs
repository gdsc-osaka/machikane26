// Local workerd only: Staff WS and the real operator CLI drive the same Step rescue use case.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { connectClient } from "./support/websocket-client.mjs";

const baseUrl = "http://127.0.0.1:8788";
// The allowlisted ID and token from tests/wrangler.jsonc, never production credentials.
const sessionId = "ar-integration-20261024-run-01";
const operatorToken = "local-test-operator";
const clients = [];
const run = promisify(execFile);
const cwd = fileURLToPath(new URL("..", import.meta.url));
const message = (type, teamId, payload = {}) => ({
  protocolVersion: "0.1", type, requestId: crypto.randomUUID(), sessionId, teamId,
  timestamp: new Date().toISOString(), payload,
});
const request = (targetStep) => message("FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED", null, { teamId: "A", targetStep });

async function web(role, teamId = "A") {
  const client = await connectClient(baseUrl, role === "STAFF_WEB" ? `role=STAFF_WEB&sessionId=${sessionId}` : "role=PARTICIPANT_WEB", {
    Origin: "http://localhost:3000",
    Cookie: role === "STAFF_WEB" ? "machikane26_staff_session=fixture-staff"
      : `machikane26_participant_access=fixture-participant:${sessionId}:${teamId}`,
  });
  clients.push(client);
  await client.wait("STATE_SYNC");
  return client;
}

async function ar(teamId) {
  const client = await connectClient(baseUrl, `sessionId=${sessionId}&teamId=${teamId}`);
  clients.push(client);
  const hello = { ...message("CLIENT_HELLO", null, {
    role: "AR", clientId: `step-test-${teamId}`, clientVersion: "integration-test", deviceToken: "local-ar-token",
  }), sessionId: null };
  client.socket.send(JSON.stringify(hello));
  assert.equal((await client.wait("CLIENT_HELLO_RESULT")).requestId, hello.requestId);
  const sync = await client.wait("STATE_SYNC");
  return { client, sync };
}

async function send(client, input) {
  client.socket.send(JSON.stringify(input));
  return client.wait((reply) => reply.requestId === input.requestId);
}

try {
  // Register only local D1 rows so the production audit writer can also save its history.
  await run(process.execPath, [fileURLToPath(new URL("../scripts/dev-issue-join-codes.mjs", import.meta.url)),
    "--session", sessionId, "--teams", "A", "--config", "tests/wrangler.jsonc", "--persist-to", ".wrangler/integration-tests",
  ], { cwd });
  const seeded = await fetch(`${baseUrl}/_test/sessions/${sessionId}/state`, {
    method: "POST", headers: { "X-Test-Signal-Token": "local-test-signal" },
    body: JSON.stringify({ status: "ACTIVE", phase: "INTERFERENCE", teams: {
      A: { interferenceCleared: true, finalPuzzleUnlocked: true, coordinatesRevealed: false, ready: false },
    } }),
  });
  assert.equal(seeded.status, 200);
  const staff = await web("STAFF_WEB");
  const participant = await web("PARTICIPANT_WEB");
  const otherTeam = await web("PARTICIPANT_WEB", "B");
  const offlineRequest = request(2);
  assert.equal((await send(staff, offlineRequest)).payload.code, "INVALID_STATE");
  const { client: target } = await ar("A");
  const { client: wrongTeamAr } = await ar("B");
  assert.equal((await send(staff, offlineRequest)).payload.code, "INVALID_STATE", "Rejected request remains rejected after reconnect");

  const step1 = request(1);
  assert.deepEqual((await send(staff, step1)).payload, { ok: true, teamId: "A", targetStep: 1 });
  assert.deepEqual((await target.wait("FINAL_PUZZLE_STEP_SET")).payload, { overrideRequestId: step1.requestId, step: 1 });
  target.socket.send(JSON.stringify(message("STATE_SYNC_REQUESTED", "A")));
  const intermediate = await target.wait("STATE_SYNC");
  assert.equal(intermediate.payload.coordinatesRevealed, false);
  assert.equal(Object.hasOwn(intermediate.payload, "step"), false);

  // Exercise the shipped CLI, including HTTP authentication, routing, RPC and AR delivery.
  const cli = JSON.parse((await run(process.execPath, [fileURLToPath(new URL("../scripts/ar-integration.mjs", import.meta.url)), "step", "A", "2"], {
    cwd, encoding: "utf8", env: { ...process.env, AR_INTEGRATION_BASE_URL: baseUrl,
      AR_INTEGRATION_SESSION_ID: sessionId, AR_INTEGRATION_OPERATOR_TOKEN: operatorToken },
  })).stdout);
  assert.equal(cli.ok, true);
  assert.equal(cli.targetStep, 2);
  assert.deepEqual((await target.wait("FINAL_PUZZLE_STEP_SET")).payload, { overrideRequestId: cli.requestId, step: 2 });
  assert.equal(participant.queue.some(({ type }) => type === "FINAL_PUZZLE_COMPLETION_CONFIRMED"), false);

  const step3 = request(3);
  assert.equal((await send(staff, step3)).type, "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT");
  assert.deepEqual((await target.wait("FINAL_PUZZLE_STEP_SET")).payload, { overrideRequestId: step3.requestId, step: 3 });
  assert.equal((await participant.wait("FINAL_PUZZLE_COMPLETION_CONFIRMED")).payload.coordinatesRevealed, true);
  await staff.wait("FINAL_PUZZLE_COMPLETION_CONFIRMED");
  assert.equal((await send(staff, request(1))).payload.code, "INVALID_STATE");
  assert.equal((await send(staff, { ...step3, payload: { teamId: "A", targetStep: 2 } })).payload.code, "CONFLICT");
  assert.equal((await send(staff, step3)).type, "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT");
  const reissue = request(3);
  assert.equal((await send(staff, reissue)).type, "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT");
  assert.equal((await target.wait("FINAL_PUZZLE_STEP_SET")).payload.overrideRequestId, reissue.requestId);
  const normal = message("FINAL_PUZZLE_COMPLETED", "A");
  assert.equal((await send(target, normal)).type, "FINAL_PUZZLE_COMPLETED_RESULT");

  target.socket.terminate();
  await target.closed;
  await delay(100);
  assert.equal((await send(staff, reissue)).type, "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT", "Saved success replays while AR is offline");
  assert.equal((await send(staff, request(3))).payload.code, "INVALID_STATE");
  const { client: restored, sync } = await ar("A");
  assert.equal(sync.payload.coordinatesRevealed, true);
  assert.equal(Object.hasOwn(sync.payload, "step"), false);
  await delay(100);
  for (const client of [target, restored, wrongTeamAr, otherTeam, participant, staff]) {
    assert.equal(client.queue.some(({ type }) => type === "FINAL_PUZZLE_STEP_SET" || type === "FINAL_PUZZLE_COMPLETION_CONFIRMED"), false);
  }
  console.log("PASS: Staff Step rescue and operator CLI over real workerd; AR scope, no intermediate Step snapshot, completion once, rollback prevention, conflicts and offline replay");
} finally {
  for (const { socket } of clients) socket.terminate();
}
