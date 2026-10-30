import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const load = createRequire(import.meta.url);

test("staff operations follow the management session, reject stale state, and close pending requests on switching", async () => {
  const sockets = [];
  const previousWindow = global.window;
  const previousSocket = global.WebSocket;
  class FakeSocket {
    static OPEN = 1;
    readyState = 0;
    sent = [];
    constructor(url) { this.url = url; sockets.push(this); }
    open() { this.readyState = 1; this.onopen?.(); }
    receive(message) { this.onmessage?.({ data: JSON.stringify(message) }); }
    send(raw) { this.sent.push(JSON.parse(raw)); }
    close() { this.readyState = 3; this.onclose?.(); }
    sync(sessionId, sensitivity = "High", sessionStatus = "ACTIVE", phase = "INTERFERENCE") {
      this.receive({ type: "STATE_SYNC", sessionId, stateVersion: 1, payload: {
        role: "STAFF_WEB", sessionStatus, phase, teams: [{ teamId: "A", sensitivity }],
      } });
    }
  }
  global.WebSocket = FakeSocket;
  global.window = { location: { href: "http://localhost:3000/staff" } };
  const previousUrl = process.env.NEXT_PUBLIC_GAME_SERVER_URL;
  const previousWsUrl = process.env.NEXT_PUBLIC_GAME_SERVER_WS_URL;
  const previousMode = process.env.NEXT_PUBLIC_STAFF_MODE;
  process.env.NEXT_PUBLIC_GAME_SERVER_WS_URL = "ws://localhost:8788/ws?sessionId=obsolete";
  delete process.env.NEXT_PUBLIC_STAFF_MODE;
  const { api, isConnected, pauseStaffOperations, setStaffSessionTarget } = load("../src/lib/api.ts");
  try {
    setStaffSessionTarget("first-session", true);
    assert.equal(new URL(sockets[0].url).searchParams.get("sessionId"), "first-session");
    sockets[0].open();
    assert.equal(isConnected(), false, "socket open is insufficient before initial STATE_SYNC");
    sockets[0].sync("first-session");
    assert.equal(isConnected(), true);
    assert.equal((await api.getSnapshot()).teams[0].sensitivity, "High");
    const pending = api.startInterference();
    assert.equal(sockets[0].sent.at(-1).sessionId, "first-session");
    const rejected = assert.rejects(pending, /接続を閉じました/);
    setStaffSessionTarget("next-session", true);
    await rejected;
    assert.equal(sockets[0].readyState, 3);
    assert.equal(new URL(sockets[1].url).searchParams.get("sessionId"), "next-session");
    await assert.rejects(api.getSnapshot(), /STATE_SYNC/);
    sockets[1].open();
    sockets[1].sync("first-session");
    assert.equal(isConnected(), false, "old-session sync cannot authorize actions in the new session");
    sockets[1].sync("next-session");
    const command = api.startInterference();
    const sent = sockets[1].sent.at(-1);
    assert.equal(sent.sessionId, "next-session");
    sockets[1].receive({ type: "INTERFERENCE_START_REQUESTED_RESULT", requestId: sent.requestId, payload: { ok: true } });
    await command;

    sockets[1].close();
    assert.equal(isConnected(), false);
    assert.equal((await api.getSnapshot()).global.sessionId, "next-session", "keep the old snapshot for read-only display");
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    assert.equal(sockets.length, 3);
    sockets[2].open();
    assert.equal(isConnected(), false, "reconnecting requires a new STATE_SYNC even when a previous snapshot exists");
    const beforeSync = sockets[2].sent.length;
    assert.throws(() => api.startInterference(), /接続と現在のセッション/);
    assert.equal(sockets[2].sent.length, beforeSync, "no command may be sent before reconnect sync");
    sockets[2].sync("first-session");
    assert.equal(isConnected(), false, "wrong-session sync cannot enable the reconnected socket");
    sockets[2].sync("next-session", "Low");
    assert.equal(isConnected(), true);
    assert.equal((await api.getSnapshot()).teams[0].sensitivity, "Low");
    const resumed = api.startInterference();
    const resumedRequest = sockets[2].sent.at(-1);
    sockets[2].receive({ type: "INTERFERENCE_START_REQUESTED_RESULT", requestId: resumedRequest.requestId, payload: { ok: true } });
    await resumed;

    setStaffSessionTarget("next-session", false);
    assert.equal(isConnected(), true, "a finished session can remain connected for read-only display");
    assert.throws(() => api.startInterference(), /接続と現在のセッション/);

    // Management permits game start in WAITING, while all other game operations stay blocked.
    sockets[2].sync("next-session", "Low", "WAITING", "OBSERVATION");
    assert.equal((await api.getSnapshot()).global.sessionStatus, "WAITING");
    setStaffSessionTarget("next-session", false, true);
    assert.throws(() => api.startInterference(), /接続と現在のセッション/);
    const start = api.startGame();
    const startRequest = sockets[2].sent.at(-1);
    assert.equal(startRequest.type, "GAME_START_REQUESTED");
    assert.equal(startRequest.sessionId, "next-session");
    sockets[2].receive({ type: "GAME_START_REQUESTED_RESULT", requestId: startRequest.requestId, payload: { ok: true } });
    await start;
    pauseStaffOperations();
    assert.throws(() => api.startGame(), /開始前のセッション/);
    setStaffSessionTarget("next-session", true, false);
    assert.throws(() => api.startGame(), /開始前のセッション/);
  } finally {
    setStaffSessionTarget(null, false);
    global.window = previousWindow;
    global.WebSocket = previousSocket;
    for (const [key, value] of Object.entries({ NEXT_PUBLIC_GAME_SERVER_URL: previousUrl, NEXT_PUBLIC_GAME_SERVER_WS_URL: previousWsUrl, NEXT_PUBLIC_STAFF_MODE: previousMode })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
