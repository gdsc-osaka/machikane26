// D1 `game_sessions`: the static facts of a session (database-design 4.1).

/** Until when the participants of this session may read the after-story. null if the session is not in D1. */
export async function findAfterStoryAvailableUntil(db: D1Database, sessionId: string): Promise<string | null> {
	const row = await db.prepare("SELECT after_story_available_until FROM game_sessions WHERE session_id = ?")
		.bind(sessionId).first<{ after_story_available_until: string }>();
	if (row === null || !Number.isFinite(Date.parse(row.after_story_available_until))) return null;
	return new Date(Date.parse(row.after_story_available_until)).toISOString();
}
