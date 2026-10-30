import { sha256Hex } from "../auth/tokens";
import type { GameState } from "../durable-objects/game-state";
import type { RuntimeEnv } from "../env";
import { findGamePuzzleConfig } from "../storage/puzzle";
import { createSessionRecords, markSessionPrepared } from "../storage/sessions";

/** Resume the same D1 records and GameState after any intermediate failure. */
export async function prepareGameSession(env: RuntimeEnv, requestId: string) {
	if (await findGamePuzzleConfig(env.game_server_db) === null) return { ok: false as const, code: "PUZZLE_CONFIG_MISSING" as const };
	const records = await createSessionRecords(env.game_server_db, requestId, await sha256Hex("session-preparation-v2"));
	if (!records.ok) return { ok: false as const, code: "CONFLICT" as const };
	if (records.status !== "PREPARED") {
		await (env.GAME_STATE.getByName(records.sessionId) as unknown as DurableObjectStub<GameState>).prepareSession(records.sessionId);
		await markSessionPrepared(env.game_server_db, records.sessionId);
	}
	return { ok: true as const, requestId, sessionId: records.sessionId, status: "PREPARED" as const, created: records.created };
}
