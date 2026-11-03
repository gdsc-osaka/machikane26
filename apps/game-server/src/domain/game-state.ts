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
	/**
	 * When the time limit started counting (the INTERFERENCE start). Fixed once and never moved by a
	 * Staff adjustment. Sessions saved before this field existed derive it from interferenceEndsAt.
	 */
	interferenceStartedAt?: string;
	/** Fixed when INTERFERENCE starts (config/game.ts); Staff may extend or shorten it. Absent before that. */
	interferenceEndsAt?: string;
	/** Why FINAL_TRANSMISSION started. Kept across retries so NOVA can distinguish the time limit. */
	finalTransmissionReason?: "STAFF" | "TIMEOUT";
	/** Stop-wave effect and clear times (database-design 3.1). Absent until they happen. */
	stopWaveEffectStartedAt?: string;
	stopWaveEffectEndsAt?: string;
	gameClearedAt?: string;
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
	/** Server acceptance time for the first successful reverse trace; absent in older sessions. */
	coordinatesRevealedAt?: string;
	ready: boolean;
	result: TeamResult;
	updatedAt: string;
}

/** Never infer a historical completion or an absent interference start. */
export function reverseTraceElapsedMs(session: GameSessionState, team: TeamState): number | null {
	if (!team.coordinatesRevealed || !session.interferenceStartedAt || !team.coordinatesRevealedAt) return null;
	const start = Date.parse(session.interferenceStartedAt);
	const end = Date.parse(team.coordinatesRevealedAt);
	const elapsed = end - start;
	return Number.isSafeInteger(elapsed) && elapsed >= 0 ? elapsed : null;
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
