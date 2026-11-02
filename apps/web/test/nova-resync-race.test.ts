import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createNovaStaffSocketAdapter } from "../src/features/nova/server-adapter.ts";

const sessionId = "isolated-nova-race";
const baseTime = "2026-11-01T09:00:00.000Z";
class Socket {
  static OPEN = 1;
  static latest: Socket;
  readyState = 1;
  sent: Array<{ type: string; requestId: string }> = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  constructor() { Socket.latest = this; }
  send(text: string) { this.sent.push(JSON.parse(text)); }
  close() { this.readyState = 3; this.onclose?.({ code: 1000 }); }
  receive(value: object) { this.onmessage?.({ data: JSON.stringify(value) }); }
  syncCount() { return this.sent.filter(frame => frame.type === "STATE_SYNC_REQUESTED").length; }
}
function snapshot(id: string, reserved: boolean) {
  return { protocolVersion: "0.1", type: "STATE_SYNC", sessionId: id, teamId: null, stateVersion: reserved ? 2 : 1,
    timestamp: baseTime, payload: { role: "STAFF_WEB", sessionStatus: "ACTIVE", phase: "FINAL_TRANSMISSION", teams: [],
      participatingTeamIds: [], finalTransmissionReason: "STAFF", stopWaveEffectStarted: reserved,
      stopWaveEffectStartedAt: reserved ? "2026-11-01T09:00:02.000Z" : null,
      stopWaveEffectEndsAt: reserved ? "2026-11-01T09:00:17.000Z" : null, gameClearedAt: null } };
}
function stopWaveEvent(id: string) {
  return { protocolVersion: "0.1", type: "STOP_WAVE_EFFECT_STARTED", sessionId: id, teamId: null, stateVersion: 2,
    timestamp: baseTime, payload: { started: true, startedAt: "2026-11-01T09:00:02.000Z", endsAt: "2026-11-01T09:00:17.000Z" } };
}
function otherEvent(id: string) {
  return { protocolVersion: "0.1", type: "FINAL_TRANSMISSION_STARTED", sessionId: id, teamId: null,
    stateVersion: 1, timestamp: baseTime, payload: { phase: "FINAL_TRANSMISSION" } };
}
function fixture() {
  const received: boolean[] = [];
  const timeouts: boolean[] = [];
  // The Nova engine clears SYNC_TIMEOUT whenever it applies any snapshot.
  let hold = false;
  const adapter = createNovaStaffSocketAdapter({ url: "ws://localhost/ws", sessionId,
    callbacks: { onSnapshot: (state) => { received.push(state.stopWaveEffectStarted); hold = false; },
      onStatusChange() {}, onSyncTimeoutChange: (v) => { timeouts.push(v); hold = v; } } });
  Socket.latest.onopen?.();
  Socket.latest.receive(snapshot(sessionId, false));
  return { adapter, received, timeouts, getHold: () => hold, socket: Socket.latest };
}
function install() {
  const original = globalThis.WebSocket;
  globalThis.WebSocket = Socket as unknown as typeof WebSocket;
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  return () => { mock.timers.reset(); globalThis.WebSocket = original; };
}

test("an event during an older in-flight snapshot causes one follow-up snapshot", () => {
  const uninstall = install(); const {adapter, received, socket} = fixture();
  try {
    assert.equal(adapter.requestStateSync(), true);
    assert.equal(socket.syncCount(), 1);
    socket.receive(otherEvent(sessionId));
    socket.receive(otherEvent(sessionId));
    mock.timers.tick(150);
    assert.equal(socket.syncCount(), 1, "no overlapping request");
    socket.receive(snapshot(sessionId, false));
    mock.timers.tick(150);
    assert.equal(socket.syncCount(), 2, "request state again after a potentially stale response");
    socket.receive(snapshot(sessionId, true));
    assert.equal(received.at(-1), true);
    mock.timers.tick(1000);
    assert.equal(socket.syncCount(), 2, "duplicate events coalesce without polling");
  } finally { adapter.close(); uninstall(); }
});

test("an event queued behind a timed-out snapshot receives one follow-up request", () => {
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    assert.equal(adapter.requestStateSync(), true);
    socket.receive(otherEvent(sessionId));
    mock.timers.tick(150);
    mock.timers.tick(4850);
    mock.timers.tick(150);
    assert.equal(socket.syncCount(), 2);
    socket.receive(snapshot(sessionId, true));
    mock.timers.tick(1000);
    assert.equal(socket.syncCount(), 2);
  } finally { adapter.close(); uninstall(); }
});

test("a queued snapshot cannot leak to a different session", () => {
  const uninstall = install(); const {adapter, received, socket} = fixture();
  try {
    assert.equal(adapter.requestStateSync(), true);
    socket.receive(otherEvent(sessionId));
    mock.timers.tick(150);
    adapter.switchSession("next-session");
    const next = Socket.latest;
    next.onopen?.();
    next.receive(snapshot("next-session", false));
    const before = received.length;
    socket.receive(snapshot(sessionId, true));
    socket.receive(stopWaveEvent(sessionId));
    mock.timers.tick(200);
    assert.equal(next.syncCount(), 0);
    assert.equal(received.length, before, "late frames from the old socket are ignored");
  } finally { adapter.close(); uninstall(); }
});

test("a reconnect discards the old connection's queued resync", () => {
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    assert.equal(adapter.requestStateSync(), true);
    socket.receive(otherEvent(sessionId));
    mock.timers.tick(150);
    socket.close();
    mock.timers.tick(1000);
    const next = Socket.latest;
    assert.notEqual(next, socket);
    next.onopen?.();
    next.receive(snapshot(sessionId, false));
    mock.timers.tick(200);
    assert.equal(next.syncCount(), 0);
  } finally { adapter.close(); uninstall(); }
});

test("an event whose debounce fires after the old response still triggers one sync", () => {
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    assert.equal(adapter.requestStateSync(), true);
    socket.receive(otherEvent(sessionId));
    socket.receive(snapshot(sessionId, false));
    mock.timers.tick(150);
    assert.equal(socket.syncCount(), 2);
    socket.receive(snapshot(sessionId, true));
    mock.timers.tick(1000);
    assert.equal(socket.syncCount(), 2);
  } finally { adapter.close(); uninstall(); }
});

test("authentication failure suppresses further requests and snapshots until a new socket", () => {
  const uninstall = install(); const {adapter, received, socket} = fixture();
  try {
    assert.equal(adapter.requestStateSync(), true);
    socket.receive(stopWaveEvent(sessionId));
    mock.timers.tick(150);
    socket.receive({ type: "ERROR", payload: { code: "UNAUTHENTICATED", message: "expired" } });
    socket.receive(stopWaveEvent(sessionId));
    socket.receive(snapshot(sessionId, true));
    mock.timers.tick(6000);
    assert.equal(socket.syncCount(), 2, "events after auth failure cannot send more requests");
    assert.equal(received.at(-1), false, "a post-failure snapshot is not trusted");
    assert.equal(adapter.requestStateSync(), false);
    adapter.switchSession("next-session");
    const next = Socket.latest;
    next.onopen?.();
    next.receive(snapshot("next-session", false));
    assert.equal(adapter.requestStateSync(), true, "a new socket can sync");
  } finally { adapter.close(); uninstall(); }
});

test("authentication failure on a TIME_SYNC request is not swallowed by clock handling", () => {
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    mock.timers.tick(0);
    const clockRequest = socket.sent.find(frame => frame.type === "TIME_SYNC_REQUEST");
    assert.ok(clockRequest);
    socket.receive({ protocolVersion: "0.1", type: "ERROR", requestId: clockRequest.requestId,
      sessionId: null, teamId: null, timestamp: baseTime,
      payload: { code: "UNAUTHENTICATED", message: "expired", retryable: false } });
    assert.equal(adapter.requestStateSync(), false);
  } finally { adapter.close(); uninstall(); }
});

test("stop-wave event version causes a bounded catch-up after unrelated old snapshots", () => {
  const uninstall = install(); const {adapter, received, socket} = fixture();
  try {
    assert.equal(adapter.requestStateSync(), true);
    socket.receive(stopWaveEvent(sessionId));
    assert.equal(socket.syncCount(), 2, "stop-wave sends one urgent parallel request immediately");
    socket.receive(snapshot(sessionId, false));
    socket.receive(snapshot(sessionId, false));
    assert.equal(socket.syncCount(), 2);
    // A different, late pre-reservation response has no requestId, so it can appear to
    // complete the second request even though the event's version is still missing.
    mock.timers.tick(1000);
    mock.timers.tick(150);
    assert.equal(socket.syncCount(), 3, "stateVersion 1 cannot satisfy event version 2");
    socket.receive(snapshot(sessionId, true));
    assert.equal(received.at(-1), true);
    mock.timers.tick(1000);
    assert.equal(socket.syncCount(), 3, "once version is reached there is no ongoing polling");
  } finally { adapter.close(); uninstall(); }
});

test("duplicate stop-wave notifications and permanently stale responses cannot cause endless sync", () => {
  const uninstall = install(); const {adapter, socket, timeouts} = fixture();
  try {
    socket.receive(stopWaveEvent(sessionId));
    mock.timers.tick(150);
    for (let i = 0; i < 8; i++) {
      socket.receive(snapshot(sessionId, false));
      socket.receive(stopWaveEvent(sessionId));
      mock.timers.tick(150);
    }
    assert.ok(socket.syncCount() <= 4, `bounded catch-up, got ${socket.syncCount()} requests`);
    assert.equal(timeouts.at(-1), true, "stale exhaustion is visible to the controller");
    socket.receive(snapshot(sessionId, true));
    assert.equal(timeouts.at(-1), false, "a delayed current snapshot clears the warning");
    mock.timers.tick(60000);
    assert.ok(socket.syncCount() <= 4, "no unbounded timer-based retries");
  } finally { adapter.close(); uninstall(); }
});

test("version-exhausted warning survives unrelated debounce and clock snapshot re-publication", () => {
  const uninstall = install(); const {adapter, socket, timeouts, getHold} = fixture();
  try {
    mock.timers.tick(0);
    const clockRequest = socket.sent.find(frame => frame.type === "TIME_SYNC_REQUEST");
    assert.ok(clockRequest);
    socket.receive(stopWaveEvent(sessionId));
    mock.timers.tick(150);
    for (let i = 0; i < 4; i++) {
      socket.receive(snapshot(sessionId, false));
      mock.timers.tick(150);
    }
    assert.equal(timeouts.at(-1), true);
    assert.equal(getHold(), true);
    // An unrelated event reserves the debounce; a stale snapshot arrives before it fires.
    socket.receive(otherEvent(sessionId));
    socket.receive(snapshot(sessionId, false));
    assert.equal(timeouts.at(-1), true, "stale snapshot must reassert the warning");
    assert.equal(getHold(), true, "the real engine clears holds on snapshot before callback reassertion");
    // Clock measurements re-publish the same stale snapshot; they must not clear the warning either.
    socket.receive({ protocolVersion: "0.1", type: "TIME_SYNC_RESULT", requestId: clockRequest.requestId,
      sessionId: null, teamId: null, timestamp: baseTime, payload: { receivedAt: baseTime, sentAt: baseTime } });
    assert.equal(timeouts.at(-1), true);
    assert.equal(getHold(), true, "clock snapshot re-publication must reassert the warning");
    socket.receive(snapshot(sessionId, true));
    assert.equal(timeouts.at(-1), false, "the actual scheduled snapshot resolves the warning");
    assert.equal(getHold(), false);
  } finally { adapter.close(); uninstall(); }
});

test("a newer stop-wave notification cannot reset the per-connection request budget", () => {
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    socket.receive(stopWaveEvent(sessionId));
    mock.timers.tick(150);
    for (let i = 0; i < 12; i++) {
      socket.receive(snapshot(sessionId, false));
      socket.receive({ ...stopWaveEvent(sessionId), stateVersion: 3 + i });
      mock.timers.tick(150);
    }
    assert.ok(socket.syncCount() <= 4, `higher versions must not reset the budget: got ${socket.syncCount()}`);
    mock.timers.tick(60000);
    assert.ok(socket.syncCount() <= 4);
  } finally { adapter.close(); uninstall(); }
});

test("a version-current snapshot cannot complete catch-up in an ineligible phase", () => {
  const uninstall = install(); const {adapter, socket, getHold} = fixture();
  try {
    socket.receive(stopWaveEvent(sessionId));
    mock.timers.tick(150);
    const valid = snapshot(sessionId, true);
    const invalid = { ...valid, payload: { ...valid.payload, phase: "OBSERVATION" } };
    for (let i = 0; i < 4; i++) { socket.receive(invalid); mock.timers.tick(150); }
    assert.equal(getHold(), true, "a version-current but ineligible state is not projection-ready");
    socket.receive(valid);
    assert.equal(getHold(), false);
  } finally { adapter.close(); uninstall(); }
});

test("FINISHED without clear is not eligible; a completed cleared snapshot is eligible", () => {
  const uninstall = install(); const {adapter, socket, getHold} = fixture();
  try {
    socket.receive(stopWaveEvent(sessionId));
    mock.timers.tick(150);
    const valid = snapshot(sessionId, true);
    const invalid = { ...valid, payload: { ...valid.payload, phase: "FINISHED", sessionStatus: "FINISHED" } };
    for (let i = 0; i < 4; i++) { socket.receive(invalid); mock.timers.tick(150); }
    assert.equal(getHold(), true);
    socket.receive({ ...invalid, payload: { ...invalid.payload, gameClearedAt: "2026-11-01T09:00:17.000Z" } });
    assert.equal(getHold(), false);
  } finally { adapter.close(); uninstall(); }
});

test("only a schema-valid same-session new stop wave adds one immediate parallel request", () => {
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    assert.equal(adapter.requestStateSync(), true);
    socket.receive({ ...stopWaveEvent(sessionId), payload: {} });
    assert.equal(socket.syncCount(), 1, "invalid event cannot trigger urgent work");
    // A valid new event must not wait for the normal 5-second timeout or debounce.
    socket.receive(stopWaveEvent(sessionId));
    socket.receive(stopWaveEvent(sessionId));
    assert.equal(socket.syncCount(), 2);
    mock.timers.tick(150);
    assert.equal(socket.syncCount(), 2, "duplicates do not add more parallel requests");
    socket.receive(snapshot(sessionId, true));
    socket.receive(snapshot(sessionId, false));
    mock.timers.tick(2000);
    assert.equal(socket.syncCount(), 2, "late old snapshot does not re-arm a completed target");
  } finally { adapter.close(); uninstall(); }
});

test("a legacy event without stateVersion still causes exactly one normal resync", () => {
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    const event = { ...stopWaveEvent(sessionId), stateVersion: undefined };
    socket.receive(event);
    mock.timers.tick(150);
    assert.equal(socket.syncCount(), 1);
    socket.receive(snapshot(sessionId, false));
    mock.timers.tick(1000);
    assert.equal(socket.syncCount(), 1);
  } finally { adapter.close(); uninstall(); }
});

test("a current snapshot suppresses duplicate stop-wave broadcasts", () => {
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    socket.receive(snapshot(sessionId, true));
    socket.receive(stopWaveEvent(sessionId));
    socket.receive(stopWaveEvent(sessionId));
    mock.timers.tick(1000);
    assert.equal(socket.syncCount(), 0);
  } finally { adapter.close(); uninstall(); }
});

test("stop-wave version retries are bounded even when every sync times out", () => {
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    socket.receive(stopWaveEvent(sessionId));
    mock.timers.tick(150);
    for (let i = 0; i < 6; i++) {
      mock.timers.tick(5000);
      mock.timers.tick(150);
    }
    assert.equal(socket.syncCount(), 4, "one initial sync plus at most three catch-ups");
  } finally { adapter.close(); uninstall(); }
});

test("normal and urgent requests both timing out still leave only bounded catch-ups", () => {
  const uninstall = install(); const {adapter, socket, timeouts} = fixture();
  try {
    assert.equal(adapter.requestStateSync(), true);
    socket.receive(stopWaveEvent(sessionId));
    assert.equal(socket.syncCount(), 2);
    for (let i = 0; i < 8; i++) {
      mock.timers.tick(1000);
      mock.timers.tick(4000);
      mock.timers.tick(150);
    }
    assert.ok(socket.syncCount() <= 5, `two initial requests plus at most three catch-ups, got ${socket.syncCount()}`);
    assert.equal(timeouts.at(-1), true);
  } finally { adapter.close(); uninstall(); }
});

test("a versioned stop-wave event from another session never triggers an urgent request", () => {
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    assert.equal(adapter.requestStateSync(), true);
    socket.receive(stopWaveEvent("another-session"));
    assert.equal(socket.syncCount(), 1);
  } finally { adapter.close(); uninstall(); }
});

test("a session switch resets the stop-wave event version and retry budget", () => {
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    socket.receive(stopWaveEvent(sessionId));
    mock.timers.tick(150);
    adapter.switchSession("next-session");
    const next = Socket.latest;
    next.onopen?.();
    next.receive(snapshot("next-session", false));
    next.receive(stopWaveEvent("next-session"));
    mock.timers.tick(150);
    assert.equal(next.syncCount(), 1, "same event version in the new session is not considered a duplicate");
  } finally { adapter.close(); uninstall(); }
});
