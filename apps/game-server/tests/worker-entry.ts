// This entry point is used ONLY by tests/wrangler.jsonc, never by production src/index.ts.
export { GameState } from "../src/durable-objects/game-state";
import { createWorker } from "../src/worker";
import { isId, isTeamId } from "../src/domain/ids";
import type { WebSessionVerifier } from "../src/auth/identity";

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

export default createWorker(verifyFixtureSession);
