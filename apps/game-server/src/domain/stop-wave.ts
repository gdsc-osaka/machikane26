import type { GameActionPlan } from "./game-actions";
import { createInitialTeamState, type GameSessionState, type TeamState } from "./game-state";
import { TEAM_IDS } from "./ids";

export interface StopWaveTiming {
	startDelayMs: number;
	durationMs: number;
}

/** Staff/operator authorization and the session identity are checked by planGameAction. */
export function planStopWaveStart(
	session: GameSessionState,
	teams: readonly TeamState[],
	timestamp: string,
	timing: StopWaveTiming,
): GameActionPlan {
	const unchanged = { session, teams, events: [], changed: false } as const;
	// An already reserved effect always retains its original schedule, including after completion.
	if (session.stopWaveEffectStartedAt !== undefined && session.stopWaveEffectEndsAt !== undefined) {
		return { ...unchanged, response: { ok: true, stateVersion: session.stateVersion, stopWave: {
			startedAt: session.stopWaveEffectStartedAt, endsAt: session.stopWaveEffectEndsAt,
		} } };
	}
	if (session.phase !== "FINAL_TRANSMISSION" || session.gameClearedAt !== undefined) {
		return { ...unchanged, response: { ok: false, stateVersion: session.stateVersion, code: "INVALID_STATE" } };
	}
	const startedAt = new Date(Date.parse(timestamp) + timing.startDelayMs).toISOString();
	const endsAt = new Date(Date.parse(startedAt) + timing.durationMs).toISOString();
	const next: GameSessionState = {
		...session, stateVersion: session.stateVersion + 1, updatedAt: timestamp,
		stopWaveEffectStartedAt: startedAt, stopWaveEffectEndsAt: endsAt,
	};
	return {
		session: next, teams, changed: true,
		response: { ok: true, stateVersion: next.stateVersion, stopWave: { startedAt, endsAt } },
		events: [{ kind: "stopWaveEffectStarted", sessionId: session.sessionId,
			stateVersion: next.stateVersion, occurredAt: timestamp, startedAt, endsAt }],
	};
}

/** Logical completion is at the persisted endsAt, even if the Alarm runs late. */
export function planStopWaveCompletion(
	session: GameSessionState,
	teams: readonly TeamState[],
	timestamp: string,
): GameActionPlan | null {
	const endsAt = session.stopWaveEffectEndsAt;
	if (session.status !== "ACTIVE" || session.phase !== "FINAL_TRANSMISSION"
		|| session.gameClearedAt !== undefined || endsAt === undefined || Date.parse(timestamp) < Date.parse(endsAt)) return null;
	const next: GameSessionState = {
		...session, phase: "FINISHED", gameClearedAt: endsAt,
		stateVersion: session.stateVersion + 1, updatedAt: timestamp,
	};
	return {
		session: next, changed: true, response: { ok: true, stateVersion: next.stateVersion },
		teams: TEAM_IDS.map((teamId) => {
			const team = teams.find((entry) => entry.teamId === teamId) ?? createInitialTeamState(teamId, session.updatedAt);
			return { ...team, result: "CLEARED", updatedAt: timestamp };
		}),
		events: [{ kind: "gameCleared", sessionId: session.sessionId, stateVersion: next.stateVersion,
			occurredAt: timestamp, clearedAt: endsAt }],
	};
}
