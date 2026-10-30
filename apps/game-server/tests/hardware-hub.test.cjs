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
  const sockets = [];
  const ctx = {
    getWebSockets: () => sockets,
    storage: {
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
  return { hub: new HardwareHub(ctx, env), values, socket, sockets, ctx, env };
}

const started = (sessionId, stateVersion = 1) => createEnvelope("INTERFERENCE_STARTED", {
  sessionId, teamId: null, stateVersion, payload: { phase: "INTERFERENCE" },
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
    payload: { completed: true, effectType: "DIM_LIGHT" },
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
