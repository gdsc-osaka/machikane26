import { HARDWARE_WEBSOCKET_PATH, WEBSOCKET_PATH } from "../apps/game-server/src/config/connection";
import { DEVICE_CONTROL_PATH } from "../apps/game-server/src/durable-objects/device-manager-stub";
import { isAdminPath } from "../apps/game-server/src/http/admin";
import { PARTICIPANT_JOIN_PATH } from "../apps/game-server/src/http/participant-join";
import { isReservePath } from "../apps/game-server/src/http/reserve";
import { PARTICIPANT_SESSION_PATH } from "../apps/game-server/src/http/participant-session";
import { STAFF_LOGIN_PATH, STAFF_LOGOUT_PATH, STAFF_SESSION_PATH } from "../apps/game-server/src/http/staff-login";
import type { RuntimeEnv } from "../apps/game-server/src/env";
import { AFTER_STORY_AVAILABLE_UNTIL } from "../apps/game-server/src/storage/sessions";
import { isArIntegrationOpsPath } from "../apps/game-server/src/ops/ar-integration";

type FetchHandler<Env extends RuntimeEnv> = {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response>;
};

function isAfterStoryPath(pathname: string): boolean {
  try {
    const path = decodeURIComponent(pathname).replace(/\\/g, "/").replace(/\/{2,}/g, "/");
    return path === "/after-story" || path.startsWith("/after-story/");
  } catch { return false; }
}

const AFTER_STORY_UNTIL = Date.parse(AFTER_STORY_AVAILABLE_UNTIL);

/**
 * The after-story is public to anyone with its URL (no Participant Cookie), so private-mode players can
 * still read it later. Only the viewing period is enforced here, and search engines are told not to index it.
 */
function withAfterStoryHeaders(headers: Headers): Headers {
  headers.set("Cache-Control", "no-store");
  headers.set("CDN-Cache-Control", "no-store");
  headers.set("Cloudflare-CDN-Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  return headers;
}

function afterStoryExpired(): Response {
  return new Response("後日談の閲覧期限が終了しました。この後日談を閲覧できる期間は終了しました。", {
    status: 410,
    headers: withAfterStoryHeaders(new Headers({ "Content-Type": "text/plain; charset=utf-8" })),
  });
}

export function createUnifiedWorker<Env extends RuntimeEnv>(
  web: FetchHandler<Env>,
  game: FetchHandler<RuntimeEnv>,
  now: () => number = Date.now,
): FetchHandler<Env> {
  return {
    async fetch(request, env, ctx) {
      // Do not fall through to Next.js after an authentication/upgrade error.
      // The QR join and Staff login issue Cookies from D1 and the session check reads one, so they belong
      // to the Game Server, as do the Staff admin API and the AR management socket. Other /api/auth paths
      // stay with Next.js.
      const { pathname } = new URL(request.url);
      // Check the deadline for both HTML and RSC/prefetch requests before Next.js or its page cache is reached.
      if (isAfterStoryPath(pathname)) {
        if (now() >= AFTER_STORY_UNTIL) return afterStoryExpired();
        const response = await web.fetch(request, env, ctx);
        return new Response(response.body, {
          status: response.status, statusText: response.statusText, headers: withAfterStoryHeaders(new Headers(response.headers)),
        });
      }
      if (pathname === WEBSOCKET_PATH || pathname === HARDWARE_WEBSOCKET_PATH
        || pathname === DEVICE_CONTROL_PATH || pathname === PARTICIPANT_JOIN_PATH
        || pathname === PARTICIPANT_SESSION_PATH
        || pathname === STAFF_LOGIN_PATH || pathname === STAFF_LOGOUT_PATH
        || pathname === STAFF_SESSION_PATH
        || isAdminPath(pathname) || isArIntegrationOpsPath(pathname) || isReservePath(pathname)) {
        return game.fetch(request, env, ctx);
      }
      return web.fetch(request, env, ctx);
    },
  };
}
