import { d1WebSessionVerifier } from "./auth/d1-web-session";
import { authenticateWebConnection } from "./auth/web-session";
import { isWebRole, type WebSessionVerifier } from "./auth/identity";
import {
	connectionConfig, HARDWARE_HUB_INSTANCE_NAME, HARDWARE_WEBSOCKET_PATH, WEBSOCKET_PATH,
} from "./config/connection";
import { isId } from "./domain/ids";
import type { RuntimeEnv } from "./env";
import { DEVICE_CONTROL_PATH, deviceManager } from "./durable-objects/device-manager-stub";
import { handleAdminRequest, isAdminPath } from "./http/admin";
import { handleParticipantJoin, PARTICIPANT_JOIN_PATH } from "./http/participant-join";
import { handleReserveRequest, isReservePath } from "./http/reserve";
import { handleParticipantSession, PARTICIPANT_SESSION_PATH } from "./http/participant-session";
import { handleParticipantAfterStory, PARTICIPANT_AFTER_STORY_PATH } from "./http/participant-after-story";
import { handleStaffLogin, handleStaffLogout, handleStaffSession, STAFF_LOGIN_PATH, STAFF_LOGOUT_PATH, STAFF_SESSION_PATH } from "./http/staff-login";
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
			if (url.pathname === PARTICIPANT_AFTER_STORY_PATH) return handleParticipantAfterStory(request, env);
			if (url.pathname === STAFF_LOGIN_PATH) return handleStaffLogin(request, env, config);
			if (url.pathname === STAFF_LOGOUT_PATH) return handleStaffLogout(request, env, config);
			if (url.pathname === STAFF_SESSION_PATH) return handleStaffSession(request, env);
			if (isAdminPath(url.pathname)) return handleAdminRequest(request, env, config, verifyWebSession ?? d1WebSessionVerifier(env));
			if (isReservePath(url.pathname)) {
				return handleReserveRequest(request, env, config, verifyWebSession ?? d1WebSessionVerifier(env));
			}
			if (isArIntegrationOpsPath(url.pathname)) return handleArIntegrationOpsRequest(request, env);
			if (url.pathname === HARDWARE_WEBSOCKET_PATH) {
				if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
				if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
					return new Response("Expected WebSocket upgrade", { status: 426 });
				}
				return env.HARDWARE_HUB.getByName(HARDWARE_HUB_INSTANCE_NAME).fetch(request);
			}

			// The AR management connection does not belong to a session (protocol-design 4.1).
			if (url.pathname === DEVICE_CONTROL_PATH && request.method === "GET") {
				if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
					return new Response("Expected WebSocket upgrade", { status: 426 });
				}
				if (url.search !== "" || request.headers.has("Origin") || request.headers.has("Cookie")) {
					return Response.json({ error: "The device-control connection takes no query, Origin or Cookie." }, { status: 400 });
				}
				return deviceManager(env).fetch(request);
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
