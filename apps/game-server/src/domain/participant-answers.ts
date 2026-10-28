import type { GameSessionState, TeamState } from "./game-state";

// Pure rules for the three Participant answers (message-catalog 3.1 / 4.2 / 5.5).
// No storage, D1 or WebSocket here; the application layer loads state and answers and saves the plan.

export interface ObservationAnswer {
	readonly yaw: number;
}

export interface InterferenceAnswer {
	readonly wavelength: number;
	readonly sensitivity: string;
}

export interface CoordinatesAnswer {
	readonly ra: number;
	readonly dec: number;
	/** Pre-0004 hours/unsigned answers cannot be compared with signed degrees. */
	readonly coordinateFormat: "legacy" | "degrees";
}

/** After the session ends, Participant Web is read-only (after-story); every answer is refused. */
function playing(session: GameSessionState): boolean {
	return session.status === "ACTIVE" && session.phase !== "FINISHED";
}

export function acceptsObservation(session: GameSessionState): boolean {
	return playing(session) && session.phase === "OBSERVATION";
}

/** Exact match; there is no tolerance (open-decisions 2.1). */
export function judgeObservation(yaw: number, answer: ObservationAnswer): boolean {
	return yaw === answer.yaw;
}

/** Once both values are correct the inputs are locked (message-catalog 4.2). */
export function acceptsInterferenceSettings(session: GameSessionState, team: TeamState): boolean {
	return playing(session) && session.phase === "INTERFERENCE" && !team.interferenceCleared;
}

export interface InterferenceSettingsPlan {
	readonly session: GameSessionState;
	readonly team: TeamState;
	readonly cleared: boolean;
}

export function planInterferenceSettings(
	session: GameSessionState,
	team: TeamState,
	input: { wavelength: NonNullable<TeamState["wavelength"]>; sensitivity: NonNullable<TeamState["sync"]> },
	answer: InterferenceAnswer,
	timestamp: string,
): InterferenceSettingsPlan {
	const cleared = input.wavelength === answer.wavelength && input.sensitivity === answer.sensitivity;
	return {
		session: { ...session, stateVersion: session.stateVersion + 1, updatedAt: timestamp },
		// The stored field keeps the name `sync` (domain/game-state.ts); the wire field is `sensitivity`.
		team: { ...team, wavelength: input.wavelength, sync: input.sensitivity, interferenceCleared: cleared, updatedAt: timestamp },
		cleared,
	};
}

export function acceptsCoordinates(session: GameSessionState, team: TeamState): boolean {
	return playing(session) && team.coordinatesRevealed && !team.ready;
}

export interface CoordinatesPlan {
	readonly session: GameSessionState;
	readonly team: TeamState;
	readonly correct: boolean;
	readonly raCorrect: boolean;
	readonly decCorrect: boolean;
}

/** Only which side matched is returned to the Web, never the answer (message-catalog 5.5). */
export function planCoordinates(
	session: GameSessionState,
	team: TeamState,
	input: { ra: number; dec: number },
	answer: CoordinatesAnswer,
	timestamp: string,
): CoordinatesPlan {
	const raCorrect = input.ra === answer.ra;
	const decCorrect = input.dec === answer.dec;
	const correct = raCorrect && decCorrect;
	return correct
		? {
			session: { ...session, stateVersion: session.stateVersion + 1, updatedAt: timestamp },
			team: { ...team, ready: true, updatedAt: timestamp },
			correct, raCorrect, decCorrect,
		}
		: { session, team, correct, raCorrect, decCorrect };
}
