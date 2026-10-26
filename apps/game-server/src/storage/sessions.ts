import { TEAM_IDS, type TeamId } from "../domain/ids";

// D1 records for a production session prepared by Staff (docs/qr-session-ar-spec.md 5.1 / 6.1).

/** Participant Access stays readable for the after-story until then (database-design 4.8). */
export const AFTER_STORY_AVAILABLE_UNTIL = "2027-01-01T00:00:00+09:00";

export interface TeamPuzzleSettings {
	readonly observationYaw: number;
	readonly wavelength: 450 | 420 | 590 | 640;
	readonly sensitivity: "Low" | "Mid" | "High" | "Max";
	readonly ra: number;
	readonly dec: number;
}

export type SessionPreparationStatus = "CREATING" | "PREPARED";

export type SessionRecordsResult =
	| { readonly ok: true; readonly sessionId: string; readonly status: SessionPreparationStatus; readonly created: boolean }
	| { readonly ok: false; readonly reason: "CONFLICT" };

interface PreparationRow {
	request_hash: string;
	session_id: string;
	status: SessionPreparationStatus;
}

async function findPreparation(db: D1Database, requestId: string): Promise<PreparationRow | null> {
	return db.prepare("SELECT request_hash, session_id, status FROM session_preparations WHERE request_id = ?")
		.bind(requestId).first<PreparationRow>();
}

function fromRow(row: PreparationRow, requestHash: string, created: boolean): SessionRecordsResult {
	if (row.request_hash !== requestHash) return { ok: false, reason: "CONFLICT" };
	return { ok: true, sessionId: row.session_id, status: row.status, created };
}

/** Server-issued; fits the protocol ID pattern (^[A-Za-z0-9_-]{1,64}$). */
export function newSessionId(now = Date.now()): string {
	const day = new Date(now).toISOString().slice(0, 10).replace(/-/g, "");
	return `session-${day}-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

/**
 * Registers the session, its teams A-D and their answers in one D1 batch, recorded as CREATING
 * under the Staff requestId. A resend with the same requestId returns the same session; a
 * different body under the same requestId is a CONFLICT.
 */
export async function createSessionRecords(
	db: D1Database,
	requestId: string,
	requestHash: string,
	teams: Readonly<Record<TeamId, TeamPuzzleSettings>>,
	now = Date.now(),
): Promise<SessionRecordsResult> {
	const existing = await findPreparation(db, requestId);
	if (existing !== null) return fromRow(existing, requestHash, false);

	const sessionId = newSessionId(now);
	const at = new Date(now).toISOString();
	try {
		await db.batch([
			db.prepare(
				`INSERT INTO game_sessions (session_id, scheduled_starts_at, scheduled_ends_at, after_story_available_until, created_at, updated_at)
				VALUES (?, NULL, NULL, ?, ?, ?)`,
			).bind(sessionId, AFTER_STORY_AVAILABLE_UNTIL, at, at),
			...TEAM_IDS.flatMap((teamId) => {
				const team = teams[teamId];
				return [
					db.prepare("INSERT INTO session_teams (session_id, team_id, created_at) VALUES (?, ?, ?)").bind(sessionId, teamId, at),
					db.prepare(
						`INSERT INTO team_puzzle_configs
						(session_id, team_id, correct_observation_yaw, correct_wavelength, correct_sensitivity, correct_ra, correct_dec)
						VALUES (?, ?, ?, ?, ?, ?, ?)`,
					).bind(sessionId, teamId, team.observationYaw, String(team.wavelength), team.sensitivity, team.ra, team.dec),
					// Participant Web sends pointId "<team>-1" until the Observation points are decided
					// (open-decisions 2.1). The point table is shared by every session.
					db.prepare(
						`INSERT OR IGNORE INTO observation_point_configs (point_id, material_color, correct_filter, pattern)
						VALUES (?, 'UNSET', 'UNSET', 'UNSET')`,
					).bind(`${teamId}-1`),
				];
			}),
			db.prepare(
				`INSERT INTO session_preparations (request_id, request_hash, session_id, status, created_at, updated_at)
				VALUES (?, ?, ?, 'CREATING', ?, ?)`,
			).bind(requestId, requestHash, sessionId, at, at),
		]);
	} catch (error) {
		// The same requestId raced in from another request: the batch rolled back, so read the winner.
		const raced = await findPreparation(db, requestId);
		if (raced !== null) return fromRow(raced, requestHash, false);
		throw error;
	}
	return { ok: true, sessionId, status: "CREATING", created: true };
}

export async function markSessionPrepared(db: D1Database, sessionId: string, now = Date.now()): Promise<void> {
	await db.prepare("UPDATE session_preparations SET status = 'PREPARED', updated_at = ? WHERE session_id = ?")
		.bind(new Date(now).toISOString(), sessionId).run();
}

/** null when the session was not prepared through the Staff API (or not finished yet). */
export async function findPreparedSession(db: D1Database, sessionId: string): Promise<{ readonly sessionId: string } | null> {
	const row = await db.prepare("SELECT session_id FROM session_preparations WHERE session_id = ? AND status = 'PREPARED'")
		.bind(sessionId).first<{ session_id: string }>();
	return row === null ? null : { sessionId: row.session_id };
}
