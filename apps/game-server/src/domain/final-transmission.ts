import type { GameActionEvent, GameActionPlan } from "./game-actions";
import type { GameSessionState, TeamState } from "./game-state";

/**
 * Move INTERFERENCE to FINAL_TRANSMISSION. Shared by the Staff/operator request and the time limit,
 * so whichever commits first wins and the other is a no-op. Staff/operator authorization and the
 * session identity are checked by planGameAction.
 */
export function planFinalTransmissionStart(
	session: GameSessionState,
	teams: readonly TeamState[],
	timestamp: string,
	reason: "STAFF" | "TIMEOUT" = "STAFF",
): GameActionPlan {
	const unchanged = { session, teams, events: [], changed: false } as const;
	if (session.status !== "ACTIVE" || session.gameClearedAt !== undefined) {
		return { ...unchanged, response: { ok: false, stateVersion: session.stateVersion, code: "INVALID_STATE" } };
	}
	if (session.phase === "FINAL_TRANSMISSION") return { ...unchanged, response: { ok: true, stateVersion: session.stateVersion } };
	if (session.phase !== "INTERFERENCE") {
		return { ...unchanged, response: { ok: false, stateVersion: session.stateVersion, code: "INVALID_STATE" } };
	}
	const next: GameSessionState = {
		...session, phase: "FINAL_TRANSMISSION", finalTransmissionReason: reason,
		stateVersion: session.stateVersion + 1, updatedAt: timestamp,
	};
	return {
		session: next, teams, changed: true, response: { ok: true, stateVersion: next.stateVersion },
		events: [{ kind: "finalTransmissionStarted", sessionId: session.sessionId,
			stateVersion: next.stateVersion, occurredAt: timestamp }],
	};
}

/**
 * The persisted interferenceEndsAt is the only clock: when it has passed, every team moves to the
 * stop-wave transmission screen regardless of its progress or readiness, so team state is left as is.
 * It never starts the stop-wave effect or clears the game. Returns null when there is nothing to do.
 */
export function planInterferenceTimeout(
	session: GameSessionState,
	timestamp: string,
): { session: GameSessionState; events: readonly GameActionEvent[] } | null {
	const deadline = interferenceDeadline(session);
	if (deadline === null || Date.parse(timestamp) < deadline) return null;
	const plan = planFinalTransmissionStart(session, [], timestamp, "TIMEOUT");
	return plan.changed ? { session: plan.session, events: plan.events } : null;
}

/** The Alarm time for the time limit, or null when it can no longer move the session. */
export function interferenceDeadline(session: GameSessionState): number | null {
	if (session.status !== "ACTIVE" || session.phase !== "INTERFERENCE"
		|| session.gameClearedAt !== undefined || session.interferenceEndsAt === undefined) return null;
	return Date.parse(session.interferenceEndsAt);
}
