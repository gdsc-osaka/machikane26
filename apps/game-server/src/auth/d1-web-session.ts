import type { RuntimeEnv } from "../env";
import { verifyParticipantAccess } from "../storage/participant-access";
import type { WebSessionVerifier } from "./identity";

/**
 * Production verifier. Participant Cookies are checked against D1 `participant_accesses`.
 * Staff login is implemented separately; until it is connected, Staff Cookies fail closed (503).
 */
export function d1WebSessionVerifier(env: RuntimeEnv): WebSessionVerifier {
	return async ({ role, token }) => {
		if (role === "PARTICIPANT_WEB") return verifyParticipantAccess(env.game_server_db, token);
		return { ok: false, reason: "UNAVAILABLE" };
	};
}
