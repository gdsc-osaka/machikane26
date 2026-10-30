import { HARDWARE_WEBSOCKET_PATH, WEBSOCKET_PATH } from "../apps/game-server/src/config/connection";
import { DEVICE_CONTROL_PATH } from "../apps/game-server/src/durable-objects/device-manager-stub";
import { isAdminPath } from "../apps/game-server/src/http/admin";
import { PARTICIPANT_JOIN_PATH } from "../apps/game-server/src/http/participant-join";
import { isReservePath } from "../apps/game-server/src/http/reserve";
import { PARTICIPANT_SESSION_PATH } from "../apps/game-server/src/http/participant-session";
import { PARTICIPANT_AFTER_STORY_PATH } from "../apps/game-server/src/http/participant-after-story";
import { STAFF_LOGIN_PATH, STAFF_LOGOUT_PATH, STAFF_SESSION_PATH } from "../apps/game-server/src/http/staff-login";
import type { RuntimeEnv } from "../apps/game-server/src/env";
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

function privateRedirect(path: string, request: Request): Response {
  return new Response(null, { status: 303, headers: { Location: new URL(path, request.url).href, "Cache-Control": "private, no-store" } });
}

export function createUnifiedWorker<Env extends RuntimeEnv>(
  web: FetchHandler<Env>,
  game: FetchHandler<RuntimeEnv>,
): FetchHandler<Env> {
  return {
    async fetch(request, env, ctx) {
      // Do not fall through to Next.js after an authentication/upgrade error.
      // The QR join and Staff login issue Cookies from D1 and the session check reads one, so they belong
      // to the Game Server, as do the Staff admin API and the AR management socket. Other /api/auth paths
      // stay with Next.js.
      const { pathname } = new URL(request.url);
      // Protect both HTML and RSC/prefetch requests before Next.js or its page cache is reached.
      if (isAfterStoryPath(pathname)) {
        const credentials = new Headers();
        const cookie = request.headers.get("Cookie");
        if (cookie !== null) credentials.set("Cookie", cookie);
        const verification = await game.fetch(new Request(new URL(PARTICIPANT_AFTER_STORY_PATH, request.url), {
          headers: credentials,
        }), env, ctx);
        if (!verification.ok) {
          if (verification.status === 401) return privateRedirect("/setup", request);
          if (verification.status === 403) {
            const body = await verification.json() as { teamId?: unknown };
            const team = typeof body.teamId === "string" && /^[A-D]$/.test(body.teamId) ? body.teamId : null;
            return privateRedirect(team ? `/team${team}/standby` : "/setup", request);
          }
          return new Response("後日談の閲覧状況を確認できません。時間をおいて開き直してください。", {
            status: 503, headers: { "Cache-Control": "private, no-store", "Content-Type": "text/plain; charset=utf-8" },
          });
        }
        const response = await web.fetch(request, env, ctx);
        const headers = new Headers(response.headers);
        headers.set("Cache-Control", "private, no-store");
        headers.set("CDN-Cache-Control", "no-store");
        headers.set("Cloudflare-CDN-Cache-Control", "no-store");
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      }
      if (pathname === WEBSOCKET_PATH || pathname === HARDWARE_WEBSOCKET_PATH
        || pathname === DEVICE_CONTROL_PATH || pathname === PARTICIPANT_JOIN_PATH
        || pathname === PARTICIPANT_SESSION_PATH || pathname === PARTICIPANT_AFTER_STORY_PATH
        || pathname === STAFF_LOGIN_PATH || pathname === STAFF_LOGOUT_PATH
        || pathname === STAFF_SESSION_PATH
        || isAdminPath(pathname) || isArIntegrationOpsPath(pathname) || isReservePath(pathname)) {
        return game.fetch(request, env, ctx);
      }
      return web.fetch(request, env, ctx);
    },
  };
}
