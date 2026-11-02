import type { AuthenticationResult, ParticipantIdentity } from "../auth/identity";
import { randomToken, sha256Hex } from "../auth/tokens";
import { isId, isTeamId, type TeamId } from "../domain/ids";

// D1 access for the Participant QR join flow (database-design 4.7 / 4.8).

export type JoinFailure = "UNAUTHENTICATED" | "REVOKED" | "EXPIRED" | "ALREADY_REDEEMED";

/** Revalidate a live socket without exposing its cookie or token. */
export async function isParticipantAccessCurrent(
	db: D1Database, participantAccessId: string, sessionId: string, teamId: TeamId, now = Date.now(),
): Promise<boolean> {
	const row = await db.prepare(
		"SELECT session_id, team_id, expires_at, revoked_at FROM participant_accesses WHERE participant_access_id = ?",
	).bind(participantAccessId).first<Pick<AccessRow, "session_id" | "team_id" | "expires_at" | "revoked_at">>();
	return row !== null && row.revoked_at === null && row.session_id === sessionId && row.team_id === teamId
		&& Date.parse(row.expires_at) > now;
}

export type JoinResult =
	| {
		readonly ok: true;
		readonly sessionId: string;
		readonly teamId: TeamId;
		readonly participantAccessId: string;
		readonly accessToken: string;
		readonly expiresAt: string;
	}
	| { readonly ok: false; readonly reason: JoinFailure };

interface JoinCodeRow {
	session_id: string;
	team_id: string;
	expires_at: string;
	redeemed_at: string | null;
	revoked_at: string | null;
	after_story_available_until: string;
}

interface AccessRow {
	participant_access_id: string;
	session_id: string;
	team_id: string;
	expires_at: string;
	revoked_at: string | null;
}

const MAX_JOIN_CODE_LENGTH = 128;
/** A join code is usable right away and expires after 25 minutes even if unused (protocol-design 3.2). */
export const JOIN_CODE_LIFETIME_MS = 25 * 60 * 1000;
/**
 * A rescue code is shown on a Staff screen to a participant standing next to Staff, so it is
 * scanned at once; a short lifetime keeps a photographed screen from being useful later.
 */
export const RESCUE_JOIN_CODE_LIFETIME_MS = 5 * 60 * 1000;

export type IssueJoinCodeResult =
	| { readonly ok: true; readonly joinCode: string; readonly expiresAt: string }
	| { readonly ok: false; readonly reason: "TEAM_NOT_FOUND" };

/**
 * Issues a one-time join code for the team's QR (database-design 4.7). The team's unused codes are
 * revoked in the same D1 batch, so only the newest QR works. Only the hash is stored; the raw code
 * is returned once for the QR and is not kept anywhere on the Server.
 */
export async function issueJoinCode(
	db: D1Database, sessionId: string, teamId: TeamId, now = Date.now(), lifetimeMs = JOIN_CODE_LIFETIME_MS,
): Promise<IssueJoinCodeResult> {
	const team = await db.prepare("SELECT 1 FROM session_teams WHERE session_id = ? AND team_id = ?").bind(sessionId, teamId).first();
	if (team === null) return { ok: false, reason: "TEAM_NOT_FOUND" };
	const issuedAt = new Date(now).toISOString();
	const expiresAt = new Date(now + lifetimeMs).toISOString();
	const joinCode = randomToken(18);
	await db.batch([
		db.prepare(
			`UPDATE participant_join_codes SET revoked_at = ?
			WHERE session_id = ? AND team_id = ? AND redeemed_at IS NULL AND revoked_at IS NULL`,
		).bind(issuedAt, sessionId, teamId),
		db.prepare(
			`INSERT INTO participant_join_codes (join_code_hash, session_id, team_id, issued_at, expires_at, redeemed_at, revoked_at)
			VALUES (?, ?, ?, ?, ?, NULL, NULL)`,
		).bind(await sha256Hex(joinCode), sessionId, teamId, issuedAt, expiresAt),
	]);
	return { ok: true, joinCode, expiresAt };
}

/**
 * Whether the team has registered a Participant Web in this session at least once (revoked or
 * expired Accesses count). The Staff rescue QR re-registers a team; a team that never joined
 * gets its first QR on the AR through the preparation flow instead.
 */
export async function hasParticipantJoined(db: D1Database, sessionId: string, teamId: TeamId): Promise<boolean> {
	const row = await db.prepare("SELECT 1 FROM participant_accesses WHERE session_id = ? AND team_id = ? LIMIT 1")
		.bind(sessionId, teamId).first();
	return row !== null;
}

function joinCodeFailure(row: JoinCodeRow | null, now: number): JoinFailure | null {
	if (row === null) return "UNAUTHENTICATED";
	if (row.revoked_at !== null) return "REVOKED";
	if (row.redeemed_at !== null) return "ALREADY_REDEEMED";
	if (Date.parse(row.expires_at) <= now) return "EXPIRED";
	return null;
}

async function findJoinCode(db: D1Database, joinCodeHash: string): Promise<JoinCodeRow | null> {
	return db.prepare(
		`SELECT c.session_id, c.team_id, c.expires_at, c.redeemed_at, c.revoked_at, s.after_story_available_until
		FROM participant_join_codes c JOIN game_sessions s ON s.session_id = c.session_id
		WHERE c.join_code_hash = ?`,
	).bind(joinCodeHash).first<JoinCodeRow>();
}

/**
 * Exchanges a one-time join code for a new Participant Access (protocol-design 3.2).
 * The redeem, the revoke of the team's previous Access and the insert run in one D1 batch
 * (a single transaction). The redeem stores this request's Access ID as the owner of the code,
 * and the later statements only apply to that owner: a concurrent request with the same
 * timestamp cannot revoke the winner's Access or issue a second one.
 */
export async function redeemJoinCode(db: D1Database, joinCode: string, now = Date.now()): Promise<JoinResult> {
	if (joinCode.length === 0 || joinCode.length > MAX_JOIN_CODE_LENGTH) return { ok: false, reason: "UNAUTHENTICATED" };
	const joinCodeHash = await sha256Hex(joinCode);
	const row = await findJoinCode(db, joinCodeHash);
	const failure = joinCodeFailure(row, now);
	if (failure !== null || row === null) return { ok: false, reason: failure ?? "UNAUTHENTICATED" };
	if (!isId(row.session_id) || !isTeamId(row.team_id)) return { ok: false, reason: "UNAUTHENTICATED" };

	const redeemedAt = new Date(now).toISOString();
	const accessToken = randomToken();
	const accessId = crypto.randomUUID();
	const expiresAt = new Date(Date.parse(row.after_story_available_until)).toISOString();
	// Matches only the code this request redeemed (its Access ID is unique per request).
	const redeemedByThisRequest = `EXISTS (SELECT 1 FROM participant_join_codes
		WHERE join_code_hash = ? AND redeemed_access_id = ? AND revoked_at IS NULL)`;
	const [redeemed] = await db.batch([
		db.prepare(
			`UPDATE participant_join_codes SET redeemed_at = ?, redeemed_access_id = ?
			WHERE join_code_hash = ? AND redeemed_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
		).bind(redeemedAt, accessId, joinCodeHash, redeemedAt),
		db.prepare(
			`UPDATE participant_accesses SET revoked_at = ?
			WHERE session_id = ? AND team_id = ? AND revoked_at IS NULL AND ${redeemedByThisRequest}`,
		).bind(redeemedAt, row.session_id, row.team_id, joinCodeHash, accessId),
		db.prepare(
			`INSERT INTO participant_accesses
			(participant_access_id, access_token_hash, session_id, team_id, issued_at, expires_at, revoked_at)
			SELECT ?, ?, ?, ?, ?, ?, NULL WHERE ${redeemedByThisRequest}`,
		).bind(accessId, await sha256Hex(accessToken), row.session_id, row.team_id, redeemedAt, expiresAt, joinCodeHash, accessId),
	]);
	if (redeemed.meta.changes !== 1) {
		// Another request changed the code between the read and the batch.
		return { ok: false, reason: joinCodeFailure(await findJoinCode(db, joinCodeHash), now) ?? "ALREADY_REDEEMED" };
	}
	return { ok: true, sessionId: row.session_id, teamId: row.team_id, participantAccessId: accessId, accessToken, expiresAt };
}

/** Verifies the Participant Cookie token against D1 (authentication-boundary.md). */
export async function verifyParticipantAccess(
	db: D1Database,
	token: string,
	now = Date.now(),
): Promise<AuthenticationResult<ParticipantIdentity>> {
	const row = await db.prepare(
		`SELECT participant_access_id, session_id, team_id, expires_at, revoked_at
		FROM participant_accesses WHERE access_token_hash = ?`,
	).bind(await sha256Hex(token)).first<AccessRow>();
	if (row === null) return { ok: false, reason: "UNAUTHENTICATED" };
	if (row.revoked_at !== null) return { ok: false, reason: "REVOKED" };
	if (Date.parse(row.expires_at) <= now) return { ok: false, reason: "EXPIRED" };
	if (!isId(row.participant_access_id) || !isId(row.session_id) || !isTeamId(row.team_id)) {
		return { ok: false, reason: "UNAUTHENTICATED" };
	}
	return {
		ok: true,
		identity: {
			role: "PARTICIPANT_WEB",
			participantAccessId: row.participant_access_id,
			sessionId: row.session_id,
			teamId: row.team_id,
			expiresAt: new Date(Date.parse(row.expires_at)).toISOString(),
		},
	};
}
