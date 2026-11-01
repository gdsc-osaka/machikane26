const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const { randomUUID } = require("node:crypto");
const { createEnvelope } = require("../src/protocol/envelope.ts");
const { isMessage } = require("../src/protocol/transport.ts");

const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === "cloudflare:workers") return { DurableObject: class {
    constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  } };
  return originalLoad.call(this, id, ...args);
};
let HardwareHub;
try { ({ HardwareHub } = require("../src/durable-objects/hardware-hub.ts")); }
finally { Module._load = originalLoad; }

function setup() {
  const values = new Map();
  let alarm = null;
  const sockets = [];
  const ctx = {
    getWebSockets: () => sockets,
    storage: {
      getAlarm: async () => alarm, setAlarm: async (at) => { alarm = at; }, deleteAlarm: async () => { alarm = null; },
      get: async (key) => values.get(key),
      put: async (key, value) => values.set(key, structuredClone(value)),
      transaction: async (callback) => {
        const working = new Map([...values].map(([key, value]) => [key, structuredClone(value)]));
        const transaction = {
          get: async (key) => working.has(key) ? structuredClone(working.get(key)) : undefined,
          put: async (key, value) => working.set(key, structuredClone(value)),
        };
        const result = await callback(transaction);
        values.clear();
        for (const [key, value] of working) values.set(key, value);
        return result;
      },
    },
  };
  const env = { HARDWARE_DEVICE_TOKEN: "hardware-token" };
  const socket = {
    readyState: 1, sent: [],
    attachment: { identity: { role: "HARDWARE", clientId: "sound-pc-01", expiresAt: null } },
    deserializeAttachment() { return this.attachment; },
    send(raw) { const message = JSON.parse(raw); assert.equal(isMessage(message), true); this.sent.push(message); },
    close() { this.readyState = 3; },
  };
  sockets.push(socket);
  return { hub: new HardwareHub(ctx, env), values, socket, sockets, ctx, env, alarm: () => alarm };
}

const started = (sessionId, stateVersion = 1) => createEnvelope("INTERFERENCE_STARTED", {
  sessionId, teamId: null, stateVersion, payload: { phase: "INTERFERENCE", effectAt: "2026-10-30T00:00:00.500Z" },
});

test("Staff Hardware status includes only open authenticated sockets and separates sound, LED and other IDs", async () => {
  const { hub, sockets, socket } = setup();
  const connected = (clientId, readyState = 1) => ({
    readyState,
    deserializeAttachment: () => ({ identity: { role: "HARDWARE", clientId, expiresAt: null } }),
  });
  sockets.push(
    connected("led-01", 3), connected("closed-device", 2), connected("spare-hardware"),
    connected("sound-pc-01"), // A replaced socket must not duplicate the ID.
    { readyState: 1, deserializeAttachment: () => ({ identity: null, helloDeadline: Date.now() + 10_000 }) },
    { readyState: 1, deserializeAttachment: () => ({ identity: { role: "AR", clientId: "not-hardware" } }) },
    { readyState: 1, deserializeAttachment() { throw new Error("Invalid attachment"); } },
  );
  const status = await hub.getConnectionStatus();
  assert.deepEqual(status.devices, [
    { kind: "SOUND", clientId: "sound-pc-01", connected: true },
    { kind: "LED", clientId: "led-01", connected: false },
  ]);
  assert.deepEqual(status.otherConnectedClientIds, ["spare-hardware"]);
  assert.ok(Number.isFinite(Date.parse(status.checkedAt)));
  assert.equal(JSON.stringify(status).includes("hardware-token"), false);
  socket.readyState = 3;
  sockets.length = 1;
  assert.equal((await hub.getConnectionStatus()).devices[0].connected, false);
});

test("Hardware monitor configuration survives Hub restart and does not change event routing or authentication", async () => {
  const { hub, ctx, env, values } = setup();
  await hub.setActiveSourceSession({ operationId: randomUUID(), expectedSessionId: null, targetSessionId: "session-A" });
  const originalConfiguration = (await hub.getConnectionStatus()).configuration;
  assert.equal(await hub.configureDevices({ soundClientId: "venue-sound", ledClientId: "venue-led" }, originalConfiguration), true);
  const restarted = new HardwareHub(ctx, env);
  const status = await restarted.getConnectionStatus();
  assert.deepEqual(status.configuration, { soundClientId: "venue-sound", ledClientId: "venue-led" });
  assert.deepEqual(status.devices.map((device) => device.connected), [false, false]);
  assert.deepEqual(status.otherConnectedClientIds, ["sound-pc-01"]);
  assert.equal(values.get("hardware_route_state").activeSessionId, "session-A");
  assert.equal(env.HARDWARE_DEVICE_TOKEN, "hardware-token");
  for (const configuration of [
    { soundClientId: "same-id", ledClientId: "same-id" },
    { soundClientId: "", ledClientId: "led-01" },
    { soundClientId: "sound", ledClientId: "has space" },
    { soundClientId: "sound", ledClientId: "led", extra: true },
  ]) await assert.rejects(hub.configureDevices(configuration, status.configuration));
  assert.deepEqual((await restarted.getConnectionStatus()).configuration, status.configuration);
});

test("a stale Staff setting cannot overwrite another Staff update, including an edit to the other device", async () => {
  const { hub } = setup();
  const original = (await hub.getConnectionStatus()).configuration;
  const otherStaff = { ...original, ledClientId: "led-updated" };
  assert.equal(await hub.configureDevices(otherStaff, original), true);
  assert.equal(await hub.configureDevices({ ...original, soundClientId: "sound-updated" }, original), false);
  assert.deepEqual((await hub.getConnectionStatus()).configuration, otherStaff);
  assert.equal(await hub.configureDevices({ ...otherStaff, soundClientId: "sound-updated" }, otherStaff), true);
});

test("Hardware source selection uses expected-current guards and operation replay", async () => {
  const { hub, values } = setup();
  const operationId = randomUUID();
  const first = await hub.setActiveSourceSession({ operationId, expectedSessionId: null, targetSessionId: "session-A" });
  assert.equal(first.status, "accepted");
  assert.equal(first.activeSessionId, "session-A");
  assert.equal((await hub.setActiveSourceSession({ operationId, expectedSessionId: null, targetSessionId: "session-A" })).status, "replayed");

  const stale = await hub.setActiveSourceSession({ operationId: randomUUID(), expectedSessionId: null, targetSessionId: "session-B" });
  assert.equal(stale.status, "conflict");
  assert.equal(stale.activeSessionId, "session-A");
  assert.equal(values.get("hardware_route_state").activeSessionId, "session-A");

  const switched = await hub.setActiveSourceSession({ operationId: randomUUID(), expectedSessionId: "session-A", targetSessionId: "session-B" });
  assert.equal(switched.status, "accepted");
  const lateActivationReplay = await hub.setActiveSourceSession({ operationId, expectedSessionId: null, targetSessionId: "session-A" });
  assert.equal(lateActivationReplay.status, "replayed");
  assert.equal(lateActivationReplay.activeSessionId, "session-B", "replaying old activation does not roll the current source back");
  const lateOldRelease = await hub.setActiveSourceSession({ operationId: randomUUID(), expectedSessionId: "session-A", targetSessionId: null });
  assert.equal(lateOldRelease.status, "conflict");
  assert.equal(lateOldRelease.activeSessionId, "session-B");
});

test("Hardware relay filters inactive sessions and deduplicates while using a Hub-wide version", async () => {
  const { hub, socket } = setup();
  await hub.setActiveSourceSession({ operationId: randomUUID(), expectedSessionId: null, targetSessionId: "session-A" });

  const inactive = await hub.relayHardwareEvent({ deliveryId: "event-session-B-1", sourceSessionId: "session-B", message: started("session-B") });
  assert.equal(inactive.status, "inactive");
  assert.equal(socket.sent.filter((message) => message.type === "INTERFERENCE_STARTED").length, 0);

  const event = started("session-A", 8);
  const first = await hub.relayHardwareEvent({ deliveryId: "event-session-A-start", sourceSessionId: "session-A", message: event });
  const replay = await hub.relayHardwareEvent({ deliveryId: "event-session-A-start", sourceSessionId: "session-A", message: event });
  const second = await hub.relayHardwareEvent({ deliveryId: "event-session-A-other", sourceSessionId: "session-A", message: event });

  assert.equal(first.status, "accepted");
  assert.equal(replay.status, "duplicate");
  assert.equal(second.status, "accepted");
  const events = socket.sent.filter((message) => message.type === "INTERFERENCE_STARTED");
  assert.deepEqual(events.map((message) => message.stateVersion), [2, 3]);
  assert.deepEqual(events.map((message) => message.sessionId), ["session-A", "session-A"]);
  assert.equal(events.length, 2, "the duplicate is not emitted twice");
});

test("Hardware event relay rejects reused delivery IDs with a different payload", async () => {
  const { hub, socket } = setup();
  await hub.setActiveSourceSession({ operationId: randomUUID(), expectedSessionId: null, targetSessionId: "session-A" });
  const deliveryId = "event-session-A-start";
  await hub.relayHardwareEvent({ deliveryId, sourceSessionId: "session-A", message: started("session-A") });
  const conflict = await hub.relayHardwareEvent({
    deliveryId, sourceSessionId: "session-A",
    message: createEnvelope("INTERFERENCE_COMPLETED", {
      sessionId: "session-A", teamId: "A", stateVersion: 2,
      payload: { completed: true, effectType: "SUCCESS_SOUND" },
    }),
  });
  assert.equal(conflict.status, "conflict");
  assert.equal(socket.sent.filter((message) => message.type === "INTERFERENCE_STARTED").length, 1);
});

test("Hardware clock samples need CLIENT_HELLO first and come back with the Server times", async () => {
  const { hub, socket } = setup();
  const request = createEnvelope("TIME_SYNC_REQUEST", { sessionId: null, teamId: null, requestId: randomUUID(), payload: {} });
  await hub.webSocketMessage(socket, JSON.stringify(request));
  const [result] = socket.sent;
  assert.equal(result.type, "TIME_SYNC_RESULT");
  assert.equal(result.requestId, request.requestId);
  assert.ok(Date.parse(result.payload.receivedAt) <= Date.parse(result.payload.sentAt));

  socket.sent.length = 0;
  socket.attachment = { identity: null, helloDeadline: Date.now() + 10_000 };
  await hub.webSocketMessage(socket, JSON.stringify(request));
  assert.equal(socket.sent[0].payload.code, "UNAUTHENTICATED");
});

test("Hardware STATE_SYNC restores only persistent light state across Hub restart", async () => {
  const { hub, ctx, env, values, socket } = setup();
  await hub.setActiveSourceSession({ operationId: randomUUID(), expectedSessionId: null, targetSessionId: "session-A" });
  socket.sent.length = 0;

  await hub.relayHardwareEvent({ deliveryId: "session-A:start", sourceSessionId: "session-A", message: started("session-A") });
  assert.deepEqual(values.get("hardware_route_state").activeEffects, [{ effectType: "INTERFERENCE_WARNING_LIGHT" }]);

  // A new object instance simulates Hub eviction/reinitialization while stored state survives.
  const restartedHub = new HardwareHub(ctx, env);
  const sync = createEnvelope("STATE_SYNC_REQUESTED", {
    sessionId: null, teamId: null, requestId: randomUUID(), payload: {},
  });
  await restartedHub.webSocketMessage(socket, JSON.stringify(sync));
  assert.deepEqual(socket.sent.at(-1).payload.activeEffects, [{ effectType: "INTERFERENCE_WARNING_LIGHT" }]);
  assert.equal(socket.sent.at(-1).type, "STATE_SYNC");
  assert.equal(socket.sent.filter((message) => message.type === "INTERFERENCE_STARTED").length, 1,
    "reconnect sync restores state without replaying the start event");

  const successSound = createEnvelope("INTERFERENCE_COMPLETED", {
    sessionId: "session-A", teamId: "A", stateVersion: 9,
    payload: { completed: true, effectType: "SUCCESS_SOUND" },
  });
  await restartedHub.relayHardwareEvent({ deliveryId: "session-A:success-A", sourceSessionId: "session-A", message: successSound });
  assert.deepEqual(values.get("hardware_route_state").activeEffects, [{ effectType: "INTERFERENCE_WARNING_LIGHT" }],
    "one-shot success sounds do not replace persistent output state");

  const allCompleted = createEnvelope("INTERFERENCE_ALL_TEAMS_COMPLETED", {
    sessionId: "session-A", teamId: null, stateVersion: 10,
    payload: { completed: true, effectType: "DIM_LIGHT", effectAt: "2026-10-30T00:00:00.500Z" },
  });
  await restartedHub.relayHardwareEvent({ deliveryId: "session-A:all-completed", sourceSessionId: "session-A", message: allCompleted });
  assert.deepEqual(values.get("hardware_route_state").activeEffects, [{ effectType: "DIM_LIGHT" }]);

  socket.sent.length = 0;
  const secondHubRestart = new HardwareHub(ctx, env);
  await secondHubRestart.webSocketMessage(socket, JSON.stringify(sync));
  assert.deepEqual(socket.sent.at(-1).payload.activeEffects, [{ effectType: "DIM_LIGHT" }]);
  assert.equal(socket.sent.some((message) => message.type === "INTERFERENCE_COMPLETED"), false,
    "snapshot never replays a one-shot success sound");
});

test("changing the active source clears old output and broadcasts a complete empty snapshot", async () => {
  const { hub, socket, values } = setup();
  await hub.setActiveSourceSession({ operationId: randomUUID(), expectedSessionId: null, targetSessionId: "session-A" });
  await hub.relayHardwareEvent({ deliveryId: "session-A:start", sourceSessionId: "session-A", message: started("session-A") });
  socket.sent.length = 0;

  const switched = await hub.setActiveSourceSession({
    operationId: randomUUID(), expectedSessionId: "session-A", targetSessionId: "session-B",
  });
  assert.equal(switched.status, "accepted");
  assert.deepEqual(values.get("hardware_route_state").activeEffects, []);
  assert.equal(socket.sent.at(-1).type, "STATE_SYNC");
  assert.deepEqual(socket.sent.at(-1).payload.activeEffects, [], "empty snapshot resets old effects to normal output");
});

test("Hardware STATE_SYNC schema accepts only the declared persistent light states", () => {
  const valid = createEnvelope("STATE_SYNC", {
    sessionId: null, teamId: null, stateVersion: 1,
    payload: { role: "HARDWARE", activeEffects: [{ effectType: "DIM_LIGHT" }] },
  });
  const invalid = {
    ...valid,
    payload: { role: "HARDWARE", activeEffects: [{ effectType: "SUCCESS_SOUND" }] },
  };
  assert.equal(isMessage(valid), true);
  assert.equal(isMessage(invalid), false);
});

test("stage-2 route records without activeEffects remain readable as normal output", async () => {
  const { hub, values, socket } = setup();
  values.set("hardware_route_state", { activeSessionId: "session-A", stateVersion: 7 });
  const sync = createEnvelope("STATE_SYNC_REQUESTED", {
    sessionId: null, teamId: null, requestId: randomUUID(), payload: {},
  });

  await hub.webSocketMessage(socket, JSON.stringify(sync));
  assert.equal(socket.sent.at(-1).stateVersion, 7);
  assert.deepEqual(socket.sent.at(-1).payload.activeEffects, []);
});

const stopWave = (startedAt, endsAt) => createEnvelope("STOP_WAVE_EFFECT_STARTED", {
  sessionId: "session-A", teamId: null, stateVersion: 2,
  payload: { started: true, startedAt, endsAt },
});
const syncRequest = () => JSON.stringify(createEnvelope("STATE_SYNC_REQUESTED", {
  sessionId: null, teamId: null, requestId: randomUUID(), payload: {},
}));

test("stop wave restores absolute times before/during playback, and expires without replay", async (t) => {
  const now = Date.parse("2026-10-30T00:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const { hub, ctx, env, socket, alarm, values } = setup();
  const led = { ...socket, attachment: { identity: { role: "HARDWARE", clientId: "led-01", expiresAt: null } }, sent: [] };
  ctx.getWebSockets().push(led);
  await hub.setActiveSourceSession({ operationId: randomUUID(), expectedSessionId: null, targetSessionId: "session-A" });
  await hub.relayHardwareEvent({ deliveryId: "warning", sourceSessionId: "session-A", message: started("session-A") });
  const startedAt = new Date(now + 2000).toISOString(), endsAt = new Date(now + 17000).toISOString();
  const request = { deliveryId: "stop", sourceSessionId: "session-A", message: stopWave(startedAt, endsAt) };
  const pending = { ...socket, sent: [], attachment: { identity: null, helloDeadline: now + 1000 } };
  ctx.getWebSockets().push(pending);
  await hub.relayHardwareEvent(request);
  assert.equal(alarm(), now + 1000, "HELLO timeout remains earlier than the effect start");
  for (const recipient of [socket, led]) assert.deepEqual(recipient.sent.at(-1).payload, { started: true, startedAt, endsAt });
  const restored = new HardwareHub(ctx, env);
  await restored.webSocketMessage(socket, syncRequest());
  const timed = { effectType: "STOP_WAVE", startedAt, endsAt };
  assert.deepEqual(socket.sent.at(-1).payload.activeEffects, [{ effectType: "INTERFERENCE_WARNING_LIGHT" }, timed]);
  t.mock.timers.setTime(now + 1000);
  await restored.alarm();
  assert.equal(pending.readyState, 3);
  assert.equal(alarm(), now + 2000);
  t.mock.timers.setTime(now + 2000);
  await restored.alarm();
  assert.deepEqual(socket.sent.at(-1).payload.activeEffects, [timed]);
  assert.equal(alarm(), now + 17000);
  const version = socket.sent.at(-1).stateVersion;
  t.mock.timers.setTime(now + 12000);
  await new HardwareHub(ctx, env).webSocketMessage(socket, syncRequest());
  assert.deepEqual(socket.sent.at(-1).payload.activeEffects, [timed]);
  assert.equal(socket.sent.at(-1).stateVersion, version);
  assert.equal((await restored.relayHardwareEvent(request)).status, "duplicate");
  assert.equal(socket.sent.filter(m => m.type === "STOP_WAVE_EFFECT_STARTED").length, 1);
  t.mock.timers.setTime(now + 17000);
  await restored.alarm();
  for (const recipient of [socket, led]) assert.deepEqual(recipient.sent.at(-1).payload.activeEffects, []);
  assert.equal(alarm(), null);
  assert.deepEqual(values.get("hardware_route_state").activeEffects, []);
  socket.sent.length = 0;
  await new HardwareHub(ctx, env).webSocketMessage(socket, syncRequest());
  assert.deepEqual(socket.sent.map(m => m.type), ["STATE_SYNC"]);
  assert.deepEqual(socket.sent[0].payload.activeEffects, []);
});

test("expired relay never replays a stop wave; source replacement cancels its schedule", async (t) => {
  const now = Date.parse("2026-10-30T00:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const { hub, socket, alarm } = setup();
  await hub.setActiveSourceSession({ operationId: randomUUID(), expectedSessionId: null, targetSessionId: "session-A" });
  socket.sent.length = 0;
  await hub.relayHardwareEvent({ deliveryId: "expired", sourceSessionId: "session-A",
    message: stopWave(new Date(now - 20000).toISOString(), new Date(now - 5000).toISOString()) });
  assert.equal(socket.sent.some(m => m.type === "STOP_WAVE_EFFECT_STARTED"), false);
  assert.deepEqual(socket.sent.at(-1).payload.activeEffects, []);
  assert.equal(alarm(), null);
  const request = { deliveryId: "stop", sourceSessionId: "session-A",
    message: stopWave(new Date(now + 2000).toISOString(), new Date(now + 17000).toISOString()) };
  await hub.relayHardwareEvent(request);
  await hub.setActiveSourceSession({ operationId: randomUUID(), expectedSessionId: "session-A", targetSessionId: "session-B" });
  assert.deepEqual(socket.sent.at(-1).payload.activeEffects, []);
  assert.equal(alarm(), null);
  assert.equal((await hub.relayHardwareEvent(request)).status, "inactive");
});

test("timed Hardware snapshot requires both absolute times and rejects unknown fields", () => {
  const message = (effect) => createEnvelope("STATE_SYNC", { sessionId: null, teamId: null, stateVersion: 1,
    payload: { role: "HARDWARE", activeEffects: [effect] } });
  const effect = { effectType: "STOP_WAVE", startedAt: "2026-10-30T00:00:02Z", endsAt: "2026-10-30T00:00:17Z" };
  assert.equal(isMessage(message(effect)), true);
  for (const invalid of [{ effectType: "STOP_WAVE" }, { ...effect, endsAt: "bad" }, { ...effect, durationMs: 15000 }]) assert.equal(isMessage(message(invalid)), false);
});

test("the dim ends the interference light but keeps a stop wave that is already scheduled", async (t) => {
  const now = Date.parse("2026-10-30T00:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const { hub, ctx, env, socket, values } = setup();
  await hub.setActiveSourceSession({ operationId: randomUUID(), expectedSessionId: null, targetSessionId: "session-A" });
  await hub.relayHardwareEvent({ deliveryId: "warning", sourceSessionId: "session-A", message: started("session-A") });

  const startedAt = new Date(now + 2000).toISOString(), endsAt = new Date(now + 17000).toISOString();
  await hub.relayHardwareEvent({ deliveryId: "stop", sourceSessionId: "session-A", message: stopWave(startedAt, endsAt) });

  // 停止波の最中に、遅れたチームの完了で減光が届く。
  const dim = createEnvelope("INTERFERENCE_ALL_TEAMS_COMPLETED", {
    sessionId: "session-A", teamId: null, stateVersion: 11,
    payload: { completed: true, effectType: "DIM_LIGHT", effectAt: "2026-10-30T00:00:00.500Z" },
  });
  await hub.relayHardwareEvent({ deliveryId: "late-dim", sourceSessionId: "session-A", message: dim });

  const wave = { effectType: "STOP_WAVE", startedAt, endsAt };
  assert.deepEqual(values.get("hardware_route_state").activeEffects, [wave, { effectType: "DIM_LIGHT" }],
    "減光は干渉の警告灯を終わらせるが、進行中の停止波は残す");

  // 再接続した機器にも停止波が同期される。
  socket.sent.length = 0;
  await new HardwareHub(ctx, env).webSocketMessage(socket, syncRequest());
  assert.deepEqual(socket.sent.at(-1).payload.activeEffects, [wave, { effectType: "DIM_LIGHT" }]);
});
