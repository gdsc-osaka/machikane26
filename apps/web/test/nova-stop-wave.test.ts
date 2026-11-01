import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { NovaSnapshot } from "../src/features/nova/model.ts";
import { novaServerNow, novaStopWaveFrame } from "../src/features/nova/stop-wave.ts";
import { createNovaStaffSocketAdapter } from "../src/features/nova/server-adapter.ts";

const start = Date.parse("2026-11-01T09:00:00Z");
const snapshot: NovaSnapshot = {
  sessionId: "projection-test", connectionEpoch: "epoch", receivedSeq: 1, receivedAt: start,
  stateVersion: 1, sessionStatus: "ACTIVE", phase: "FINAL_TRANSMISSION", teams: [], participatingTeamIds: [],
  stopWaveEffectStarted: true, stopWaveEffectStartedAt: new Date(start).toISOString(),
  stopWaveEffectEndsAt: new Date(start + 15000).toISOString(), gameClearedAt: null,
};

test("Nova projection waits for the Server start, seeks on reconnect, and never replays after the end", () => {
  assert.equal(novaStopWaveFrame(snapshot, snapshot.sessionId, start - 1).visible, false);
  assert.equal(novaStopWaveFrame(snapshot, snapshot.sessionId, start - 1).preload, true);
  const middle = novaStopWaveFrame(snapshot, snapshot.sessionId, start + 6500);
  assert.equal(middle.visible, true);
  assert.equal(middle.elapsed, 6500);
  assert.equal(novaStopWaveFrame({ ...snapshot }, snapshot.sessionId, start + 6500).key, middle.key);
  assert.equal(novaStopWaveFrame(snapshot, snapshot.sessionId, start + 15000).visible, false);
  assert.equal(novaStopWaveFrame(snapshot, snapshot.sessionId, start + 25000).preload, false);
});

test("Old sessions, missing/invalid reservations and session disposal never start projection", () => {
  for (const state of [null, { ...snapshot, stopWaveEffectStarted: false },
    { ...snapshot, stopWaveEffectStartedAt: "invalid" }, { ...snapshot, sessionStatus: "FINISHED" as const },
    { ...snapshot, phase: "FINISHED" as const, gameClearedAt: null }])
    assert.equal(novaStopWaveFrame(state, snapshot.sessionId, start + 1000).visible, false);
  assert.equal(novaStopWaveFrame(snapshot, "next-session", start + 1000).visible, false);
  assert.equal(novaStopWaveFrame(snapshot, null, start + 1000).visible, false);
  const cleared = { ...snapshot, phase: "FINISHED" as const, sessionStatus: "FINISHED" as const,
    gameClearedAt: snapshot.stopWaveEffectEndsAt };
  assert.equal(novaStopWaveFrame(cleared, snapshot.sessionId, start + 15001).visible, false);
});

test("The source 15s is not stretched or restarted by different Server durations", () => {
  const longer = { ...snapshot, stopWaveEffectEndsAt: new Date(start + 20000).toISOString() };
  assert.equal(novaStopWaveFrame(longer, snapshot.sessionId, start + 17000).elapsed, 15000);
  assert.equal(novaStopWaveFrame(longer, snapshot.sessionId, start + 17000).visible, true);
  const shorter = { ...snapshot, stopWaveEffectEndsAt: new Date(start + 5000).toISOString() };
  assert.equal(novaStopWaveFrame(shorter, snapshot.sessionId, start + 5000).visible, false);
});

test("Output uses Control's TIME_SYNC anchor across windows, unaffected by an OS clock jump", () => {
  const anchor = { serverTimeMs: start, browserTimeMs: 10000 };
  const now = novaServerNow(anchor, 13000, start + 3600000);
  assert.equal(now, start + 3000);
  assert.equal(novaStopWaveFrame(snapshot, snapshot.sessionId, now).elapsed, 3000);
  assert.equal(novaServerNow(undefined, 13000, 123), 123);
  assert.equal(novaServerNow({ serverTimeMs: NaN, browserTimeMs: 0 }, 1, 123), 123);
});

test("Actual Nova Staff adapter sends TIME_SYNC, forwards a measured anchor, and stops timers on close", () => {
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
  }
  const oldSocket = globalThis.WebSocket;
  globalThis.WebSocket = Socket as unknown as typeof WebSocket;
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const received: NovaSnapshot[] = [];
  const adapter = createNovaStaffSocketAdapter({ url: "ws://localhost/ws", sessionId: snapshot.sessionId,
    callbacks: { onSnapshot: state => received.push(state), onStatusChange() {}, onSyncTimeoutChange() {} } });
  try {
    const socket = Socket.latest;
    socket.onopen?.();
    socket.receive({ type: "STATE_SYNC", sessionId: snapshot.sessionId, stateVersion: 1,
      payload: { ...snapshot, role: "STAFF_WEB" } });
    assert.equal(received.length, 1);
    mock.timers.tick(0);
    const measurement = socket.sent.find(frame => frame.type === "TIME_SYNC_REQUEST");
    assert.ok(measurement);
    const serverTime = new Date(Date.now() + 1000).toISOString();
    socket.receive({ protocolVersion: "0.1", type: "TIME_SYNC_RESULT", requestId: measurement.requestId,
      sessionId: null, teamId: null, timestamp: serverTime,
      payload: { receivedAt: serverTime, sentAt: serverTime } });
    assert.equal(received.length, 2, "clock update is forwarded without a new game STATE_SYNC");
    assert.ok(Number.isFinite(received[1].serverClock?.serverTimeMs));
    assert.ok(Number.isFinite(received[1].serverClock?.browserTimeMs));
    adapter.close();
    const count = socket.sent.length;
    mock.timers.tick(60000);
    assert.equal(socket.sent.length, count);
  } finally { adapter.close(); mock.timers.reset(); globalThis.WebSocket = oldSocket; }
});
