// This entry point is used ONLY by tests/wrangler.jsonc, never by production src/index.ts.
export { GameState } from "./game-state-fixture";
import { createWorker } from "../src/worker";
import { isId, isTeamId } from "../src/domain/ids";
import type { WebSessionVerifier } from "../src/auth/identity";
import type { RuntimeEnv } from "../src/env";

const verifyFixtureSession: WebSessionVerifier = async ({ role, token }) => {
	const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
	if (role === "STAFF_WEB" && token === "fixture-staff") {
		return { ok: true, identity: { role, staffSessionId: "fixture-staff-session", expiresAt } };
	}
	const [prefix, sessionId, teamId] = token.split(":");
	if (role === "PARTICIPANT_WEB" && prefix === "fixture-participant" && isId(sessionId) && isTeamId(teamId)) {
		return { ok: true, identity: { role, participantAccessId: `fixture-${teamId}`, sessionId, teamId, expiresAt } };
	}
	return { ok: false, reason: "UNAUTHENTICATED" };
};

const worker = createWorker(verifyFixtureSession);
export default {
	async fetch(request: Request, env: RuntimeEnv & { TEST_SIGNAL_TOKEN: string }): Promise<Response> {
		const url = new URL(request.url);
		const startMatch = /^\/_test\/sessions\/([^/]+)\/interference\/start$/.exec(url.pathname);
		const clearMatch = /^\/_test\/sessions\/([^/]+)\/teams\/A\/interference\/clear$/.exec(url.pathname);
		const match = startMatch ?? clearMatch;
		if (request.method !== "POST" || match === null) return worker.fetch(request, env);
		if (!env.TEST_SIGNAL_TOKEN || request.headers.get("X-Test-Signal-Token") !== env.TEST_SIGNAL_TOKEN) {
			return new Response("Invalid test token", { status: 401 });
		}
		const sessionId = match[1];
		if (!isId(sessionId)) return new Response("Invalid sessionId", { status: 400 });
		const internalPath = startMatch === null
			? "/internal/test/interference/clear"
			: "/internal/test/interference/start";
		const internal = new URL(`${internalPath}?sessionId=${encodeURIComponent(sessionId)}`, url);
		return env.GAME_STATE.getByName(sessionId).fetch(new Request(internal, { method: "POST" }));
	},
};
