import type { GameActionEvent } from "../domain/game-actions";
import type { GameSessionState, TeamState } from "../domain/game-state";
import { TEAM_IDS } from "../domain/ids";
import { planStopWaveCompletion } from "../domain/stop-wave";

/**
 * Apply the due stop-wave end and restore the earliest persisted game/connection deadline atomically.
 * The interference time limit is not a deadline here: reaching zero never moves the session to
 * FINAL_TRANSMISSION, Staff does that with the stop-wave button operation.
 */
export async function reconcileGameDeadlines(
	storage: DurableObjectStorage,
	helloDeadlines: readonly number[],
	timestamp = new Date().toISOString(),
): Promise<readonly GameActionEvent[]> {
	return storage.transaction(async (transaction) => {
		let session = await transaction.get<GameSessionState>("game_session_state");
		let events: readonly GameActionEvent[] = [];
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
