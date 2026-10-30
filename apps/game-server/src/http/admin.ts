import { isRecord, type WebSessionVerifier } from "../auth/identity";
import { sha256Hex } from "../auth/tokens";
import { cookieValue, WEB_COOKIE_NAMES, type ConnectionConfig } from "../config/connection";
import type { StartSwitchResult } from "../durable-objects/device-manager";
import { deviceManager } from "../durable-objects/device-manager-stub";
import type { GameState } from "../durable-objects/game-state";
import { isId, isTeamId } from "../domain/ids";
import type { RuntimeEnv } from "../env";
import { validateRequestId } from "../protocol/generated/validator.cjs";
import { findArDevice, listActiveArDevices, registerArDevice, revokeArDevice, type ArDevice } from "../storage/devices";
import { findGamePuzzleConfig } from "../storage/puzzle";
import { createSessionRecords, markSessionPrepared } from "../storage/sessions";
import { hasAllowedOrigin, json, readJsonObject } from "./common";

// Staff HTTP API for preparing sessions and switching the AR devices
// (docs/qr-session-ar-spec.md 5.1, docs/session-preparation-web-be-guide.md 4-8).
//
//   POST /api/admin/sessions                       { requestId }
//   GET  /api/admin/devices
//   POST /api/admin/devices                        { clientId, teamSlot }   → credential (shown once)
//   POST /api/admin/devices/{clientId}/revoke
//   POST /api/admin/device-switches                { requestId, targetSessionId, replaceIncomplete? }
//   GET  /api/admin/device-switches/current
//   GET  /api/admin/device-switches/{switchId}
//
// Every route needs a Staff Cookie; a POST also needs an allowed Origin. Join codes and URLs are never returned.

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
		if (route[0] === "sessions" && route.length === 1 && method === "POST") return await prepareSession(request, env);
		if (route[0] === "devices" && route.length === 1) return method === "GET" ? await listDevices(env) : await registerDevice(request, env);
		if (route[0] === "devices" && route.length === 3 && route[2] === "revoke" && method === "POST") return await revokeDevice(route[1], env);
		if (route[0] === "device-switches" && route.length === 1 && method === "POST") return await startSwitch(request, env);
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
	if (await findGamePuzzleConfig(env.game_server_db) === null) return json({ error: "PUZZLE_CONFIG_MISSING" }, 409);
	const requestHash = await sha256Hex("session-preparation-v2");
	const records = await createSessionRecords(env.game_server_db, body.requestId, requestHash);
	if (!records.ok) return json({ error: "CONFLICT" }, 409);
	if (records.status !== "PREPARED") {
		await (env.GAME_STATE.getByName(records.sessionId) as unknown as DurableObjectStub<GameState>).prepareSession(records.sessionId);
		await markSessionPrepared(env.game_server_db, records.sessionId);
	}
	return json({ requestId: body.requestId, sessionId: records.sessionId, status: "PREPARED", created: records.created });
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
	const affected = [await findArDevice(env.game_server_db, body.clientId),
		...(await listActiveArDevices(env.game_server_db)).filter((device) => device.teamSlot === body.teamSlot)];
	const { credential, revokedClientIds } = await registerArDevice(env.game_server_db, body.clientId, body.teamSlot);
	await closeAffectedSockets(env, [body.clientId, ...revokedClientIds], affected);
	// The credential is shown once; the device sends it as CLIENT_HELLO deviceToken.
	return json({ clientId: body.clientId, teamSlot: body.teamSlot, credential, revokedClientIds });
}

async function revokeDevice(clientId: string, env: RuntimeEnv): Promise<Response> {
	if (!isId(clientId)) return json({ error: "INVALID_REQUEST" }, 400);
	const device = await findArDevice(env.game_server_db, clientId);
	if (device === null) return json({ error: "NOT_FOUND" }, 404);
	await revokeArDevice(env.game_server_db, clientId);
	await closeAffectedSockets(env, [clientId], [device]);
	return json({ clientId, revoked: true });
}

async function closeAffectedGameSockets(env: RuntimeEnv, devices: readonly (ArDevice | null)[]): Promise<void> {
	const bySession = new Map<string, Set<string>>();
	for (const device of devices) {
		if (device?.assignment === null || device?.assignment === undefined) continue;
		const ids = bySession.get(device.assignment.sessionId) ?? new Set<string>();
		ids.add(device.clientId);
		bySession.set(device.assignment.sessionId, ids);
	}
	for (const [sessionId, ids] of bySession) {
		await env.GAME_STATE.getByName(sessionId).closeDeviceSockets([...ids]);
	}
}

async function closeAffectedSockets(env: RuntimeEnv, clientIds: readonly string[], devices: readonly (ArDevice | null)[]): Promise<void> {
	const outcomes = await Promise.allSettled([
		deviceManager(env).closeManagementSockets(clientIds),
		closeAffectedGameSockets(env, devices),
	]);
	if (outcomes.some((outcome) => outcome.status === "rejected")) throw new Error("Could not close revoked AR sockets");
}

async function startSwitch(request: Request, env: RuntimeEnv): Promise<Response> {
	const body = await readJsonObject(request, MAX_BODY_BYTES);
	const allowed = ["requestId", "targetSessionId", "replaceIncomplete", "allowActivePreviousSession"];
	if (body === null || typeof body.requestId !== "string" || !validateRequestId(body.requestId) || !isId(body.targetSessionId)
		|| Object.keys(body).some((key) => !allowed.includes(key))
		|| (body.replaceIncomplete !== undefined && typeof body.replaceIncomplete !== "boolean")
		|| (body.allowActivePreviousSession !== undefined && typeof body.allowActivePreviousSession !== "boolean")) {
		return json({ error: "INVALID_REQUEST" }, 400);
	}
	const options = { replaceIncomplete: body.replaceIncomplete === true };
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
