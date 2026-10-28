import { isRecord } from "../auth/identity";
import { sha256Hex } from "../auth/tokens";
import { cookieValue, sessionCookieAttributes, WEB_COOKIE_NAMES, type ConnectionConfig } from "../config/connection";
import type { RuntimeEnv } from "../env";
import { createStaffSession, revokeStaffSession } from "../storage/staff-session";

export const STAFF_LOGIN_PATH = "/api/auth/staff/login";
export const STAFF_LOGOUT_PATH = "/api/auth/staff/logout";

const MAX_BODY_BYTES = 1024;

function json(body: unknown, status: number, headers?: HeadersInit): Response {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** Comparison time must not depend on how many leading characters match. */
function constantTimeEquals(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

/** A browser always sends Origin on a POST fetch; this also blocks cross-site form posts. */
function originAllowed(request: Request, config: ConnectionConfig): boolean {
	return config.allowedWebOrigins.includes(request.headers.get("Origin") ?? "");
}

async function readPassword(request: Request): Promise<string | null> {
	try {
		const raw = await request.text();
		if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return null;
		const body: unknown = JSON.parse(raw);
		const password = isRecord(body) ? body.password : undefined;
		return typeof password === "string" && password.length > 0 ? password : null;
	} catch {
		return null;
	}
}

/**
 * Exchanges the shared Staff password for the Staff Cookie (authentication-boundary / database-design 4.10).
 *
 *   POST /api/auth/staff/login   { "password": "..." }
 *   200 { expiresAt } + Set-Cookie
 *   400 INVALID_REQUEST / 401 UNAUTHENTICATED / 403 FORBIDDEN (Origin) / 503 UNAVAILABLE
 *
 * Staff share one credential; there are no per-person accounts. Its hash lives in the
 * `STAFF_PASSWORD_HASH` Secret and never in D1. The password and the Cookie token are never logged.
 */
export async function handleStaffLogin(request: Request, env: RuntimeEnv, config: ConnectionConfig): Promise<Response> {
	if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405, { Allow: "POST" });
	if (!originAllowed(request, config)) return json({ error: "FORBIDDEN" }, 403);

	// Normalise first: a blank Secret must read as "not configured", not as a wrong password.
	const expected = env.STAFF_PASSWORD_HASH?.trim().toLowerCase();
	// Fail closed on a missing Secret rather than letting any password through.
	if (expected === undefined || expected.length === 0) {
		console.error("STAFF_PASSWORD_HASH is not configured");
		return json({ error: "UNAVAILABLE" }, 503);
	}

	const password = await readPassword(request);
	if (password === null) return json({ error: "INVALID_REQUEST" }, 400);
	if (!constantTimeEquals(await sha256Hex(password), expected)) {
		return json({ error: "UNAUTHENTICATED" }, 401);
	}

	let session;
	try {
		session = await createStaffSession(env.game_server_db);
	} catch {
		console.error("Staff login failed while accessing D1");
		return json({ error: "UNAVAILABLE" }, 503);
	}

	const cookie = [
		`${WEB_COOKIE_NAMES.STAFF_WEB}=${session.sessionToken}`,
		sessionCookieAttributes(config),
		`Expires=${new Date(session.expiresAt).toUTCString()}`,
	].join("; ");
	return json({ expiresAt: session.expiresAt }, 200, { "Set-Cookie": cookie });
}

/**
 * Revokes the Staff session and clears the Cookie.
 *
 *   POST /api/auth/staff/logout   204 + Set-Cookie (Max-Age=0)
 *
 * Succeeds even without a Cookie, so a stale browser can always reach a signed-out state.
 * A D1 failure still clears the Cookie; the row expires on its own after 10 hours.
 */
export async function handleStaffLogout(request: Request, env: RuntimeEnv, config: ConnectionConfig): Promise<Response> {
	if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405, { Allow: "POST" });
	if (!originAllowed(request, config)) return json({ error: "FORBIDDEN" }, 403);

	const token = cookieValue(request.headers.get("Cookie"), WEB_COOKIE_NAMES.STAFF_WEB);
	if (token !== null) {
		try {
			await revokeStaffSession(env.game_server_db, token);
		} catch {
			console.error("Staff logout could not revoke the session in D1");
		}
	}
	const cookie = [
		`${WEB_COOKIE_NAMES.STAFF_WEB}=`,
		sessionCookieAttributes(config),
		"Max-Age=0",
	].join("; ");
	return new Response(null, { status: 204, headers: { "Cache-Control": "no-store", "Set-Cookie": cookie } });
}
