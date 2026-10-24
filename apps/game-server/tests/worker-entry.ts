// This entry point is used ONLY by tests/wrangler.jsonc, never by production src/index.ts.
export { GameState } from "./game-state-fixture";
import { createWorker } from "../src/worker";
import { d1WebSessionVerifier } from "../src/auth/d1-web-session";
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

// Fixture Cookies first; otherwise a real Cookie from the QR join (local D1), so the
// Participant Web can be driven against this server while the fixture sets the phase.
const verifyFixtureOrD1 = (env: RuntimeEnv): WebSessionVerifier => async (credential) => {
	const fixture = await verifyFixtureSession(credential);
	return fixture.ok ? fixture : d1WebSessionVerifier(env)(credential);
};

export default {
	async fetch(request: Request, env: RuntimeEnv & { TEST_SIGNAL_TOKEN: string }): Promise<Response> {
		const url = new URL(request.url);
		const match = /^\/_test\/sessions\/([^/]+)\/(interference\/start|state)$/.exec(url.pathname);
		if (request.method !== "POST" || match === null) return createWorker(verifyFixtureOrD1(env)).fetch(request, env);
		if (!env.TEST_SIGNAL_TOKEN || request.headers.get("X-Test-Signal-Token") !== env.TEST_SIGNAL_TOKEN) {
			return new Response("Invalid test token", { status: 401 });
		}
		const sessionId = match[1];
		if (!isId(sessionId)) return new Response("Invalid sessionId", { status: 400 });
		const internal = new URL(`/internal/test/${match[2]}?sessionId=${encodeURIComponent(sessionId)}`, url);
		return env.GAME_STATE.getByName(sessionId).fetch(new Request(internal, { method: "POST", body: await request.text() }));
	},
};
