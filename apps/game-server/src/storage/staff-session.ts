import type { AuthenticationResult, StaffIdentity } from "../auth/identity";
import { randomToken, sha256Hex } from "../auth/tokens";
import { isId } from "../domain/ids";

// D1 access for the Staff login flow (database-design 4.10).
//
// Staff share one credential; there are no per-person accounts. The password hash lives in a
// Cloudflare Secret and never in D1, so this table holds only issued session tokens.

/** database-design 4.10: the Cookie expires 10 hours after it is issued. */
const SESSION_LIFETIME_MS = 10 * 60 * 60 * 1000;

interface StaffSessionRow {
	staff_session_id: string;
	expires_at: string;
	revoked_at: string | null;
}

export interface CreatedStaffSession {
	readonly staffSessionId: string;
	/** Raw token for the Set-Cookie header. Only the hash is stored. */
	readonly sessionToken: string;
	readonly expiresAt: string;
}

/** Issues a Staff session. The caller checks the password before calling this. */
export async function createStaffSession(db: D1Database, now = Date.now()): Promise<CreatedStaffSession> {
	const sessionToken = randomToken();
	const staffSessionId = crypto.randomUUID();
	const issuedAt = new Date(now).toISOString();
	const expiresAt = new Date(now + SESSION_LIFETIME_MS).toISOString();
	await db.prepare(
		`INSERT INTO staff_sessions (staff_session_id, session_token_hash, issued_at, expires_at, revoked_at)
		VALUES (?, ?, ?, ?, NULL)`,
	).bind(staffSessionId, await sha256Hex(sessionToken), issuedAt, expiresAt).run();
	return { staffSessionId, sessionToken, expiresAt };
}

/**
 * Checks a Staff Cookie against `staff_sessions`.
 *
 * Mirrors verifyParticipantAccess: the raw token is hashed for the lookup and neither the token
 * nor the row reaches the identity.
 */
export async function verifyStaffSession(
	db: D1Database,
	token: string,
	now = Date.now(),
): Promise<AuthenticationResult<StaffIdentity>> {
	const row = await db.prepare(
		`SELECT staff_session_id, expires_at, revoked_at FROM staff_sessions WHERE session_token_hash = ?`,
	).bind(await sha256Hex(token)).first<StaffSessionRow>();
	if (row === null) return { ok: false, reason: "UNAUTHENTICATED" };
	if (row.revoked_at !== null) return { ok: false, reason: "REVOKED" };
	if (Date.parse(row.expires_at) <= now) return { ok: false, reason: "EXPIRED" };
	if (!isId(row.staff_session_id)) return { ok: false, reason: "UNAUTHENTICATED" };
	return {
		ok: true,
		identity: {
			role: "STAFF_WEB",
			staffSessionId: row.staff_session_id,
			expiresAt: new Date(Date.parse(row.expires_at)).toISOString(),
		},
	};
}

/** Revalidate a hibernating Staff WebSocket before accepting a message or sending state. */
export async function isStaffSessionActive(db: D1Database, staffSessionId: string, now = Date.now()): Promise<boolean> {
	const row = await db.prepare(
		`SELECT expires_at, revoked_at FROM staff_sessions WHERE staff_session_id = ?`,
	).bind(staffSessionId).first<Pick<StaffSessionRow, "expires_at" | "revoked_at">>();
	return row !== null && row.revoked_at === null && Date.parse(row.expires_at) > now;
}

/** Logout. Revoking an unknown or already revoked token is not an error. */
export async function revokeStaffSession(db: D1Database, token: string, now = Date.now()): Promise<void> {
	await db.prepare(
		`UPDATE staff_sessions SET revoked_at = ? WHERE session_token_hash = ? AND revoked_at IS NULL`,
	).bind(new Date(now).toISOString(), await sha256Hex(token)).run();
}

/**
 * Revokes every live Staff session. Used when the shared credential is rotated
 * (database-design 4.10).
 */
export async function revokeAllStaffSessions(db: D1Database, now = Date.now()): Promise<number> {
	const result = await db.prepare(
		`UPDATE staff_sessions SET revoked_at = ? WHERE revoked_at IS NULL AND expires_at > ?`,
	).bind(new Date(now).toISOString(), new Date(now).toISOString()).run();
	return result.meta.changes ?? 0;
}
