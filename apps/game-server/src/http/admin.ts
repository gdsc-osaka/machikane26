import { isRecord, type WebSessionVerifier } from "../auth/identity";
import { sha256Hex } from "../auth/tokens";
import { cookieValue } from "../auth/web-session";
import { WEB_COOKIE_NAMES, type ConnectionConfig } from "../config/connection";
import type { StartSwitchResult } from "../durable-objects/device-manager";
import { deviceManager } from "../durable-objects/device-manager-stub";
import type { GameState } from "../durable-objects/game-state";
import { isId, isTeamId, TEAM_IDS, type TeamId } from "../domain/ids";
import type { RuntimeEnv } from "../env";
import { validateRequestId } from "../protocol/generated/validator.cjs";
import { listActiveArDevices, registerArDevice, revokeArDevice } from "../storage/devices";
import { createSessionRecords, markSessionPrepared, type TeamPuzzleSettings } from "../storage/sessions";
import { hasAllowedOrigin, json, readJsonObject } from "./common";

// Staff HTTP API for preparing sessions and switching the AR devices
// (docs/qr-session-ar-spec.md 5.1, docs/session-preparation-web-be-guide.md 4-8).
//
//   POST /api/admin/sessions                       { requestId, teams: { A: {...}, ..., D: {...} } }
//   GET  /api/admin/devices
//   POST /api/admin/devices                        { clientId, teamSlot }   → credential (shown once)
//   POST /api/admin/devices/{clientId}/revoke
//   POST /api/admin/device-switches                { requestId, targetSessionId, replaceIncomplete?, allowActivePreviousSession? }
//   GET  /api/admin/device-switches/current
//   GET  /api/admin/device-switches/{switchId}
//
// Every route needs a Staff Cookie; a POST also needs an allowed Origin. Join codes and URLs are never returned.

export const ADMIN_PREFIX = "/api/admin/";
const MAX_BODY_BYTES = 4096;
const WAVELENGTHS = [450, 420, 590, 640] as const;
const SENSITIVITIES = ["Low", "Mid", "High", "Max"] as const;

export function isAdminPath(pathname: string): boolean {
	return pathname.startsWith(ADMIN_PREFIX);
}

function integerIn(value: unknown, min: number, max: number): value is number {
	return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

function parseTeams(value: unknown): Record<TeamId, TeamPuzzleSettings> | null {
	if (!isRecord(value) || Object.keys(value).length !== TEAM_IDS.length) return null;
	const teams = {} as Record<TeamId, TeamPuzzleSettings>;
	for (const teamId of TEAM_IDS) {
		const team = value[teamId];
		if (!isRecord(team) || Object.keys(team).length !== 5) return null;
		const { observationYaw, wavelength, sensitivity, ra, dec } = team;
		// Coordinates are signed degrees (migration 0004): RA 0-359, DEC -90-90.
		if (!integerIn(observationYaw, 0, 360) || !integerIn(ra, 0, 359) || !integerIn(dec, -90, 90)) return null;
		if (!(WAVELENGTHS as readonly unknown[]).includes(wavelength) || !(SENSITIVITIES as readonly unknown[]).includes(sensitivity)) return null;
		teams[teamId] = { observationYaw, ra, dec, wavelength: wavelength as TeamPuzzleSettings["wavelength"], sensitivity: sensitivity as TeamPuzzleSettings["sensitivity"] };
	}
	return teams;
}

/** Key order must not change the hash. The requestId itself is not part of it. */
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
 * D1 (session, teams, answers) → GameState DO (WAITING, teams A-D) → PREPARED. D1 and the DO are not
 * one transaction; a resend with the same requestId resumes the same session (web-be-guide 4).
 */
async function prepareSession(request: Request, env: RuntimeEnv): Promise<Response> {
	const body = await readJsonObject(request, MAX_BODY_BYTES);
	const teams = body === null ? null : parseTeams(body.teams);
	if (body === null || typeof body.requestId !== "string" || !validateRequestId(body.requestId) || teams === null
		|| Object.keys(body).length !== 2) {
		return json({ error: "INVALID_REQUEST" }, 400);
	}
	const requestHash = await sha256Hex(canonicalJson({ teams }));
	const records = await createSessionRecords(env.game_server_db, body.requestId, requestHash, teams);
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
	const { credential, revokedClientIds } = await registerArDevice(env.game_server_db, body.clientId, body.teamSlot);
	await deviceManager(env).closeManagementSockets([body.clientId, ...revokedClientIds]);
	// The credential is shown once; the device sends it as CLIENT_HELLO deviceToken.
	return json({ clientId: body.clientId, teamSlot: body.teamSlot, credential, revokedClientIds });
}

async function revokeDevice(clientId: string, env: RuntimeEnv): Promise<Response> {
	if (!isId(clientId)) return json({ error: "INVALID_REQUEST" }, 400);
	if (!(await revokeArDevice(env.game_server_db, clientId))) return json({ error: "NOT_FOUND" }, 404);
	await deviceManager(env).closeManagementSockets([clientId]);
	return json({ clientId, revoked: true });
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
	const options = { replaceIncomplete: body.replaceIncomplete === true, allowActivePreviousSession: body.allowActivePreviousSession === true };
	// The RPC stub's wrapped return type loses the union narrowing; the value is a plain StartSwitchResult.
	const result = await deviceManager(env).startSwitch({
		requestId: body.requestId, targetSessionId: body.targetSessionId,
		requestHash: await sha256Hex(canonicalJson({ targetSessionId: body.targetSessionId, ...options })), ...options,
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
