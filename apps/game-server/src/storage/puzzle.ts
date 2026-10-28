import type { TeamId } from "../domain/ids";

// Server-only answers and Observation history in D1 (database-design 4.3 - 4.5).
// Answers never go into client messages, STATE_SYNC or logs.

export interface TeamPuzzleConfig {
	/** Small puzzle (Mission 1): the yaw where the matter glows brightest. null = not registered. */
	readonly observationYaw: number | null;
	readonly wavelength: number;
	readonly sensitivity: string;
	readonly ra: number;
	readonly dec: number;
	/** Pre-migration hours/unsigned coordinates cannot be interpreted as signed degrees. */
	readonly coordinateFormat: "legacy" | "degrees";
}

export async function findTeamPuzzleConfig(db: D1Database, sessionId: string, teamId: TeamId): Promise<TeamPuzzleConfig | null> {
	const row = await db.prepare(
		`SELECT correct_observation_yaw, correct_wavelength, correct_sensitivity, correct_ra, correct_dec, coordinate_format
		FROM team_puzzle_configs WHERE session_id = ? AND team_id = ?`,
	).bind(sessionId, teamId).first<{
		correct_observation_yaw: number | null;
		correct_wavelength: number | string;
		correct_sensitivity: string;
		correct_ra: number;
		correct_dec: number;
		coordinate_format: "legacy" | "degrees";
	}>();
	if (row === null) return null;
	return {
		observationYaw: row.correct_observation_yaw === null ? null : Number(row.correct_observation_yaw),
		wavelength: Number(row.correct_wavelength),
		sensitivity: row.correct_sensitivity,
		ra: Number(row.correct_ra),
		dec: Number(row.correct_dec),
		coordinateFormat: row.coordinate_format,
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
