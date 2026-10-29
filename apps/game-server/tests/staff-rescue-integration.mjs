// Real workerd + local D1: Staff rescue works offline; CLI uses the same action.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { connectClient } from "./support/websocket-client.mjs";

const baseUrl = "http://127.0.0.1:8788";
const sessionId = "ar-integration-20261024-run-01";
const clients = [];
const run = promisify(execFile);
const cwd = fileURLToPath(new URL("..", import.meta.url));
const message = (type, teamId, payload = {}) => ({
  protocolVersion: "0.1", type, requestId: crypto.randomUUID(), sessionId, teamId,
  timestamp: new Date().toISOString(), payload,
});
const received = (client, type) => client.queue.some((input) => input.type === type);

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

async function device(role, teamId) {
  const client = await connectClient(baseUrl, `sessionId=${sessionId}${teamId ? `&teamId=${teamId}` : ""}`);
  clients.push(client);
  client.socket.send(JSON.stringify({ ...message("CLIENT_HELLO", null, {
    role, clientId: `rescue-${role}-${teamId ?? "shared"}`, clientVersion: "test",
    deviceToken: role === "AR" ? "local-ar-token" : "local-hardware-token",
  }), sessionId: null }));
  await client.wait("CLIENT_HELLO_RESULT");
  const sync = await client.wait("STATE_SYNC");
  return { client, sync };
}

async function send(client, input) {
  client.socket.send(JSON.stringify(input));
  return client.wait((reply) => reply.requestId === input.requestId);
}

try {
  await run(process.execPath, [fileURLToPath(new URL("../scripts/dev-issue-join-codes.mjs", import.meta.url)),
    "--session", sessionId, "--teams", "A,B", "--config", "tests/wrangler.jsonc", "--persist-to", ".wrangler/integration-tests",
  ], { cwd });
  const seed = await fetch(`${baseUrl}/_test/sessions/${sessionId}/state`, {
    method: "POST", headers: { "X-Test-Signal-Token": "local-test-signal" },
    body: JSON.stringify({ status: "ACTIVE", phase: "INTERFERENCE", teams: {
      A: { interferenceCleared: false, finalPuzzleUnlocked: false, coordinatesRevealed: false, ready: false },
      B: { interferenceCleared: false, finalPuzzleUnlocked: false, coordinatesRevealed: false, ready: false },
      C: { interferenceCleared: true, finalPuzzleUnlocked: true },
      D: { interferenceCleared: true, finalPuzzleUnlocked: true },
    } }),
  });
  assert.equal(seed.status, 200);
  const staff = await web("STAFF_WEB");
  const a = await web("PARTICIPANT_WEB", "A");
  const b = await web("PARTICIPANT_WEB", "B");
  const { client: hardware } = await device("HARDWARE");

  // B's AR is offline: no AR acknowledgement is required to unlock its Web.
  const forceB = message("INTERFERENCE_CLEAR_OVERRIDE_REQUESTED", null, { teamId: "B" });
  assert.equal((await send(staff, forceB)).type, "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED_RESULT");
  await b.wait("FINAL_PUZZLE_UNLOCKED");
  const bSync = await b.wait("STATE_SYNC");
  assert.equal(bSync.payload.finalPuzzleUnlocked, true);
  assert.equal(bSync.payload.coordinatesRevealed, false);
  assert.equal((await hardware.wait("INTERFERENCE_COMPLETED")).teamId, "B");
  assert.equal(received(a, "FINAL_PUZZLE_UNLOCKED"), false);
  assert.equal(received(hardware, "INTERFERENCE_ALL_TEAMS_COMPLETED"), false);
  const { client: arB, sync: restoredB } = await device("AR", "B");
  assert.equal(restoredB.payload.finalPuzzleUnlocked, true);
  assert.equal((await send(arB, message("INTERFERENCE_REMOVAL_PRESENTED", "B"))).type, "INTERFERENCE_REMOVAL_PRESENTED_RESULT");
  await send(staff, forceB);
  await delay(80);
  assert.equal(received(hardware, "INTERFERENCE_COMPLETED"), false);

  // A is the last team. Use the actual CLI and verify its connected AR is synchronised.
  const { client: arA } = await device("AR", "A");
  const cli = JSON.parse((await run(process.execPath, [
    fileURLToPath(new URL("../scripts/ar-integration.mjs", import.meta.url)), "force-clear", "A",
  ], { cwd, encoding: "utf8", env: { ...process.env, AR_INTEGRATION_BASE_URL: baseUrl,
    AR_INTEGRATION_SESSION_ID: sessionId, AR_INTEGRATION_OPERATOR_TOKEN: "local-test-operator" },
  })).stdout);
  assert.equal(cli.ok, true);
  assert.equal(cli.state.team.finalPuzzleUnlocked, true);
  assert.equal(cli.state.team.coordinatesRevealed, false);
  await arA.wait("INTERFERENCE_CLEARED");
  assert.equal((await arA.wait("STATE_SYNC")).payload.finalPuzzleUnlocked, true);
  await a.wait("FINAL_PUZZLE_UNLOCKED");
  assert.equal((await hardware.wait("INTERFERENCE_COMPLETED")).teamId, "A");
  await hardware.wait("INTERFERENCE_ALL_TEAMS_COMPLETED");
  assert.equal((await send(arA, message("INTERFERENCE_REMOVAL_PRESENTED", "A"))).type, "INTERFERENCE_REMOVAL_PRESENTED_RESULT");
  await send(staff, message("INTERFERENCE_CLEAR_OVERRIDE_REQUESTED", null, { teamId: "A" }));
  await delay(80);
  for (const type of ["INTERFERENCE_COMPLETED", "INTERFERENCE_ALL_TEAMS_COMPLETED"]) assert.equal(received(hardware, type), false);
  assert.equal(received(arB, "INTERFERENCE_CLEARED"), false);
  console.log("PASS: Staff offline force-clear, real operator CLI, scoped Web/AR sync, late acknowledgement deduplication and last-team Hardware dim");
} finally {
  for (const { socket } of clients) socket.terminate();
}
