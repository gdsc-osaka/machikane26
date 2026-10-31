import { WEB_COOKIE_NAMES } from "../config/connection";
import type { RuntimeEnv } from "../env";
import { verifyParticipantAccess } from "../storage/participant-access";
import type { AuthenticationResult, ParticipantIdentity } from "../auth/identity";

export const PARTICIPANT_SESSION_PATH = "/api/auth/participant/session";

function json(body: unknown, status: number, headers?: HeadersInit): Response {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

function cookieValue(header: string | null, name: string): string | null {
	const values = (header ?? "").split(";").flatMap((part) => {
		const separator = part.indexOf("=");
		return separator >= 0 && part.slice(0, separator).trim() === name ? [part.slice(separator + 1).trim()] : [];
	});
	return values.length === 1 && values[0].length > 0 ? values[0] : null;
}

/** Shared Cookie verification for read-only Participant HTTP endpoints. */
export async function authenticateParticipantRequest(request: Request, env: RuntimeEnv): Promise<AuthenticationResult<ParticipantIdentity>> {
	const token = cookieValue(request.headers.get("Cookie"), WEB_COOKIE_NAMES.PARTICIPANT_WEB);
	return token === null ? { ok: false, reason: "UNAUTHENTICATED" } : verifyParticipantAccess(env.game_server_db, token);
}

/**
 * Tells Participant Web why its WebSocket cannot open. A browser cannot read the HTTP status of a
 * failed WebSocket upgrade, so "the Server is down" and "this device's registration is missing or
 * expired" look the same there. This read-only check answers the second question.
 *
 *   GET /api/auth/participant/session   (Participant Cookie)
 *   200 { sessionId, teamId } / 401 { error: UNAUTHENTICATED | REVOKED | EXPIRED } / 503 { error: UNAVAILABLE }
 *
 * It returns only what the Cookie holder already knows; cross-site pages cannot read it (no CORS).
 */
export async function handleParticipantSession(request: Request, env: RuntimeEnv): Promise<Response> {
	if (request.method !== "GET") return json({ error: "METHOD_NOT_ALLOWED" }, 405, { Allow: "GET" });
	try {
		const result = await authenticateParticipantRequest(request, env);
		if (!result.ok) return json({ error: result.reason }, result.reason === "UNAVAILABLE" ? 503 : 401);
		return json({ sessionId: result.identity.sessionId, teamId: result.identity.teamId }, 200);
	} catch {
		console.error("Participant session check failed while accessing D1");
		return json({ error: "UNAVAILABLE" }, 503);
	}
}
