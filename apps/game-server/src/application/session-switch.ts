import { createInitialGameSessionState, finishGameSession, type GameSessionState } from "../domain/game-state";

const SESSION_STATE_KEY = "game_session_state";

/**
 * End the previous session as part of a persisted device switch. Replaying this operation is safe:
 * an already-finished session is returned unchanged and the clear marker is never fabricated.
 */
export async function finishPreviousSessionForSwitch(
	storage: DurableObjectStorage,
	sessionId: string,
	timestamp: string,
): Promise<GameSessionState> {
	return storage.transaction(async (transaction) => {
		const stored = await transaction.get<GameSessionState>(SESSION_STATE_KEY);
		const current = stored ?? createInitialGameSessionState(sessionId, timestamp);
		if (current.sessionId !== sessionId) throw new Error("Durable Object sessionId does not match the requested session");

		const finished = finishGameSession(current, timestamp);
		if (finished !== current) await transaction.put(SESSION_STATE_KEY, finished);
		return finished;
	});
}
