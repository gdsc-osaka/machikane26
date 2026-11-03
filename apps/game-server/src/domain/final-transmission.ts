import { INTERFERENCE_DEADLINE_MAX_ADJUST_SEC, INTERFERENCE_DURATION_MS } from "../config/game";
import type { GameActionPlan } from "./game-actions";
import type { GameSessionState, TeamState } from "./game-state";

/**
 * Move INTERFERENCE to FINAL_TRANSMISSION. Only the Staff/operator request starts it: the time limit
 * reaching zero never moves the session on its own. Staff/operator authorization and the session
 * identity are checked by planGameAction. The "TIMEOUT" reason is kept only for sessions saved
 * before the automatic transition was removed.
 */
export function planFinalTransmissionStart(
	session: GameSessionState,
	teams: readonly TeamState[],
	timestamp: string,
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
		...session, phase: "FINAL_TRANSMISSION", finalTransmissionReason: "STAFF",
		stateVersion: session.stateVersion + 1, updatedAt: timestamp,
	};
	return {
		session: next, teams, changed: true, response: { ok: true, stateVersion: next.stateVersion },
		events: [{ kind: "finalTransmissionStarted", sessionId: session.sessionId,
			stateVersion: next.stateVersion, occurredAt: timestamp }],
	};
}

/** The time limit while it can still be adjusted (ACTIVE / INTERFERENCE), or null. */
export function interferenceDeadline(session: GameSessionState): number | null {
	if (session.status !== "ACTIVE" || session.phase !== "INTERFERENCE"
		|| session.gameClearedAt !== undefined || session.interferenceEndsAt === undefined) return null;
	return Date.parse(session.interferenceEndsAt);
}

/**
 * When the time limit started counting. Sessions saved before interferenceStartedAt existed were
 * never adjusted, so their start is the deadline minus the fixed duration. Null before INTERFERENCE.
 */
export function interferenceStartedAt(session: GameSessionState): string | null {
	if (session.interferenceStartedAt !== undefined) return session.interferenceStartedAt;
	if (session.interferenceEndsAt === undefined) return null;
	return new Date(Date.parse(session.interferenceEndsAt) - INTERFERENCE_DURATION_MS).toISOString();
}

/**
 * Staff extends (deltaSec > 0) or shortens (deltaSec < 0) the time limit. The persisted
 * interferenceEndsAt stays the only clock: Participant screens and NOVA both read it. Accepted only
 * while the limit is still running (ACTIVE / INTERFERENCE, not yet passed). A shortening that would
 * land in the past ends the limit now. Reaching zero only stops the countdown; the session stays in
 * INTERFERENCE until Staff shows the stop-wave button.
 */
export function planInterferenceDeadlineAdjust(
	session: GameSessionState,
	teams: readonly TeamState[],
	deltaSec: number,
	timestamp: string,
): GameActionPlan {
	const now = Date.parse(timestamp);
	const deadline = interferenceDeadline(session);
	const startedAt = interferenceStartedAt(session);
	if (!Number.isInteger(deltaSec) || deltaSec === 0 || Math.abs(deltaSec) > INTERFERENCE_DEADLINE_MAX_ADJUST_SEC
		|| deadline === null || startedAt === null || deadline <= now) {
		return {
			response: { ok: false, stateVersion: session.stateVersion, code: "INVALID_STATE" },
			session, teams, events: [], changed: false,
		};
	}
	const endsAt = new Date(Math.max(now, deadline + deltaSec * 1000)).toISOString();
	const next: GameSessionState = {
		...session, interferenceStartedAt: startedAt, interferenceEndsAt: endsAt,
		stateVersion: session.stateVersion + 1, updatedAt: timestamp,
	};
	return {
		session: next, teams, events: [], changed: true,
		response: { ok: true, stateVersion: next.stateVersion, interference: { startedAt, endsAt } },
	};
}
