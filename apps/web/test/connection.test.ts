// lib/game-server/connection.ts のテスト（返事の受け取り・古い version の扱い・置き換えられた接続）。
//   npm test --workspace @machikane26/web
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Message } from "@machikane26/ts-contracts";
import { GameServerConnection, type ConnectionStatus } from "../src/lib/game-server/connection.ts";

/** WebSocket の代わり。テストから open / message / close を起こす */
class FakeSocket {
  readyState = 0;
  sent: unknown[] = [];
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

const envelope = (type: string, payload: object, extra: object) => ({
  protocolVersion: "0.1", type, sessionId: "s1", teamId: "A", timestamp: "2026-10-27T00:00:00.000Z", payload, ...extra,
});

function connect() {
  const sockets: FakeSocket[] = [];
  const received: Message[] = [];
  const statuses: ConnectionStatus[] = [];
  const connection = new GameServerConnection({
    url: "ws://test/ws",
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket as unknown as WebSocket;
    },
    onMessage: (message) => received.push(message),
    onStatusChange: (status) => statuses.push(status),
  });
  connection.connect();
  sockets[0].emit("open");
  return { connection, sockets, received, statuses };
}

const sync = (stateVersion: number) => envelope("STATE_SYNC", {
  role: "PARTICIPANT_WEB", sessionStatus: "ACTIVE", phase: "INTERFERENCE", teamId: "A",
  wavelength: null, sensitivity: null, interferenceCleared: false, finalPuzzleUnlocked: false,
  coordinatesRevealed: false, ready: false, stopWaveEffectStarted: false, stopWaveEffectStartedAt: null,
  stopWaveEffectEndsAt: null, gameClearedAt: null, result: null, afterStoryAvailableUntil: "2027-01-01T00:00:00+09:00",
  interferenceEndsAt: null, observation: null, coordinatesSubmission: null,
}, { stateVersion });

test("新しい STATE_SYNC の後に届いた古い version の RESULT でも、送った要求は完了し、画面の状態は巻き戻さない", async () => {
  const { connection, sockets, received } = connect();
  const requestId = "0192f000-0000-7000-8000-000000000001";
  const pending = connection.request(envelope("INTERFERENCE_SETTINGS_SUBMITTED", { wavelength: 450, sensitivity: "High" }, { requestId }) as never);

  // 再接続後: 新しい version の STATE_SYNC → 再送に対する保存済みの RESULT（古い version）の順で届く
  sockets[0].receive(sync(9));
  sockets[0].receive(envelope("INTERFERENCE_SETTINGS_SUBMITTED_RESULT",
    { ok: true, wavelength: 450, sensitivity: "High", interferenceCleared: false }, { requestId, stateVersion: 5 }));

  const result = await pending;
  assert.equal(result.type, "INTERFERENCE_SETTINGS_SUBMITTED_RESULT");
  // 画面へ反映するのは新しい STATE_SYNC だけ
  assert.deepEqual(received.map((message) => message.type), ["STATE_SYNC"]);
  connection.close();
});

test("close 4000（別の画面に置き換えられた）では自動で再接続せず、resume() で取り戻す", () => {
  const { connection, sockets, statuses } = connect();
  sockets[0].emit("close", { code: 4000 });
  assert.equal(statuses.at(-1), "replaced");
  assert.equal(sockets.length, 1, "再接続の socket を作らない");
  connection.resume();
  assert.equal(sockets.length, 2);
  sockets[1].emit("open");
  assert.equal(statuses.at(-1), "open");
  connection.close();
});

test("close 4001（QR の再登録で失効）では再接続せず、resume() でも取り戻さない", () => {
  const { connection, sockets, statuses } = connect();
  sockets[0].emit("close", { code: 4001 });
  assert.equal(statuses.at(-1), "revoked");
  connection.resume();
  assert.equal(sockets.length, 1);
  connection.close();
});
