import type { AuthenticationResult, StaffIdentity } from "../auth/identity";
import { randomToken, sha256Hex } from "../auth/tokens";
import { isId } from "../domain/ids";

// D1 access for Staff login sessions (database-design 4.10). Only the token hash is stored.

/** A Staff session lasts 10 hours from login (protocol-design 3.1). */
export const STAFF_SESSION_LIFETIME_MS = 10 * 60 * 60 * 1000;

export interface IssuedStaffSession {
	readonly staffSessionId: string;
	readonly token: string;
	readonly expiresAt: string;
}

export async function issueStaffSession(db: D1Database, now = Date.now()): Promise<IssuedStaffSession> {
	const staffSessionId = crypto.randomUUID();
	const token = randomToken();
	const issuedAt = new Date(now).toISOString();
	const expiresAt = new Date(now + STAFF_SESSION_LIFETIME_MS).toISOString();
	await db.prepare(
		`INSERT INTO staff_sessions (staff_session_id, session_token_hash, issued_at, expires_at, revoked_at)
		VALUES (?, ?, ?, ?, NULL)`,
	).bind(staffSessionId, await sha256Hex(token), issuedAt, expiresAt).run();
	return { staffSessionId, token, expiresAt };
}

export async function verifyStaffSession(
	db: D1Database,
	token: string,
	now = Date.now(),
): Promise<AuthenticationResult<StaffIdentity>> {
	const row = await db.prepare(
		"SELECT staff_session_id, expires_at, revoked_at FROM staff_sessions WHERE session_token_hash = ?",
	).bind(await sha256Hex(token)).first<{ staff_session_id: string; expires_at: string; revoked_at: string | null }>();
	if (row === null || !isId(row.staff_session_id)) return { ok: false, reason: "UNAUTHENTICATED" };
	if (row.revoked_at !== null) return { ok: false, reason: "REVOKED" };
	if (Date.parse(row.expires_at) <= now) return { ok: false, reason: "EXPIRED" };
	return {
		ok: true,
		identity: { role: "STAFF_WEB", staffSessionId: row.staff_session_id, expiresAt: new Date(Date.parse(row.expires_at)).toISOString() },
	};
}

export async function revokeStaffSession(db: D1Database, token: string, now = Date.now()): Promise<void> {
	await db.prepare("UPDATE staff_sessions SET revoked_at = ? WHERE session_token_hash = ? AND revoked_at IS NULL")
		.bind(new Date(now).toISOString(), await sha256Hex(token)).run();
}
