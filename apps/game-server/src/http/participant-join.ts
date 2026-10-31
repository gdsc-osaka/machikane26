import { isRecord } from "../auth/identity";
import { sessionCookieAttributes, WEB_COOKIE_NAMES, type ConnectionConfig } from "../config/connection";
import type { GameState } from "../durable-objects/game-state";
import type { RuntimeEnv } from "../env";
import { redeemJoinCode } from "../storage/participant-access";

export const PARTICIPANT_JOIN_PATH = "/api/auth/participant/join";

const MAX_BODY_BYTES = 1024;

function json(body: unknown, status: number, headers?: HeadersInit): Response {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/**
 * Exchanges a QR join code for the Participant Cookie (protocol-design 3.2).
 *
 *   POST /api/auth/participant/join   { "joinCode": "..." }
 *   200 { sessionId, teamId } + Set-Cookie
 *   401 { error: UNAUTHENTICATED | REVOKED | EXPIRED } / 409 { error: ALREADY_REDEEMED }
 *   400 INVALID_REQUEST / 403 FORBIDDEN (Origin) / 503 UNAVAILABLE
 *
 * The raw join code and Cookie token are never logged.
 */
export async function handleParticipantJoin(request: Request, env: RuntimeEnv, config: ConnectionConfig): Promise<Response> {
	if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405, { Allow: "POST" });
	// A browser always sends Origin on a POST fetch; this also blocks cross-site form posts.
	if (!config.allowedWebOrigins.includes(request.headers.get("Origin") ?? "")) return json({ error: "FORBIDDEN" }, 403);

	let joinCode: unknown;
	try {
		const raw = await request.text();
		if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json({ error: "INVALID_REQUEST" }, 400);
		const body: unknown = JSON.parse(raw);
		joinCode = isRecord(body) ? body.joinCode : undefined;
	} catch {
		return json({ error: "INVALID_REQUEST" }, 400);
	}
	if (typeof joinCode !== "string" || joinCode.trim().length === 0) return json({ error: "INVALID_REQUEST" }, 400);

	let result;
	try {
		result = await redeemJoinCode(env.game_server_db, joinCode.trim());
	} catch {
		console.error("Participant join failed while accessing D1");
		return json({ error: "UNAVAILABLE" }, 503);
	}
	if (!result.ok) return json({ error: result.reason }, result.reason === "ALREADY_REDEEMED" ? 409 : 401);

	try {
		// The team's previous Access was revoked in the same D1 batch; drop its live sockets too.
		const game = env.GAME_STATE.getByName(result.sessionId) as unknown as DurableObjectStub<GameState>;
		await game.closeRevokedParticipantSockets(result.teamId, result.participantAccessId);
		// Redeeming the QR is what makes the team a participant of this session. Recording it here
		// rather than when the socket arrives keeps a team whose phone cannot connect from being
		// left out of the completion check, which would dim the venue while they are still playing.
		await game.recordParticipatingTeam(result.teamId);
	} catch {
		// The join itself succeeded; an old socket still fails its next Cookie check on reconnect.
		console.error("Could not close sockets of the revoked Participant Access");
	}

	const cookie = [
		`${WEB_COOKIE_NAMES.PARTICIPANT_WEB}=${result.accessToken}`,
		sessionCookieAttributes(config),
		`Expires=${new Date(result.expiresAt).toUTCString()}`,
	].join("; ");
	return json({ sessionId: result.sessionId, teamId: result.teamId }, 200, { "Set-Cookie": cookie });
}
