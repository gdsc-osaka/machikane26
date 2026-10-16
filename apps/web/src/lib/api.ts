// 画面が使う GameApi の実体。
//
// NEXT_PUBLIC_GAME_SERVER_URL があれば本物のサーバーへ繋ぎ、無ければモックで
// 動く。通信テストのときだけ環境変数を設定すればよく、普段の画面づくりは
// サーバーを立てずに進められる。
//
// 謎の正解と接続一覧は STATE_SYNC に含まれないので、本物に繋ぐときもモックの
// 設定を使い回している。取り方が決まったら差し替える。

import { GameApi } from "./GameApi";
import { mockGameApi, puzzleConfig } from "./mockApi";
import { createWsGameApi } from "./wsGameApi";

const url = process.env.NEXT_PUBLIC_GAME_SERVER_URL;

const ws = url
  ? createWsGameApi({
      url,
      // 本来はサーバーが決める。繋いだあと STATE_SYNC から拾えるようになったら直す
      sessionId: process.env.NEXT_PUBLIC_SESSION_ID ?? "test-session",
      puzzle: puzzleConfig,
      connections: [],
    })
  : null;

export const api: GameApi = ws ?? mockGameApi;

/** いまモックで動いているか。画面に出して取り違えを防ぐ */
export const isMock = !ws;

/**
 * 通信がいま生きているか。
 *
 * 画面に出ている状態が信用できるかの判断に使う。切れている間の表示は最後に
 * 届いた状態なので、それを信じて押させてはいけない。モックのときは常に
 * 繋がっている扱い。
 */
export function isConnected(): boolean {
  return ws ? ws.status() === "open" : true;
}
