import { INTERFERENCE_REWIND_MIN_REMAINING_MS } from "../config/game";
import type { GameActionPlan } from "./game-actions";
import { interferenceStartedAt } from "./final-transmission";
import type { GameSessionState, TeamState } from "./game-state";

/** The phases Staff may move back by one step, and where each one lands. */
export type RewindablePhase = "ANALYSIS" | "FINAL_TRANSMISSION";

export const REWIND_TARGET_PHASE = {
	ANALYSIS: "OBSERVATION",
	FINAL_TRANSMISSION: "INTERFERENCE",
} as const satisfies Record<RewindablePhase, GameSessionState["phase"]>;

/**
 * Undo one Staff mistake by moving the session back one phase. fromPhase is the phase Staff saw: the
 * rewind applies only while the session is still there, so a stale screen or a double send can never
 * go back two steps. Each new request is a new rewind; the requestId dedupe covers retries.
 *
 * - ANALYSIS → OBSERVATION: nothing has played on AR, LED or sound yet.
 * - FINAL_TRANSMISSION → INTERFERENCE: only before the stop wave is reserved. The time limit is given
 *   at least INTERFERENCE_REWIND_MIN_REMAINING_MS again so a TIMEOUT does not fire straight back.
 *   The teams that were READY stay READY, so from here on every team READY no longer moves the
 *   session by itself (finalTransmissionRewoundAt); Staff or the time limit decides.
 *
 * INTERFERENCE and the stop wave cannot be undone: the warning, LED and AR effects have already run.
 * Authorization and the session identity are checked by planGameAction.
 */
export function planPhaseRewind(
	session: GameSessionState,
	teams: readonly TeamState[],
	fromPhase: RewindablePhase,
	timestamp: string,
): GameActionPlan {
	const rejected: GameActionPlan = {
		response: { ok: false, stateVersion: session.stateVersion, code: "INVALID_STATE" },
		session, teams, events: [], changed: false,
	};
	if (session.status !== "ACTIVE" || session.phase !== fromPhase || session.gameClearedAt !== undefined) return rejected;
	const versioned = { ...session, stateVersion: session.stateVersion + 1, updatedAt: timestamp };
	if (fromPhase === "ANALYSIS") {
		return accepted({ ...versioned, phase: REWIND_TARGET_PHASE.ANALYSIS }, teams);
	}
	if (session.stopWaveEffectStartedAt !== undefined) return rejected;
	const startedAt = interferenceStartedAt(session);
	if (startedAt === null || session.interferenceEndsAt === undefined) return rejected;
	const minimumEnd = Date.parse(timestamp) + INTERFERENCE_REWIND_MIN_REMAINING_MS;
	const { finalTransmissionReason: _, ...rest } = versioned;
	return accepted({
		...rest,
		phase: REWIND_TARGET_PHASE.FINAL_TRANSMISSION,
		interferenceStartedAt: startedAt,
		interferenceEndsAt: new Date(Math.max(Date.parse(session.interferenceEndsAt), minimumEnd)).toISOString(),
		finalTransmissionRewoundAt: timestamp,
	}, teams);
}

function accepted(session: GameSessionState, teams: readonly TeamState[]): GameActionPlan {
	return { response: { ok: true, stateVersion: session.stateVersion }, session, teams, events: [], changed: true };
}
