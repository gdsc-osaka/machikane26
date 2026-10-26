import { verifyStaffPassword } from "../auth/staff-password";
import { cookieValue } from "../auth/web-session";
import { sessionCookieAttributes, WEB_COOKIE_NAMES, type ConnectionConfig } from "../config/connection";
import type { RuntimeEnv } from "../env";
import { issueStaffSession, revokeStaffSession } from "../storage/staff-sessions";
import { hasAllowedOrigin, json, readJsonObject } from "./common";

export const STAFF_LOGIN_PATH = "/api/auth/staff/login";
export const STAFF_LOGOUT_PATH = "/api/auth/staff/logout";

const MAX_BODY_BYTES = 1024;

/**
 * Staff login with the shared credential (protocol-design 3.1).
 *
 *   POST /api/auth/staff/login   { "password": "..." }
 *   200 { expiresAt } + Set-Cookie machikane26_staff_session (10 hours)
 *   401 UNAUTHENTICATED / 400 INVALID_REQUEST / 403 FORBIDDEN (Origin) / 503 UNAVAILABLE
 *
 *   POST /api/auth/staff/logout  → 200 { ok: true }, revokes the session and clears the Cookie
 *
 * The password, its hash and the Cookie token are never logged.
 */
export async function handleStaffAuth(request: Request, env: RuntimeEnv, config: ConnectionConfig): Promise<Response> {
	if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405, { Allow: "POST" });
	if (!hasAllowedOrigin(request, config)) return json({ error: "FORBIDDEN" }, 403);
	const cookieName = WEB_COOKIE_NAMES.STAFF_WEB;

	if (new URL(request.url).pathname === STAFF_LOGOUT_PATH) {
		const token = cookieValue(request.headers.get("Cookie"), cookieName);
		try {
			if (token !== null) await revokeStaffSession(env.game_server_db, token);
		} catch {
			console.error("Staff logout failed while accessing D1");
			return json({ error: "UNAVAILABLE" }, 503);
		}
		return json({ ok: true }, 200, { "Set-Cookie": `${cookieName}=; ${sessionCookieAttributes(config)}; Max-Age=0` });
	}

	const body = await readJsonObject(request, MAX_BODY_BYTES);
	if (body === null || typeof body.password !== "string") return json({ error: "INVALID_REQUEST" }, 400);
	if (env.STAFF_PASSWORD_HASH === undefined) {
		console.error("STAFF_PASSWORD_HASH is not configured");
		return json({ error: "UNAVAILABLE" }, 503);
	}
	if (!(await verifyStaffPassword(body.password, env.STAFF_PASSWORD_HASH))) return json({ error: "UNAUTHENTICATED" }, 401);

	let session;
	try {
		session = await issueStaffSession(env.game_server_db);
	} catch {
		console.error("Staff login failed while accessing D1");
		return json({ error: "UNAVAILABLE" }, 503);
	}
	const cookie = [`${cookieName}=${session.token}`, sessionCookieAttributes(config), `Expires=${new Date(session.expiresAt).toUTCString()}`].join("; ");
	return json({ expiresAt: session.expiresAt }, 200, { "Set-Cookie": cookie });
}
