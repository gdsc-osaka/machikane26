import { authenticateWebConnection } from "./auth/web-session";
import { isWebRole, unavailableWebSessionVerifier, type WebSessionVerifier } from "./auth/identity";
import { connectionConfig, WEBSOCKET_PATH } from "./config/connection";
import { isId } from "./domain/ids";
import type { RuntimeEnv } from "./env";
import { requestForDurableObject } from "./websocket/connection";

/** Tests replace the verifier through code; no public header/env flag injects an identity. */
export function createWorker(verifyWebSession: WebSessionVerifier = unavailableWebSessionVerifier) {
	return {
		async fetch(request: Request, env: RuntimeEnv): Promise<Response> {
			const url = new URL(request.url);
			if (url.pathname === WEBSOCKET_PATH && request.method === "GET") {
				if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
					return new Response("Expected WebSocket upgrade", { status: 426 });
				}
				const role = url.searchParams.get("role");
				if (isWebRole(role)) {
					const result = await authenticateWebConnection(request, connectionConfig(env.APP_ENV), verifyWebSession);
					if (!result.ok) return Response.json({ error: result.reason }, { status: result.status });
					return env.GAME_STATE.getByName(result.connection.sessionId).fetch(requestForDurableObject(request, result.connection));
				}
				// A browser must use the Web admission path; it cannot silently fall back to device authentication.
				if (role !== null || request.headers.has("Origin") || request.headers.has("Cookie")) {
					return Response.json({ error: "A Web role is required for browser connections." }, { status: 400 });
				}
				const sessionId = url.searchParams.get("sessionId");
				if (!isId(sessionId)) return Response.json({ error: "A valid sessionId query parameter is required." }, { status: 400 });
				return env.GAME_STATE.getByName(sessionId).fetch(requestForDurableObject(request));
			}

			const testPath = /^\/_test\/sessions\/([^/]+)\/interference\/start$/.exec(url.pathname);
			if (testPath !== null && request.method === "POST") {
				if (env.TEST_SIGNAL_ENABLED !== "true") return new Response("Not found", { status: 404 });
				if (!env.TEST_SIGNAL_TOKEN || request.headers.get("X-Test-Signal-Token") !== env.TEST_SIGNAL_TOKEN) {
					return Response.json({ error: "Invalid test signal token." }, { status: 401 });
				}
				const sessionId = testPath[1];
				if (!isId(sessionId)) return Response.json({ error: "Invalid sessionId." }, { status: 400 });
				const internalUrl = new URL(`/internal/test/interference/start?sessionId=${encodeURIComponent(sessionId)}`, url);
				const response = await env.GAME_STATE.getByName(sessionId).fetch(new Request(internalUrl, { method: "POST" }));
				const result = await response.json() as { ok: boolean; state?: { stateVersion: number } };
				if (!result.ok) return Response.json(result, { status: response.status });
				return Response.json({ type: "INTERFERENCE_STARTED", sessionId, stateVersion: result.state!.stateVersion });
			}
			return new Response("Not found", { status: 404 });
		},
	} satisfies ExportedHandler<RuntimeEnv>;
}
