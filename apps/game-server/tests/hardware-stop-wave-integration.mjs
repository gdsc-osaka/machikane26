// Dedicated local Worker on 8792; see docs/hardware-stop-wave.md for setup.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { connectClient } from "./support/websocket-client.mjs";

const base = process.env.TEST_BASE_URL ?? "http://127.0.0.1:8792";
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname)) throw new Error("Local Worker required");
const sessionId = `hardware-stop-${Date.now()}`;
const clients = [];
const envelope = (type, payload, session = null, teamId = null, requestId = randomUUID()) => ({
  protocolVersion: "0.1", type, requestId, sessionId: session, teamId, timestamp: new Date().toISOString(), payload,
});
async function post(path, body) {
  const response = await fetch(`${base}${path}`, { method: "POST",
    headers: { "Content-Type": "application/json", "X-Test-Signal-Token": "local-test-signal" }, body: JSON.stringify(body) });
  assert.equal(response.status, 200);
  return response.json();
}
async function hardware(clientId) {
  const client = await connectClient(base, "", {}, "/ws/hardware");
  clients.push(client);
  client.socket.send(JSON.stringify(envelope("CLIENT_HELLO", {
    role: "HARDWARE", clientId, clientVersion: "test", deviceToken: "local-hardware-token",
  })));
  await client.wait("CLIENT_HELLO_RESULT");
  return { client, snapshot: await client.wait("STATE_SYNC") };
}
try {
  const sound = (await hardware("stop-sound-test")).client;
  const led = (await hardware("stop-led-test")).client;
  assert.equal((await post("/_test/hardware/source", {
    operationId: randomUUID(), expectedSessionId: null, targetSessionId: sessionId,
  })).status, "accepted");
  await post(`/_test/sessions/${sessionId}/state`, { status: "ACTIVE", phase: "FINAL_TRANSMISSION" });
  const staff = await connectClient(base, `sessionId=${sessionId}&role=STAFF_WEB`, {
    Origin: "http://localhost:3000", Cookie: "machikane26_staff_session=fixture-staff",
  });
  clients.push(staff);
  await staff.wait("STATE_SYNC");
  const request = envelope("STOP_WAVE_EFFECT_REQUESTED", {}, sessionId);
  staff.socket.send(JSON.stringify(request));
  const result = await staff.wait("STOP_WAVE_EFFECT_REQUESTED_RESULT");
  const { startedAt, endsAt } = result.payload;
  console.log(`Stop wave reserved: startedAt=${startedAt}, endsAt=${endsAt}`);
  for (const client of [sound, led]) {
    const event = await client.wait("STOP_WAVE_EFFECT_STARTED");
    assert.deepEqual(event.payload, { started: true, startedAt, endsAt });
    assert.equal(event.sessionId, sessionId);
  }
  const timed = { effectType: "STOP_WAVE", startedAt, endsAt };
  const before = await hardware("stop-before-test");
  assert.deepEqual(before.snapshot.payload.activeEffects, [timed]);
  await delay(Math.max(0, Date.parse(startedAt) - Date.now()) + 100);
  const during = await hardware("stop-during-test");
  assert.deepEqual(during.snapshot.payload.activeEffects, [timed]);
  staff.socket.send(JSON.stringify(request));
  assert.deepEqual((await staff.wait("STOP_WAVE_EFFECT_REQUESTED_RESULT")).payload, result.payload);
  await delay(Math.max(0, Date.parse(endsAt) - Date.now()) + 200);
  for (const client of [sound, led]) await client.wait(m => m.type === "STATE_SYNC" && m.timestamp >= endsAt && m.payload.activeEffects.length === 0);
  assert.equal((await staff.wait("GAME_CLEARED")).payload.clearedAt, endsAt);
  const after = await hardware("stop-after-test");
  assert.deepEqual(after.snapshot.payload.activeEffects, []);
  assert.equal(sound.queue.filter(m => m.type === "STOP_WAVE_EFFECT_STARTED").length, 0);
  console.log("Hardware stop-wave integration passed: sound/LED, common times, reconnect, replay, expiry and game clear");
} finally {
  for (const client of clients) client.socket.close();
  await post("/_test/hardware/source", { operationId: randomUUID(), expectedSessionId: sessionId, targetSessionId: null });
}
