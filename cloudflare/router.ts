import { HARDWARE_WEBSOCKET_PATH, WEBSOCKET_PATH } from "../apps/game-server/src/config/connection";
import { PARTICIPANT_JOIN_PATH } from "../apps/game-server/src/http/participant-join";
import { PARTICIPANT_SESSION_PATH } from "../apps/game-server/src/http/participant-session";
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
      // The QR join exchange issues the Participant Cookie from D1 and the session check reads it,
      // so both belong to the Game Server.
      const { pathname } = new URL(request.url);
      if (pathname === WEBSOCKET_PATH || pathname === HARDWARE_WEBSOCKET_PATH
        || pathname === PARTICIPANT_JOIN_PATH || pathname === PARTICIPANT_SESSION_PATH
        || isArIntegrationOpsPath(pathname)) {
        return game.fetch(request, env, ctx);
      }
      return web.fetch(request, env, ctx);
    },
  };
}
