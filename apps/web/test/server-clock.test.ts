// lib/game-server/server-clock.ts のテスト（NTP と同じ式・最小往復の選択・時計の飛び・接続での送受信）。
//   npm test --workspace @machikane26/web
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { parseMessage, type Message } from "@machikane26/ts-contracts";
import { GameServerConnection } from "../src/lib/game-server/connection.ts";
import { ServerClock } from "../src/lib/game-server/server-clock.ts";

/** 単調な時計と OS の時計を手で進める。OS の時計は Server より 1234ms 進んでいる */
function fakeClock() {
  const time = { monotonic: 1_000, wall: 1_000_000 + 1_234 };
  const clock = new ServerClock(() => time.monotonic, () => time.wall);
  return { clock, time };
}

test("測定前は OS の時計を使い、往復が最も短い測定で Server の時刻に合わせる", () => {
  const { clock, time } = fakeClock();
  assert.equal(clock.now(), time.wall);
  assert.equal(clock.estimate(), null);

  // Server の時刻 = 単調な時計 + 999_000。往復 80ms（上りが遅い）と 20ms（対称）
  assert.equal(clock.addSample(1_000, 1_000_070, 1_000_070, 1_080), true);
  assert.equal(clock.addSample(2_000, 1_001_010, 1_001_010, 2_020), true);
  time.monotonic = 3_000;
  time.wall = 1_002_000 + 1_234;
  assert.equal(clock.now(), 1_002_000);
  assert.deepEqual(clock.estimate(), { deviceAheadMs: 1_234, errorMs: 10 });
});

test("Server 内の処理時間は往復に数えず、負や長すぎる往復は使わない", () => {
  const { clock } = fakeClock();
  // 受信から返信まで Server が 300ms かけても、往復は 20ms
  assert.equal(clock.addSample(1_000, 1_000_010, 1_000_310, 1_320), true);
  assert.deepEqual(clock.estimate()?.errorMs, 10);
  assert.equal(clock.addSample(2_000, 1_001_000, 1_001_100, 2_050), false, "負の往復");
  assert.equal(clock.addSample(3_000, 1_002_000, 1_002_000, 6_100), false, "3 秒を超える往復");
  assert.equal(clock.addSample(Number.NaN, 1_002_000, 1_002_000, 3_010), false);
});

test("誤差の範囲を超えて食い違った測定が来たら、端末の時計が止まったとみなして古い測定を捨てる", () => {
  const { clock, time } = fakeClock();
  clock.addSample(1_000, 1_000_005, 1_000_005, 1_010);
  // スリープで単調な時計が 5 秒止まった後: 往復は長いが、新しい offset が正しい
  clock.addSample(2_000, 1_006_050, 1_006_050, 2_100);
  time.monotonic = 3_000;
  assert.equal(clock.now(), 1_007_000);
});

test("2 分より古い測定は、往復が短くても新しい測定に置き換える", () => {
  const { clock, time } = fakeClock();
  clock.addSample(1_000, 1_000_002, 1_000_002, 1_004);
  // 2 分後: 水晶のずれで 6ms 進んだ。誤差の範囲内なので捨てずに足し、古い方は期間外で外れる
  clock.addSample(121_100, 1_120_106, 1_120_106, 121_120);
  time.monotonic = 122_000;
  assert.equal(clock.now(), 1_120_996);
});

class FakeSocket {
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  private listeners = new Map<string, ((event: unknown) => void)[]>();
  addEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  send(raw: string) {
    this.sent.push(JSON.parse(raw));
  }
  close() {}
  emit(type: string, event: unknown = {}) {
    if (type === "open") this.readyState = 1;
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  receive(message: object) {
    this.emit("message", { data: JSON.stringify(message) });
  }
}

function connect() {
  const { clock, time } = fakeClock();
  const sockets: FakeSocket[] = [];
  const received: Message[] = [];
  const connection = new GameServerConnection({
    url: "ws://test/ws",
    clock,
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket as unknown as WebSocket;
    },
    onMessage: (message) => received.push(message),
  });
  connection.connect();
  sockets[0].emit("open");
  return { connection, socket: sockets[0], received, clock, time };
}

const result = (requestId: unknown, at: string) => ({
  protocolVersion: "0.1", type: "TIME_SYNC_RESULT", requestId, sessionId: null, teamId: null,
  timestamp: at, payload: { receivedAt: at, sentAt: at },
});
const timeSyncRequests = (socket: FakeSocket) => socket.sent.filter((frame) => frame.type === "TIME_SYNC_REQUEST");

test("つながると 100ms おきに 8 回測り、30 秒ごとに 3 回測り直す。返事は画面へ渡さない", () => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  try {
    const { connection, socket, received, clock, time } = connect();
    mock.timers.tick(800);
    const requests = timeSyncRequests(socket);
    assert.equal(requests.length, 8);
    assert.deepEqual(requests.map(({ sessionId, teamId }) => [sessionId, teamId]), Array(8).fill([null, null]));
    assert.equal(parseMessage(JSON.stringify(requests[0])).ok, true, "Schema どおりの TIME_SYNC_REQUEST");

    time.monotonic += 20;
    socket.receive(result(requests[0].requestId, "2026-10-30T00:00:00.000Z"));
    assert.equal(clock.estimate()?.errorMs, 10);
    assert.deepEqual(received, []);

    // 30 秒の時点で 3 回分の送信が予約される（予約された timer は次の tick で進む）
    mock.timers.tick(30_000 - 800);
    mock.timers.tick(200);
    assert.equal(timeSyncRequests(socket).length, 11);
    connection.close();
    mock.timers.tick(60_000);
    assert.equal(timeSyncRequests(socket).length, 11, "閉じたら送らない");
  } finally {
    mock.timers.reset();
  }
});

test("TIME_SYNC を知らない古い Server が ERROR を返したら、その接続では測るのをやめる", () => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  try {
    const { connection, socket, received } = connect();
    mock.timers.tick(0);
    const [first] = timeSyncRequests(socket);
    socket.receive({
      protocolVersion: "0.1", type: "ERROR", requestId: first.requestId, sessionId: null, teamId: null,
      timestamp: "2026-10-30T00:00:00.000Z", payload: { code: "UNKNOWN_TYPE", message: "Unknown type", retryable: false },
    });
    mock.timers.tick(60_000);
    assert.equal(timeSyncRequests(socket).length, 1);
    assert.deepEqual(received, [], "測定の ERROR は画面へ渡さない");
    connection.close();
  } finally {
    mock.timers.reset();
  }
});
