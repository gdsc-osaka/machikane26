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

/**
 * 手元のサーバーへ繋ぐときだけ、テスト用の Cookie を自動で入れる。
 *
 * サーバーは Cookie でスタッフだと確認するが、ログインがまだ実装されていない。
 * テスト用の入口が `fixture-staff` という固定文字列だけを受け付けるので、
 * 開発中はそれを入れておく。入れないと毎回コンソールから手で書く羽目になる。
 *
 * next dev のときだけ、かつ接続先が手元のときだけ動く。本番のビルドには
 * 入らない。ログインが実装されたら消す。
 */
function setFixtureCookieForLocalDev(serverUrl: string) {
  if (process.env.NODE_ENV !== "development") return;
  if (typeof document === "undefined") return;
  if (!/^wss?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(serverUrl)) return;
  if (document.cookie.includes("machikane26_staff_session=")) return;
  document.cookie = "machikane26_staff_session=fixture-staff; path=/";
}

if (url) setFixtureCookieForLocalDev(url);

const ws = url
  ? createWsGameApi({
      url,
      // 本来はサーバーが決める。繋いだあと STATE_SYNC から拾えるようになったら直す
      sessionId: process.env.NEXT_PUBLIC_SESSION_ID ?? "test-session",
      /*
        本物に繋ぐときは正解を渡さない。クライアント定数は公開JSに焼き込まれ、
        参加者が開発者ツールで読めてしまう（database-design 4.4）。正解はServerが
        STATE_SYNC で渡す。それが protocol に入るまで teams は空で、画面の
        「正解」欄は「—」のまま。points のチーム対応は正解ではなく画面の構造。
      */
      puzzle: { points: puzzleConfig.points, teams: [] },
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
