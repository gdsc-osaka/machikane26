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
	/** Set when the stop-wave ends; distinct from the formal session finish. */
	gameClearedAt?: string;
	stopWaveEffectStartedAt?: string;
	stopWaveEffectEndsAt?: string;
}

export interface StopWaveSchedule {
	startedAt: string;
	endsAt: string;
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
