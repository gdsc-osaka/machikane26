import type { TeamId } from "./ids";

export type GameStatus = "WAITING" | "ACTIVE" | "FINISHED";
export type GamePhase = "OBSERVATION" | "ANALYSIS" | "INTERFERENCE" | "FINAL_TRANSMISSION" | "FINISHED";
export type TeamResult = "CLEARED" | "NOT_CLEARED" | null;
export type MeasurementValue = string | number | null;

export interface GameSessionState {
	sessionId: string;
	status: GameStatus;
	phase: GamePhase;
	stateVersion: number;
	updatedAt: string;
}

export interface TeamState {
	teamId: TeamId;
	wavelength: MeasurementValue;
	sync: MeasurementValue;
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
