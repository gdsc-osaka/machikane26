import { isRecord, type WebSessionVerifier } from "../auth/identity";
import { sha256Hex } from "../auth/tokens";
import { cookieValue, HARDWARE_HUB_INSTANCE_NAME, WEB_COOKIE_NAMES, type ConnectionConfig } from "../config/connection";
import type { HardwareHub } from "../durable-objects/hardware-hub";
import { isHardwareDeviceConfiguration } from "../storage/hardware-devices";
import type { StartSwitchResult } from "../durable-objects/device-manager";
import { deviceManager } from "../durable-objects/device-manager-stub";
import { isId, isTeamId } from "../domain/ids";
import type { RuntimeEnv } from "../env";
import { validateRequestId } from "../protocol/generated/validator.cjs";
import { listActiveArDevices } from "../storage/devices";
import { recordAudit } from "../storage/audit-log";
import { hasParticipantJoined, issueJoinCode, RESCUE_JOIN_CODE_LIFETIME_MS } from "../storage/participant-access";
import { prepareGameSession } from "../application/session-preparation";
import type { PrepareNextSessionResult } from "../application/next-session";
import { hasAllowedOrigin, json, readJsonObject } from "./common";

// Staff HTTP API for preparing sessions and switching the AR devices
// (docs/qr-session-ar-spec.md 5.1, docs/session-preparation-web-be-guide.md 4-8).
//
//   POST /api/admin/sessions                       { requestId }
//   POST /api/admin/sessions/next                  { requestId } (shared pending session)
//   GET  /api/admin/session-management
//   GET  /api/admin/devices
//   GET  /api/admin/hardware
//   POST /api/admin/hardware                        { configuration, expectedConfiguration }
//   POST /api/admin/devices                        { clientId, teamSlot }   → credential (shown once)
//   POST /api/admin/devices/{clientId}/revoke
//   POST /api/admin/device-switches                { requestId, targetSessionId, replaceIncomplete?, expectedCurrentSwitchId? }
//   GET  /api/admin/device-switches/current
//   GET  /api/admin/device-switches/{switchId}
//   POST /api/admin/device-switches/{switchId}/retry
//   POST /api/admin/sessions/{sessionId}/teams/{teamId}/participant-rescue   → joinUrl (shown once)
//
// Every route needs a Staff Cookie; a POST also needs an allowed Origin. Join codes and URLs are
// never returned, except by participant-rescue: its join URL is shown as a QR on the Staff screen.

export const ADMIN_PREFIX = "/api/admin/";
const MAX_BODY_BYTES = 4096;

export function isAdminPath(pathname: string): boolean {
	return pathname.startsWith(ADMIN_PREFIX);
}

/** Key order must not change the switch request hash. */
function canonicalJson(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	if (isRecord(value)) {
		return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
	}
	return JSON.stringify(value);
}

async function authenticateStaff(request: Request, verify: WebSessionVerifier): Promise<Response | null> {
	const token = cookieValue(request.headers.get("Cookie"), WEB_COOKIE_NAMES.STAFF_WEB);
	if (token === null) return json({ error: "UNAUTHENTICATED" }, 401);
	try {
		const result = await verify({ role: "STAFF_WEB", token });
		if (result.ok && result.identity.role === "STAFF_WEB") return null;
		if (!result.ok && result.reason === "UNAVAILABLE") return json({ error: "UNAVAILABLE" }, 503);
		return json({ error: result.ok ? "FORBIDDEN" : result.reason }, result.ok ? 403 : 401);
	} catch {
		return json({ error: "UNAVAILABLE" }, 503);
	}
}

export async function handleAdminRequest(
	request: Request,
	env: RuntimeEnv,
	config: ConnectionConfig,
	verify: WebSessionVerifier,
): Promise<Response> {
	const { pathname } = new URL(request.url);
	const route = pathname.slice(ADMIN_PREFIX.length).split("/");
	const method = request.method;
	if (method !== "GET" && method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405, { Allow: "GET, POST" });
	if (method === "POST" && !hasAllowedOrigin(request, config)) return json({ error: "FORBIDDEN" }, 403);
	const denied = await authenticateStaff(request, verify);
	if (denied !== null) return denied;

	try {
		if (route.join("/") === "hardware") {
			const hub = env.HARDWARE_HUB.getByName(HARDWARE_HUB_INSTANCE_NAME) as unknown as Pick<HardwareHub, "getConnectionStatus" | "configureDevices">;
			if (method === "POST") {
				const body = await readJsonObject(request, MAX_BODY_BYTES);
				if (body === null || Object.keys(body).length !== 2
					|| !isHardwareDeviceConfiguration(body.configuration) || !isHardwareDeviceConfiguration(body.expectedConfiguration)) return json({ error: "INVALID_REQUEST" }, 400);
				if (!await hub.configureDevices(body.configuration, body.expectedConfiguration)) return json({ error: "CONFLICT" }, 409);
			}
			return json(await hub.getConnectionStatus());
		}
		if (route.join("/") === "session-management" && method === "GET") return json(await deviceManager(env).getSessionManagement());
		if (route.join("/") === "sessions/next" && method === "POST") {
			const body = await readJsonObject(request, MAX_BODY_BYTES);
			if (body === null || typeof body.requestId !== "string" || !validateRequestId(body.requestId) || Object.keys(body).length !== 1) return json({ error: "INVALID_REQUEST" }, 400);
			const result = await deviceManager(env).prepareNextSession(body.requestId) as PrepareNextSessionResult;
			if (!result.ok) return json({ error: result.code }, 409);
			return json({ preparation: result.preparation });
		}
		if (route[0] === "sessions" && route.length === 1 && method === "POST") return await prepareSession(request, env);
		if (route[0] === "sessions" && route.length === 5 && route[2] === "teams" && route[4] === "participant-rescue" && method === "POST") {
			return await issueParticipantRescue(route[1], route[3], env, config);
		}
		if (route[0] === "devices" && route.length === 1) return method === "GET" ? await listDevices(env) : await registerDevice(request, env);
		if (route[0] === "devices" && route.length === 3 && route[2] === "revoke" && method === "POST") return await revokeDevice(route[1], env);
		if (route[0] === "device-switches" && route.length === 1 && method === "POST") return await startSwitch(request, env);
		if (route[0] === "device-switches" && route.length === 3 && route[2] === "retry" && method === "POST") {
			if (!isId(route[1])) return json({ error: "INVALID_REQUEST" }, 400);
			const result = await deviceManager(env).retrySwitch(route[1]) as StartSwitchResult;
			return result.ok ? json(result, 202) : json({ error: result.code }, 409);
		}
		if (route[0] === "device-switches" && route.length === 2 && method === "GET") return await getSwitch(route[1], env);
	} catch {
		console.error("Admin request failed");
		return json({ error: "UNAVAILABLE" }, 503);
	}
	return json({ error: "NOT_FOUND" }, 404);
}

/**
 * D1 (session, teams) → GameState DO (WAITING, teams A-D) → PREPARED. D1 and the DO are not
 * one transaction; a resend with the same requestId resumes the same session (web-be-guide 4).
 */
async function prepareSession(request: Request, env: RuntimeEnv): Promise<Response> {
	const body = await readJsonObject(request, MAX_BODY_BYTES);
	if (body === null || typeof body.requestId !== "string" || !validateRequestId(body.requestId)
		|| Object.keys(body).length !== 1) {
		return json({ error: "INVALID_REQUEST" }, 400);
	}
	const result = await prepareGameSession(env, body.requestId);
	if (!result.ok) return json({ error: result.code }, 409);
	const { ok: _, ...response } = result;
	return json(response);
}

async function listDevices(env: RuntimeEnv): Promise<Response> {
	const devices = await listActiveArDevices(env.game_server_db);
	return json({ devices });
}

async function registerDevice(request: Request, env: RuntimeEnv): Promise<Response> {
	const body = await readJsonObject(request, MAX_BODY_BYTES);
	if (body === null || !isId(body.clientId) || !isTeamId(body.teamSlot) || Object.keys(body).length !== 2) {
		return json({ error: "INVALID_REQUEST" }, 400);
	}
	const { credential, revokedClientIds } = await deviceManager(env).registerLegacyArDevice(body.clientId, body.teamSlot);
	// The credential is shown once; the device sends it as CLIENT_HELLO deviceToken.
	return json({ clientId: body.clientId, teamSlot: body.teamSlot, credential, revokedClientIds });
}

async function revokeDevice(clientId: string, env: RuntimeEnv): Promise<Response> {
	if (!isId(clientId)) return json({ error: "INVALID_REQUEST" }, 400);
	if (!await deviceManager(env).revokeLegacyArDevice(clientId)) return json({ error: "NOT_FOUND" }, 404);
	return json({ clientId, revoked: true });
}

async function startSwitch(request: Request, env: RuntimeEnv): Promise<Response> {
	const body = await readJsonObject(request, MAX_BODY_BYTES);
	const allowed = ["requestId", "targetSessionId", "replaceIncomplete", "allowActivePreviousSession", "expectedCurrentSwitchId"];
	if (body === null || typeof body.requestId !== "string" || !validateRequestId(body.requestId) || !isId(body.targetSessionId)
		|| Object.keys(body).some((key) => !allowed.includes(key))
		|| (body.replaceIncomplete !== undefined && typeof body.replaceIncomplete !== "boolean")
		|| (body.allowActivePreviousSession !== undefined && typeof body.allowActivePreviousSession !== "boolean")
		|| (body.expectedCurrentSwitchId !== undefined && body.expectedCurrentSwitchId !== null && !isId(body.expectedCurrentSwitchId))) {
		return json({ error: "INVALID_REQUEST" }, 400);
	}
	const options = {
		replaceIncomplete: body.replaceIncomplete === true,
		...(body.expectedCurrentSwitchId === undefined ? {} : { expectedCurrentSwitchId: body.expectedCurrentSwitchId as string | null }),
	};
	// Keep the original hash format so persisted requests can be retried across deployments.
	// This deprecated field identifies the old request only; every switch still finishes prior sessions.
	const fingerprint = {
		targetSessionId: body.targetSessionId, ...options,
		allowActivePreviousSession: body.allowActivePreviousSession === true,
	};
	// The RPC stub's wrapped return type loses the union narrowing; the value is a plain StartSwitchResult.
	const result = await deviceManager(env).startSwitch({
		requestId: body.requestId, targetSessionId: body.targetSessionId,
		requestHash: await sha256Hex(canonicalJson(fingerprint)), ...options,
	}) as StartSwitchResult;
	// HTTP success means the switch was accepted, not that the devices finished switching.
	if (!result.ok) return json({ error: result.code, ...(result.details ?? {}) }, result.code === "SESSION_NOT_PREPARED" ? 404 : 409);
	return json({ requestId: body.requestId, replayed: result.replayed, deviceSwitch: result.deviceSwitch }, 202);
}

async function getSwitch(switchId: string, env: RuntimeEnv): Promise<Response> {
	if (switchId !== "current" && !isId(switchId)) return json({ error: "INVALID_REQUEST" }, 400);
	const deviceSwitch = await deviceManager(env).getSwitch(switchId);
	return deviceSwitch === null ? json({ error: "NOT_FOUND" }, 404) : json({ deviceSwitch });
}

/**
 * Staff rescue for a participant who lost the Participant Cookie (e.g. closed a private browsing
 * window). Issues a short-lived join code and returns its URL so the Staff screen shows it as a QR;
 * the AR is not involved, so its game view is not covered during play. Redeeming it revokes the
 * team's previous Access as usual (the old device, if still open, is closed with 4001).
 *
 * Only for a team that registered once in this session, and not after the session finished.
 * Every press issues a new code (the raw code is not stored, so a resend cannot return the old one).
 */
async function issueParticipantRescue(sessionId: string, teamId: string, env: RuntimeEnv, config: ConnectionConfig): Promise<Response> {
	if (!isId(sessionId) || !isTeamId(teamId)) return json({ error: "INVALID_REQUEST" }, 400);
	const state = await env.GAME_STATE.getByName(sessionId).getState();
	if (state === null) return json({ error: "SESSION_NOT_FOUND" }, 404);
	if (state.status === "FINISHED") return json({ error: "SESSION_FINISHED" }, 409);
	if (!await hasParticipantJoined(env.game_server_db, sessionId, teamId)) return json({ error: "TEAM_NOT_JOINED" }, 409);
	const issuedAt = Date.now();
	const issued = await issueJoinCode(env.game_server_db, sessionId, teamId, issuedAt, RESCUE_JOIN_CODE_LIFETIME_MS);
	if (!issued.ok) return json({ error: "TEAM_NOT_FOUND" }, 404);
	await recordAudit(env.game_server_db, sessionId, [{
		kind: "EVENT", type: "PARTICIPANT_RESCUE_QR_ISSUED", teamId, payload: { expiresAt: issued.expiresAt },
	}], new Date(issuedAt).toISOString());
	const joinUrl = `${config.webOrigin}/join?code=${encodeURIComponent(issued.joinCode)}`;
	return json({ sessionId, teamId, joinUrl, expiresAt: issued.expiresAt });
}
