import { HARDWARE_WEBSOCKET_PATH, WEBSOCKET_PATH } from "../apps/game-server/src/config/connection";
import { DEVICE_CONTROL_PATH } from "../apps/game-server/src/durable-objects/device-manager-stub";
import { isAdminPath } from "../apps/game-server/src/http/admin";
import { PARTICIPANT_JOIN_PATH } from "../apps/game-server/src/http/participant-join";
import { PARTICIPANT_SESSION_PATH } from "../apps/game-server/src/http/participant-session";
import { STAFF_LOGIN_PATH, STAFF_LOGOUT_PATH, STAFF_SESSION_PATH } from "../apps/game-server/src/http/staff-login";
import type { RuntimeEnv } from "../apps/game-server/src/env";
import { isArIntegrationOpsPath } from "../apps/game-server/src/ops/ar-integration";

type FetchHandler<Env extends RuntimeEnv> = {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response>;
};

export function createUnifiedWorker<Env extends RuntimeEnv>(
  web: FetchHandler<Env>,
  game: FetchHandler<RuntimeEnv>,
): FetchHandler<Env> {
  return {
    fetch(request, env, ctx) {
      // Do not fall through to Next.js after an authentication/upgrade error.
      // The QR join and Staff login issue Cookies from D1 and the session check reads one, so they belong
      // to the Game Server, as do the Staff admin API and the AR management socket. Other /api/auth paths
      // stay with Next.js.
      const { pathname } = new URL(request.url);
      if (pathname === WEBSOCKET_PATH || pathname === HARDWARE_WEBSOCKET_PATH
        || pathname === DEVICE_CONTROL_PATH || pathname === PARTICIPANT_JOIN_PATH
        || pathname === PARTICIPANT_SESSION_PATH || pathname === STAFF_LOGIN_PATH || pathname === STAFF_LOGOUT_PATH
        || pathname === STAFF_SESSION_PATH
        || isAdminPath(pathname) || isArIntegrationOpsPath(pathname)) {
        return game.fetch(request, env, ctx);
      }
      return web.fetch(request, env, ctx);
    },
  };
}
