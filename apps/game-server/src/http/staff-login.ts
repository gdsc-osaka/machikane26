import { isRecord } from "../auth/identity";
import { verifyStaffPassword } from "../auth/staff-password";
import { cookieValue, sessionCookieAttributes, WEB_COOKIE_NAMES, type ConnectionConfig } from "../config/connection";
import type { RuntimeEnv } from "../env";
import { createStaffSession, revokeStaffSession, verifyStaffSession } from "../storage/staff-session";

export const STAFF_LOGIN_PATH = "/api/auth/staff/login";
export const STAFF_LOGOUT_PATH = "/api/auth/staff/logout";
export const STAFF_SESSION_PATH = "/api/auth/staff/session";

const MAX_BODY_BYTES = 1024;

function json(body: unknown, status: number, headers?: HeadersInit): Response {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** Comparison time must not depend on how many leading characters match. */
/** A browser always sends Origin on a POST fetch; this also blocks cross-site form posts. */
function originAllowed(request: Request, config: ConnectionConfig): boolean {
	return config.allowedWebOrigins.includes(request.headers.get("Origin") ?? "");
}

async function readPassword(request: Request): Promise<string | null> {
	try {
		if (request.body === null) return null;
		const reader = request.body.getReader();
		const chunks: Uint8Array[] = [];
		let size = 0;
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_BODY_BYTES) {
				void reader.cancel();
				return null;
			}
			chunks.push(value);
		}
		const bytes = new Uint8Array(size);
		let offset = 0;
		for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
		const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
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
 *   400 INVALID_REQUEST / 401 UNAUTHENTICATED / 403 FORBIDDEN (Origin) / 429 RATE_LIMITED / 503 UNAVAILABLE
 *
 * Staff share one credential; there are no per-person accounts. Its hash lives in the
 * `STAFF_PASSWORD_HASH` Secret and never in D1. The password and the Cookie token are never logged.
 */
export async function handleStaffLogin(request: Request, env: RuntimeEnv, config: ConnectionConfig): Promise<Response> {
	if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405, { Allow: "POST" });
	if (!originAllowed(request, config)) return json({ error: "FORBIDDEN" }, 403);

	// Normalise first: a blank Secret must read as "not configured", not as a wrong password.
	const expected = env.STAFF_PASSWORD_HASH?.trim();
	// Fail closed on a missing Secret rather than letting any password through.
	if (expected === undefined || expected.length === 0) {
		console.error("STAFF_PASSWORD_HASH is not configured");
		return json({ error: "UNAVAILABLE" }, 503);
	}
	if (env.APP_ENV === "production" && env.STAFF_LOGIN_LIMITER === undefined) {
		console.error("STAFF_LOGIN_LIMITER is not configured");
		return json({ error: "UNAVAILABLE" }, 503);
	}
	if (env.STAFF_LOGIN_LIMITER !== undefined) {
		const requester = request.headers.get("CF-Connecting-IP");
		if (env.APP_ENV === "production" && !requester) return json({ error: "UNAVAILABLE" }, 503);
		try {
			const { success } = await env.STAFF_LOGIN_LIMITER.limit({ key: `staff-login:${requester ?? "local"}` });
			if (!success) return json({ error: "RATE_LIMITED" }, 429, { "Retry-After": "60" });
		} catch {
			return json({ error: "UNAVAILABLE" }, 503);
		}
	}

	const password = await readPassword(request);
	if (password === null) return json({ error: "INVALID_REQUEST" }, 400);
	if (!await verifyStaffPassword(password, expected)) {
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
 *   403 FORBIDDEN (Origin) / 503 UNAVAILABLE
 *
 * Succeeds even without a Cookie, so a stale browser can always reach a signed-out state.
 * A D1 failure answers 503 and keeps the Cookie: the session is still live, so the browser
 * must not look signed out and can retry the revocation.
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
			return json({ error: "UNAVAILABLE" }, 503);
		}
	}
	const cookie = [
		`${WEB_COOKIE_NAMES.STAFF_WEB}=`,
		sessionCookieAttributes(config),
		"Max-Age=0",
	].join("; ");
	return new Response(null, { status: 204, headers: { "Cache-Control": "no-store", "Set-Cookie": cookie } });
}

/**
 * Returns only the expiry of the current D1-backed Staff Cookie, so the Web can gate its screens.
 *
 *   GET /api/auth/staff/session   200 { expiresAt } / 401 UNAUTHENTICATED / 503 UNAVAILABLE
 *
 * Never cached; the Staff Web polls it to notice expiry and revocation from another device.
 */
export async function handleStaffSession(request: Request, env: RuntimeEnv): Promise<Response> {
	if (request.method !== "GET") return json({ error: "METHOD_NOT_ALLOWED" }, 405, { Allow: "GET" });
	const token = cookieValue(request.headers.get("Cookie"), WEB_COOKIE_NAMES.STAFF_WEB);
	if (token === null) return json({ error: "UNAUTHENTICATED" }, 401);
	try {
		const result = await verifyStaffSession(env.game_server_db, token);
		return result.ok
			? json({ expiresAt: result.identity.expiresAt }, 200)
			: json({ error: "UNAUTHENTICATED" }, 401);
	} catch {
		console.error("Staff session check failed while accessing D1");
		return json({ error: "UNAVAILABLE" }, 503);
	}
}
