/**
 * 接続先の Game Server（WebSocket の URL）。
 *
 * `.env.local` などに書く:
 *   NEXT_PUBLIC_GAME_SERVER_WS_URL=ws://localhost:8787/ws   … next dev から別ポートの Server へ
 *   NEXT_PUBLIC_GAME_SERVER_WS_URL=/ws                      … Web と Server が同じ Worker（本番）
 * 未設定の場合、本番は同じ Worker の /ws に接続し、開発時はモックで動く。
 * 明示的に空文字を指定すると、本番でもモックにできる。
 * `?role=PARTICIPANT_WEB` は接続時に付けるので、ここには書かない。
 */
export const GAME_SERVER_WS_URL =
  (process.env.NEXT_PUBLIC_GAME_SERVER_WS_URL ?? (process.env.NODE_ENV === "production" ? "/ws" : null)) || null;

/** 本物の Game Server につなぐ設定か。false ならモック */
export const isServerMode = GAME_SERVER_WS_URL !== null;

/**
 * 参加者 Web が Game Server へつなぐ WebSocket の URL を作る。
 *
 * Game Server は `/ws?role=PARTICIPANT_WEB` を求める（apps/game-server/docs/authentication-boundary.md）。
 * role は送る Cookie を選ぶためのもので、session・team は Cookie を検証した結果から Server が決める。
 * そのため sessionId・teamId は付けない（付けると Cookie の内容と照合され、違えば 403 になる）。
 *
 * `/ws` のような相対指定は、開いているページと同じホストへつなぐ（http → ws、https → wss）。
 */
export function participantSocketUrl(base: string, pageUrl: string | undefined = globalThis.location?.href): string {
  const url = new URL(base, pageUrl);
  if (url.protocol === "http:") url.protocol = "ws:";
  if (url.protocol === "https:") url.protocol = "wss:";
  url.searchParams.set("role", "PARTICIPANT_WEB");
  return url.toString();
}
