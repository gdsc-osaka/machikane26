import { WEBSOCKET_PATH } from "../apps/game-server/src/config/connection";
import type { RuntimeEnv } from "../apps/game-server/src/env";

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
      if (new URL(request.url).pathname === WEBSOCKET_PATH) {
        return game.fetch(request, env, ctx);
      }
      return web.fetch(request, env, ctx);
    },
  };
}
