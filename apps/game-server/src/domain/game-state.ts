import type { TeamId } from "./ids";

export type GameStatus = "WAITING" | "ACTIVE" | "FINISHED";
export type GamePhase = "OBSERVATION" | "ANALYSIS" | "INTERFERENCE" | "FINAL_TRANSMISSION" | "FINISHED";
export type TeamResult = "CLEARED" | "NOT_CLEARED" | null;
export type WavelengthValue = 450 | 420 | 590 | 640 | null;
export type SensitivityValue = "Low" | "Mid" | "High" | "Max" | null;

export interface GameSessionState {
	sessionId: string;
	status: GameStatus;
	phase: GamePhase;
	stateVersion: number;
	updatedAt: string;
	/** Fixed when INTERFERENCE starts (config/game.ts). Absent before that. */
	interferenceEndsAt?: string;
	/** Stop-wave effect and clear times (database-design 3.1). Absent until they happen. */
	stopWaveEffectStartedAt?: string;
	stopWaveEffectEndsAt?: string;
	gameClearedAt?: string;
	/**
	 * When the venue dim (INTERFERENCE_ALL_TEAMS_COMPLETED) was emitted. Absent until then.
	 *
	 * The Hardware hub replaces its whole persistent effect set with DIM_LIGHT on that event, so a
	 * second one would drop a live STOP_WAVE. Judging completion against a subset of teams makes
	 * repeats possible (a team outside the subset completing, or a late joiner), hence this marker.
	 */
	allTeamsCompletedAt?: string;
}

export interface StopWaveSchedule {
	startedAt: string;
	endsAt: string;
}

/** Finish an operationally ended session without claiming that the game was cleared. */
export function finishGameSession(session: GameSessionState, timestamp: string): GameSessionState {
	if (session.status === "FINISHED") return session;
	return {
		...session,
		status: "FINISHED",
		stateVersion: session.stateVersion + 1,
		updatedAt: timestamp,
	};
}

export function createInitialGameSessionState(sessionId: string, timestamp: string): GameSessionState {
	return { sessionId, status: "WAITING", phase: "OBSERVATION", stateVersion: 0, updatedAt: timestamp };
}

export interface TeamState {
	teamId: TeamId;
	wavelength: WavelengthValue;
	// Keep the stored field name for existing sessions; the wire field is sensitivity.
	sync: SensitivityValue;
	interferenceCleared: boolean;
	finalPuzzleUnlocked: boolean;
	coordinatesRevealed: boolean;
	ready: boolean;
	result: TeamResult;
	updatedAt: string;
}

export function createInitialTeamState(teamId: TeamId, updatedAt: string): TeamState {
	return {
		teamId,
		wavelength: null,
		sync: null,
		interferenceCleared: false,
		finalPuzzleUnlocked: false,
		coordinatesRevealed: false,
		ready: false,
		result: null,
		updatedAt,
	};
}
