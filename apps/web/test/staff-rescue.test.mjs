import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const load = createRequire(import.meta.url);
const { createWsGameApi } = load("../src/lib/wsGameApi.ts");
const { ProtocolRejection } = load("../src/lib/GameApi.ts");
const { isMessage } = load("../../game-server/src/protocol/transport.ts");

test("Staff rescue uses existing team-scoped contracts and waits for Server results and state", async (t) => {
  const sockets = [];
  const original = globalThis.WebSocket;
  class FakeSocket {
    static OPEN = 1;
    readyState = 1;
    sent = [];
    constructor() { sockets.push(this); }
    send(raw) { this.sent.push(JSON.parse(raw)); }
    receive(message) { this.onmessage?.({ data: JSON.stringify(message) }); }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  globalThis.WebSocket = FakeSocket;
  const api = createWsGameApi({ url: "ws://localhost/ws", sessionId: "rescue-session", puzzle: { points: [], teams: [] }, connections: [] });
  const socket = sockets[0];
  t.after(() => { api.dispose(); globalThis.WebSocket = original; });
  socket.onopen();
  function sync(version, progress = {}) {
    socket.receive({ type: "STATE_SYNC", sessionId: "rescue-session", stateVersion: version, payload: {
      role: "STAFF_WEB", phase: "INTERFERENCE", teams: ["A", "B"].map((teamId) => ({
        teamId, interferenceCleared: false, finalPuzzleUnlocked: false, coordinatesRevealed: false,
        ready: false, wavelength: null, sensitivity: null, result: null,
        ...(teamId === "A" ? progress : {}),
      })),
    } });
  }
  sync(1);

  let completed = false;
  const force = api.forceClearInterference("A").then(() => { completed = true; });
  const forceRequest = socket.sent.at(-1);
  assert.equal(isMessage(forceRequest), true);
  assert.equal(forceRequest.type, "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED");
  assert.equal(forceRequest.sessionId, "rescue-session");
  assert.equal(forceRequest.teamId, null);
  assert.deepEqual(forceRequest.payload, { teamId: "A" });
  await Promise.resolve();
  assert.equal(completed, false, "sending is not acceptance");
  socket.receive({ type: "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED_RESULT", requestId: forceRequest.requestId, payload: { ok: true, teamId: "A" } });
  await force;
  assert.equal((await api.getSnapshot()).teams[0].finalPuzzleUnlocked, false, "RESULT must not fabricate the saved state");
  sync(2, { interferenceCleared: true, finalPuzzleUnlocked: true });
  assert.equal((await api.getSnapshot()).teams[0].finalPuzzleUnlocked, true);
  assert.equal((await api.getSnapshot()).teams[1].finalPuzzleUnlocked, false);

  const rejectedReady = api.markTeamReady("A");
  const rejectedRequest = socket.sent.at(-1);
  assert.equal(isMessage(rejectedRequest), true);
  assert.equal(rejectedRequest.type, "TEAM_READY_OVERRIDE_REQUESTED");
  assert.equal(rejectedRequest.teamId, null);
  assert.deepEqual(rejectedRequest.payload, { teamId: "A" });
  socket.receive({ type: "ERROR", requestId: rejectedRequest.requestId, payload: { code: "INVALID_STATE", message: "coordinates are not revealed", retryable: false } });
  await assert.rejects(rejectedReady, (error) => error instanceof ProtocolRejection && error.retryable === false && error.message.includes("coordinates are not revealed"));
  assert.equal((await api.getSnapshot()).teams[0].ready, false);

  sync(3, { interferenceCleared: true, finalPuzzleUnlocked: true, coordinatesRevealed: true });
  const ready = api.markTeamReady("A");
  const readyRequest = socket.sent.at(-1);
  assert.notEqual(readyRequest.requestId, rejectedRequest.requestId);
  socket.receive({ type: "TEAM_READY_OVERRIDE_REQUESTED_RESULT", requestId: readyRequest.requestId, payload: { ok: true, teamId: "A" } });
  await ready;
  sync(4, { interferenceCleared: true, finalPuzzleUnlocked: true, coordinatesRevealed: true, ready: true });
  assert.equal((await api.getSnapshot()).teams[0].ready, true);
  assert.equal((await api.getSnapshot()).teams[1].ready, false);
});

test("Staff time limit adjustment sends a valid request and the deadline comes from STATE_SYNC", async (t) => {
  const sockets = [];
  const original = globalThis.WebSocket;
  class FakeSocket {
    static OPEN = 1;
    readyState = 1;
    sent = [];
    constructor() { sockets.push(this); }
    send(raw) { this.sent.push(JSON.parse(raw)); }
    receive(message) { this.onmessage?.({ data: JSON.stringify(message) }); }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  globalThis.WebSocket = FakeSocket;
  const api = createWsGameApi({ url: "ws://localhost/ws", sessionId: "limit-session", puzzle: { points: [], teams: [] }, connections: [] });
  const socket = sockets[0];
  t.after(() => { api.dispose(); globalThis.WebSocket = original; });
  socket.onopen();
  const sync = (version, interferenceEndsAt) => socket.receive({ type: "STATE_SYNC", sessionId: "limit-session", stateVersion: version, payload: {
    role: "STAFF_WEB", phase: "INTERFERENCE", teams: [],
    interferenceStartedAt: "2026-11-02T10:00:00.000Z", interferenceEndsAt,
  } });
  sync(1, "2026-11-02T10:18:00.000Z");
  assert.equal((await api.getSnapshot()).global.interferenceEndsAt, "2026-11-02T10:18:00.000Z");

  const extend = api.adjustInterferenceDeadline(60);
  const request = socket.sent.at(-1);
  assert.equal(isMessage(request), true);
  assert.equal(request.type, "INTERFERENCE_DEADLINE_ADJUST_REQUESTED");
  assert.equal(request.teamId, null);
  assert.deepEqual(request.payload, { deltaSec: 60 });
  socket.receive({ type: "INTERFERENCE_DEADLINE_ADJUST_REQUESTED_RESULT", requestId: request.requestId, payload: {
    ok: true, interferenceStartedAt: "2026-11-02T10:00:00.000Z", interferenceEndsAt: "2026-11-02T10:19:00.000Z",
  } });
  await extend;
  sync(2, "2026-11-02T10:19:00.000Z");
  const global = (await api.getSnapshot()).global;
  assert.equal(global.interferenceEndsAt, "2026-11-02T10:19:00.000Z");
  assert.equal(global.interferenceStartedAt, "2026-11-02T10:00:00.000Z");
});
