import { INTERFERENCE_DEADLINE_MAX_ADJUST_SEC, INTERFERENCE_DURATION_MS } from "../config/game";
import type { GameActionEvent, GameActionPlan } from "./game-actions";
import type { FinalTransmissionReason, GameSessionState, TeamState } from "./game-state";
import { TEAM_IDS, type TeamId } from "./ids";

/**
 * Move INTERFERENCE to FINAL_TRANSMISSION. Shared by the Staff/operator request, the time limit and
 * every team becoming READY, so whichever commits first wins and the others are no-ops.
 * Staff/operator authorization and the session identity are checked by planGameAction.
 */
export function planFinalTransmissionStart(
	session: GameSessionState,
	teams: readonly TeamState[],
	timestamp: string,
	reason: FinalTransmissionReason = "STAFF",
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

/**
 * Once every judged team has entered its coordinates (ready), show the stop-wave button without
 * waiting for Staff. Teams that never joined through the QR do not hold the session back; when nobody
 * joined (an integration run driven by Staff), all four teams are judged, as for the all-teams dim.
 * Staff can still move on earlier with the normal request. After Staff moved FINAL_TRANSMISSION back,
 * the READY teams are still READY, so this stays off and Staff decides. Returns null when there is
 * nothing to do.
 */
export function planAllTeamsReady(
	session: GameSessionState,
	teams: readonly TeamState[],
	participatingTeamIds: readonly TeamId[],
	timestamp: string,
): { session: GameSessionState; events: readonly GameActionEvent[] } | null {
	if (session.status !== "ACTIVE" || session.phase !== "INTERFERENCE") return null;
	if (session.finalTransmissionRewoundAt !== undefined) return null;
	const judged = participatingTeamIds.length > 0 ? participatingTeamIds : TEAM_IDS;
	if (!judged.every((teamId) => teams.some((team) => team.teamId === teamId && team.ready))) return null;
	const plan = planFinalTransmissionStart(session, teams, timestamp, "ALL_READY");
	return plan.changed ? { session: plan.session, events: plan.events } : null;
}

/** The Alarm time for the time limit, or null when it can no longer move the session. */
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
 * interferenceEndsAt stays the only clock: Participant screens, NOVA and the timeout Alarm all read
 * it. Accepted only while the limit can still move the session (ACTIVE / INTERFERENCE, not yet
 * passed). A shortening that would land in the past ends the limit now, so the next deadline
 * reconciliation moves every team to FINAL_TRANSMISSION as a normal TIMEOUT.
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
