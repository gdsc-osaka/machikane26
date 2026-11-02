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
function fixture() {
  const received: boolean[] = [];
  const adapter = createNovaStaffSocketAdapter({ url: "ws://localhost/ws", sessionId,
    callbacks: { onSnapshot: (state) => received.push(state.stopWaveEffectStarted), onStatusChange() {}, onSyncTimeoutChange() {} } });
  Socket.latest.onopen?.();
  Socket.latest.receive(snapshot(sessionId, false));
  return { adapter, received, socket: Socket.latest };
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
    socket.receive(stopWaveEvent(sessionId));
    socket.receive(stopWaveEvent(sessionId));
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
    socket.receive(stopWaveEvent(sessionId));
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
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    assert.equal(adapter.requestStateSync(), true);
    socket.receive(stopWaveEvent(sessionId));
    mock.timers.tick(150);
    adapter.switchSession("next-session");
    const next = Socket.latest;
    next.onopen?.();
    next.receive(snapshot("next-session", false));
    mock.timers.tick(200);
    assert.equal(next.syncCount(), 0);
  } finally { adapter.close(); uninstall(); }
});

test("a reconnect discards the old connection's queued resync", () => {
  const uninstall = install(); const {adapter, socket} = fixture();
  try {
    assert.equal(adapter.requestStateSync(), true);
    socket.receive(stopWaveEvent(sessionId));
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
    socket.receive(stopWaveEvent(sessionId));
    socket.receive(snapshot(sessionId, false));
    mock.timers.tick(150);
    assert.equal(socket.syncCount(), 2);
    socket.receive(snapshot(sessionId, true));
    mock.timers.tick(1000);
    assert.equal(socket.syncCount(), 2);
  } finally { adapter.close(); uninstall(); }
});
