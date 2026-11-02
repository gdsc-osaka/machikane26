import assert from "node:assert/strict";
import { mock, test } from "node:test";
import {
  createNovaStaffSocketAdapter,
  type NovaStaffSocketStatus,
} from "../src/features/nova/server-adapter.ts";

const sessionId = "s-staff-socket-01";

/** ブラウザの WebSocket の代わり。open / drop / receive で Server 側の振る舞いを再現する。 */
class Socket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  static all: Socket[] = [];
  readyState = Socket.CONNECTING;
  closedByClient = false;
  sent: Array<{ type: string }> = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { Socket.all.push(this); }
  send(text: string) { this.sent.push(JSON.parse(text)); }
  close() { this.readyState = Socket.CLOSED; this.closedByClient = true; }
  open() { this.readyState = Socket.OPEN; this.onopen?.(); }
  drop(code = 1006) { this.readyState = Socket.CLOSED; this.onclose?.({ code }); }
  receive(value: object) { this.onmessage?.({ data: JSON.stringify(value) }); }
  requests() { return this.sent.filter((frame) => frame.type === "STATE_SYNC_REQUESTED").length; }
}

const stateSync = {
  type: "STATE_SYNC", sessionId, stateVersion: 1,
  payload: { role: "STAFF_WEB", sessionStatus: "ACTIVE", phase: "OBSERVATION", teams: [] },
};

function latest() { return Socket.all[Socket.all.length - 1]; }

function withAdapter(run: (ctx: {
  statuses: NovaStaffSocketStatus[];
  syncTimeouts: boolean[];
  snapshots: number;
  adapter: ReturnType<typeof createNovaStaffSocketAdapter>;
  online: () => void;
}) => void) {
  const oldSocket = globalThis.WebSocket;
  const hadWindow = "window" in globalThis;
  const oldWindow = (globalThis as { window?: unknown }).window;
  const fakeWindow = new EventTarget();
  globalThis.WebSocket = Socket as unknown as typeof WebSocket;
  (globalThis as { window?: unknown }).window = fakeWindow;
  Socket.all = [];
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1_000_000 });
  const ctx = {
    statuses: [] as NovaStaffSocketStatus[],
    syncTimeouts: [] as boolean[],
    snapshots: 0,
    adapter: null as unknown as ReturnType<typeof createNovaStaffSocketAdapter>,
    online: () => { fakeWindow.dispatchEvent(new Event("online")); },
  };
  ctx.adapter = createNovaStaffSocketAdapter({
    url: "ws://localhost/ws", sessionId,
    callbacks: {
      onSnapshot: () => { ctx.snapshots++; },
      onStatusChange: (status) => { ctx.statuses.push(status); },
      onSyncTimeoutChange: (timedOut) => { ctx.syncTimeouts.push(timedOut); },
    },
  });
  try {
    run(ctx);
  } finally {
    ctx.adapter.close();
    mock.timers.reset();
    globalThis.WebSocket = oldSocket;
    if (hadWindow) (globalThis as { window?: unknown }).window = oldWindow;
    else delete (globalThis as { window?: unknown }).window;
  }
}

test("開かないまま止まった接続の試行は5秒で捨てて張り直す", () => {
  withAdapter(({ statuses }) => {
    const hung = latest();
    mock.timers.tick(4_999);
    assert.equal(Socket.all.length, 1);
    assert.equal(hung.closedByClient, false);

    mock.timers.tick(1);
    assert.equal(hung.closedByClient, true);
    assert.equal(statuses.at(-1), "disconnected");

    mock.timers.tick(1_000);
    assert.equal(Socket.all.length, 2);
    latest().open();
    assert.equal(statuses.at(-1), "open");
    // 捨てた試行が後から開いても、閉じても、もう扱わない。
    hung.onopen?.();
    hung.onclose?.({ code: 1006 });
    assert.equal(statuses.at(-1), "open");
  });
});

test("張り直す間隔は5秒で頭打ちになり、つながれば1秒に戻る", () => {
  withAdapter(() => {
    for (const delayMs of [1_000, 2_000, 4_000, 5_000, 5_000]) {
      const count = Socket.all.length;
      latest().drop();
      mock.timers.tick(delayMs - 1);
      assert.equal(Socket.all.length, count, `${delayMs} ms より前には張り直さない`);
      mock.timers.tick(1);
      assert.equal(Socket.all.length, count + 1, `${delayMs} ms で張り直す`);
    }
    latest().open();
    latest().drop();
    mock.timers.tick(1_000);
    latest().open();
    assert.equal(Socket.all.length, 7);
  });
});

test("状態の要求に応答しない接続は張り直し、次の同期で SYNC_TIMEOUT を外す", () => {
  withAdapter((ctx) => {
    const stale = latest();
    stale.open();
    stale.receive(stateSync);
    assert.equal(ctx.snapshots, 1);

    assert.equal(ctx.adapter.requestStateSync(), true);
    mock.timers.tick(5_000);
    assert.deepEqual(ctx.syncTimeouts, [true]);
    assert.equal(stale.closedByClient, true);
    assert.equal(ctx.statuses.at(-1), "disconnected");

    mock.timers.tick(1_000);
    const fresh = latest();
    assert.notEqual(fresh, stale);
    fresh.open();
    fresh.receive(stateSync);
    assert.deepEqual(ctx.syncTimeouts, [true, false]);
    assert.equal(ctx.snapshots, 2);
  });
});

test("なにも受信しないまま20秒たったら状態を取り直して、接続が生きているか確かめる", () => {
  withAdapter(() => {
    const socket = latest();
    socket.open();
    socket.receive(stateSync);
    mock.timers.tick(15_000);
    socket.receive(stateSync);
    mock.timers.tick(5_000);
    assert.equal(socket.requests(), 0, "直前に受信していれば確かめない");
    mock.timers.tick(20_000);
    assert.equal(socket.requests(), 1);
  });
});

test("通信が戻ったと知らされたら、張り直しの待ちや止まった試行を捨ててすぐ張り直す", () => {
  withAdapter((ctx) => {
    latest().open();
    latest().drop();
    assert.equal(Socket.all.length, 1);
    ctx.online();
    assert.equal(Socket.all.length, 2, "張り直しの待ちを打ち切る");

    const hung = latest();
    ctx.online();
    assert.equal(hung.closedByClient, true, "開いていない試行は捨てる");
    assert.equal(Socket.all.length, 3);

    latest().open();
    ctx.online();
    assert.equal(Socket.all.length, 3, "開いている接続はそのまま");
    assert.equal(latest().requests(), 1, "開いている接続は状態を取り直して確かめる");
  });
});

test("認証切れでは張り直さず、表示も認証切れのまま", () => {
  withAdapter((ctx) => {
    latest().open();
    latest().drop(1008);
    assert.equal(ctx.statuses.at(-1), "auth_expired");
    mock.timers.tick(60_000);
    ctx.online();
    assert.equal(Socket.all.length, 1);
  });

  withAdapter((ctx) => {
    const socket = latest();
    socket.open();
    socket.receive({ type: "ERROR", payload: { code: "UNAUTHENTICATED", message: "expired" } });
    assert.equal(ctx.statuses.at(-1), "auth_expired");
    socket.drop(1008);
    mock.timers.tick(60_000);
    ctx.online();
    assert.equal(ctx.statuses.at(-1), "auth_expired");
    assert.equal(Socket.all.length, 1);
    assert.equal(ctx.adapter.requestStateSync(), false);
  });
});
