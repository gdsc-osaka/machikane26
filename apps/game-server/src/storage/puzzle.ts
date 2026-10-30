import type { TeamId } from "../domain/ids";

// Server-only answers and Observation history in D1 (database-design 4.3 - 4.5).
// Answers never go into client messages, STATE_SYNC or logs.

/** The answers shared by every session and team (D1 `game_puzzle_configs`, database-design 4.4). */
export interface GamePuzzleConfig {
	/** Small puzzle (Mission 1): the yaw where the matter glows brightest. */
	readonly observationYaw: number;
	readonly wavelength: number;
	readonly sensitivity: string;
	/** Integer degrees, RA 0-359 and signed DEC -90-90 (#37); the table stores nothing else. */
	readonly ra: number;
	readonly dec: number;
}

/**
 * The one shared answer row (`id = 1`). null when it has not been registered yet: that is a setup
 * error, and the Server never judges with the legacy per-team table or a client value instead.
 */
export async function findGamePuzzleConfig(db: D1Database): Promise<GamePuzzleConfig | null> {
	const row = await db.prepare(
		`SELECT correct_observation_yaw, correct_wavelength, correct_sensitivity, correct_ra, correct_dec
		FROM game_puzzle_configs WHERE id = 1`,
	).first<{
		correct_observation_yaw: number;
		correct_wavelength: number;
		correct_sensitivity: string;
		correct_ra: number;
		correct_dec: number;
	}>();
	if (row === null) return null;
	return {
		observationYaw: Number(row.correct_observation_yaw),
		wavelength: Number(row.correct_wavelength),
		sensitivity: row.correct_sensitivity,
		ra: Number(row.correct_ra),
		dec: Number(row.correct_dec),
	};
}

export interface ObservationRecord {
	readonly observationId: string;
	readonly teamId: TeamId;
	readonly pointId: string;
	readonly yaw: number;
	readonly submittedAt: string;
}

export async function observationPointExists(db: D1Database, pointId: string): Promise<boolean> {
	return (await db.prepare("SELECT 1 AS found FROM observation_point_configs WHERE point_id = ?").bind(pointId).first()) !== null;
}

/**
 * Appends an Observation. A resend with the same requestId returns the row saved first
 * (UNIQUE(session_id, request_id)), so a retry after a lost result does not add a second row.
 */
export async function insertObservation(
	db: D1Database,
	sessionId: string,
	requestId: string,
	observation: ObservationRecord,
): Promise<ObservationRecord> {
	await db.prepare(
		`INSERT INTO observations
		(observation_id, request_id, session_id, team_id, point_id, yaw, submitted_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (session_id, request_id) DO NOTHING`,
	).bind(
		observation.observationId, requestId, sessionId, observation.teamId,
		observation.pointId, observation.yaw, observation.submittedAt,
	).run();
	const saved = await db.prepare(
		`SELECT observation_id, team_id, point_id, yaw, submitted_at
		FROM observations WHERE session_id = ? AND request_id = ?`,
	).bind(sessionId, requestId).first<{
		observation_id: string; team_id: TeamId; point_id: string; yaw: number; submitted_at: string;
	}>();
	if (saved === null) throw new Error("Observation was not saved");
	return {
		observationId: saved.observation_id, teamId: saved.team_id, pointId: saved.point_id,
		yaw: Number(saved.yaw), submittedAt: saved.submitted_at,
	};
}

/**
 * TEAM_RESET。対象teamの観測をすべて消す（message-catalog 7.1）。
 *
 * 消すのはこのteamの観測だけ。ほかのteamの記録と、処理済みrequestは残す。処理済み
 * requestを消すと、リセット前のrequestIdで再送されたときに二重処理になる。
 */
export async function deleteTeamObservations(db: D1Database, sessionId: string, teamId: TeamId): Promise<number> {
	const result = await db.prepare(
		`DELETE FROM observations WHERE session_id = ? AND team_id = ?`,
	).bind(sessionId, teamId).run();
	return result.meta.changes ?? 0;
}
