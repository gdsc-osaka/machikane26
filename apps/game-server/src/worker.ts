import { d1WebSessionVerifier } from "./auth/d1-web-session";
import { authenticateWebConnection } from "./auth/web-session";
import { isWebRole, type WebSessionVerifier } from "./auth/identity";
import {
	connectionConfig, HARDWARE_HUB_INSTANCE_NAME, HARDWARE_WEBSOCKET_PATH, WEBSOCKET_PATH,
} from "./config/connection";
import { isId } from "./domain/ids";
import type { RuntimeEnv } from "./env";
import { handleParticipantJoin, PARTICIPANT_JOIN_PATH } from "./http/participant-join";
import { handleParticipantSession, PARTICIPANT_SESSION_PATH } from "./http/participant-session";
import { handleArIntegrationOpsRequest, isArIntegrationOpsPath } from "./ops/ar-integration";
import { requestForDurableObject } from "./websocket/connection";

/**
 * Tests replace the verifier through code; no public header/env flag injects an identity.
 * Without one, Web Cookies are verified against D1 (`d1WebSessionVerifier`).
 */
export function createWorker(verifyWebSession?: WebSessionVerifier) {
	return {
		async fetch(request: Request, env: RuntimeEnv): Promise<Response> {
			const url = new URL(request.url);
			const config = connectionConfig(env.APP_ENV, env.DEV_ALLOWED_ORIGINS);
			if (url.pathname === PARTICIPANT_JOIN_PATH) {
				return handleParticipantJoin(request, env, config);
			}
			if (url.pathname === PARTICIPANT_SESSION_PATH) return handleParticipantSession(request, env);
			if (isArIntegrationOpsPath(url.pathname)) return handleArIntegrationOpsRequest(request, env);
			if (url.pathname === HARDWARE_WEBSOCKET_PATH) {
				if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
				if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
					return new Response("Expected WebSocket upgrade", { status: 426 });
				}
				return env.HARDWARE_HUB.getByName(HARDWARE_HUB_INSTANCE_NAME).fetch(request);
			}

			if (url.pathname === WEBSOCKET_PATH && request.method === "GET") {
				if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
					return new Response("Expected WebSocket upgrade", { status: 426 });
				}
				const role = url.searchParams.get("role");
				if (isWebRole(role)) {
					const result = await authenticateWebConnection(request, config, verifyWebSession ?? d1WebSessionVerifier(env));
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

			return new Response("Not found", { status: 404 });
		},
	} satisfies ExportedHandler<RuntimeEnv>;
}
