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
  const socket = {
    readyState: 1, sent: [],
    attachment: { identity: { role: "HARDWARE", clientId: "sound-pc-01", expiresAt: null } },
    deserializeAttachment() { return this.attachment; },
    send(raw) { const message = JSON.parse(raw); assert.equal(isMessage(message), true); this.sent.push(message); },
    close() { this.readyState = 3; },
  };
  sockets.push(socket);
  return { hub: new HardwareHub(ctx, { HARDWARE_DEVICE_TOKEN: "hardware-token" }), values, socket, sockets };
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
  assert.equal(socket.sent.length, 0);

  const event = started("session-A", 8);
  const first = await hub.relayHardwareEvent({ deliveryId: "event-session-A-start", sourceSessionId: "session-A", message: event });
  const replay = await hub.relayHardwareEvent({ deliveryId: "event-session-A-start", sourceSessionId: "session-A", message: event });
  const second = await hub.relayHardwareEvent({ deliveryId: "event-session-A-other", sourceSessionId: "session-A", message: event });

  assert.equal(first.status, "accepted");
  assert.equal(replay.status, "duplicate");
  assert.equal(second.status, "accepted");
  assert.deepEqual(socket.sent.map((message) => message.stateVersion), [2, 3]);
  assert.deepEqual(socket.sent.map((message) => message.sessionId), ["session-A", "session-A"]);
  assert.equal(socket.sent.length, 2, "the duplicate is not emitted twice");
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
  assert.equal(socket.sent.length, 1);
});
