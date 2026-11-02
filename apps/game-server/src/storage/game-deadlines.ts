import { INTERFERENCE_SYNC_KEY, type PendingInterferenceSync } from "./processed-requests";
import type { GameActionEvent } from "../domain/game-actions";
import type { GameSessionState, TeamState } from "../domain/game-state";
import { TEAM_IDS } from "../domain/ids";
import { interferenceDeadline, planInterferenceTimeout } from "../domain/final-transmission";
import { planStopWaveCompletion } from "../domain/stop-wave";

/**
 * Apply due game deadlines (the interference time limit, then the stop-wave end) and restore the
 * earliest persisted game/connection deadline atomically.
 */
export async function reconcileGameDeadlines(
	storage: DurableObjectStorage,
	helloDeadlines: readonly number[],
	timestamp = new Date().toISOString(),
): Promise<readonly GameActionEvent[]> {
	return storage.transaction(async (transaction) => {
		let session = await transaction.get<GameSessionState>("game_session_state");
		let events: readonly GameActionEvent[] = [];
		const timeout = session === undefined ? null : planInterferenceTimeout(session, timestamp);
		if (timeout !== null) {
			session = timeout.session;
			await transaction.put("game_session_state", session);
			events = timeout.events;
		}
		if (session?.stopWaveEffectEndsAt !== undefined && session.gameClearedAt === undefined) {
			const teams = await Promise.all(TEAM_IDS.map((teamId) => transaction.get<TeamState>(`team_state:${teamId}`)));
			const completion = planStopWaveCompletion(session, teams.filter((team): team is TeamState => team !== undefined), timestamp);
			if (completion !== null) {
				session = completion.session;
				await transaction.put("game_session_state", session);
				for (const team of completion.teams) await transaction.put(`team_state:${team.teamId}`, team);
				events = [...events, ...completion.events];
			}
		}
		const deadlines = [...helloDeadlines];
		// Read the recovery record in the same transaction that sets the one DO alarm, so a
		// concurrent interference commit cannot have its newly armed alarm overwritten.
		const pendingInterference = await transaction.get<PendingInterferenceSync>(INTERFERENCE_SYNC_KEY);
		if (pendingInterference !== undefined) deadlines.push(pendingInterference.nextAttemptAt);
		const timeLimit = session === undefined ? null : interferenceDeadline(session);
		if (timeLimit !== null) deadlines.push(timeLimit);
		if (session?.status === "ACTIVE" && session.phase === "FINAL_TRANSMISSION"
			&& session.gameClearedAt === undefined && session.stopWaveEffectEndsAt !== undefined) {
			deadlines.push(Date.parse(session.stopWaveEffectEndsAt));
		}
		const next = deadlines.length === 0 ? null : Math.min(...deadlines);
		const existing = await transaction.getAlarm();
		if (next !== null && next !== existing) await transaction.setAlarm(next);
		else if (next === null && existing !== null) await transaction.deleteAlarm();
		return events;
	});
}
