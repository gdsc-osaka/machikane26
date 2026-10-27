import type { TeamId } from "../domain/ids";

// D1 `game_events`: an audit log for investigating trouble, never used to restore state
// (database-design 4.6). Answers, inputs that may equal the answer, credentials and Cookies are
// never written to `payload`.

export interface AuditEntry {
	readonly kind: "REQUEST" | "EVENT";
	readonly type: string;
	readonly teamId: TeamId | null;
	readonly requestId?: string;
	readonly stateVersion?: number;
	readonly outcome?: "APPLIED" | "REJECTED" | "INCORRECT" | "NOOP";
	readonly errorCode?: string;
	/** Sanitised summary only, e.g. `{ correct: false }`. */
	readonly payload?: Record<string, boolean | number | string | null>;
}

/**
 * Best effort: a failed write is reported to the Workers log and does not roll back the game
 * progress already saved in the Durable Object (database-design 6.1).
 */
export async function recordAudit(db: D1Database, sessionId: string, entries: readonly AuditEntry[], occurredAt: string): Promise<void> {
	if (entries.length === 0) return;
	try {
		await db.batch(entries.map((entry) => db.prepare(
			`INSERT INTO game_events
			(event_id, session_id, team_id, kind, type, request_id, state_version, outcome, error_code, payload, occurred_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		).bind(
			crypto.randomUUID(), sessionId, entry.teamId, entry.kind, entry.type, entry.requestId ?? null,
			entry.stateVersion ?? null, entry.outcome ?? null, entry.errorCode ?? null,
			entry.payload === undefined ? null : JSON.stringify(entry.payload), occurredAt,
		)));
	} catch {
		console.error("Could not write the audit log (game_events)", { sessionId, types: entries.map((entry) => entry.type) });
	}
}
