import type { RuntimeEnv } from "../env";
import { findAfterStoryAvailableUntil } from "../storage/game-sessions";
import { authenticateParticipantRequest } from "./participant-session";

export const PARTICIPANT_AFTER_STORY_PATH = "/api/auth/participant/after-story";

function json(body: unknown, status: number): Response {
	return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

/** Authorize against the Cookie's own session, including a cleared session ended by Staff. */
export async function handleParticipantAfterStory(request: Request, env: RuntimeEnv): Promise<Response> {
	if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET", "Cache-Control": "no-store" } });
	try {
		const authenticated = await authenticateParticipantRequest(request, env);
		if (!authenticated.ok) return json({ error: authenticated.reason }, authenticated.reason === "UNAVAILABLE" ? 503 : 401);
		const { identity } = authenticated;
		const [state, configuredUntil] = await Promise.all([
			env.GAME_STATE.getByName(identity.sessionId).getState(),
			findAfterStoryAvailableUntil(env.game_server_db, identity.sessionId),
		]);
		if (configuredUntil === null) return json({ error: "UNAVAILABLE" }, 503);
		const until = Math.min(Date.parse(configuredUntil), Date.parse(identity.expiresAt));
		if (!Number.isFinite(until)) return json({ error: "UNAVAILABLE" }, 503);
		if (until <= Date.now()) return json({ error: "EXPIRED" }, 401);
		if (state === null || (!state.gameClearedAt && state.phase !== "FINISHED")) {
			return json({ error: "NOT_CLEARED", teamId: identity.teamId }, 403);
		}
		return json({ afterStoryAvailableUntil: new Date(until).toISOString() }, 200);
	} catch {
		console.error("Could not verify Participant after-story access");
		return json({ error: "UNAVAILABLE" }, 503);
	}
}
