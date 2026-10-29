import type { RuntimeEnv } from "../env";
import { verifyParticipantAccess } from "../storage/participant-access";
import { verifyStaffSession } from "../storage/staff-session";
import type { WebSessionVerifier } from "./identity";

/**
 * Production verifier. Participant Cookies are checked against D1 `participant_accesses`,
 * Staff Cookies against `staff_sessions`. Both are issued by the handlers in `src/http`.
 */
export function d1WebSessionVerifier(env: RuntimeEnv): WebSessionVerifier {
	return async ({ role, token }) => {
		if (role === "PARTICIPANT_WEB") return verifyParticipantAccess(env.game_server_db, token);
		if (role === "STAFF_WEB") return verifyStaffSession(env.game_server_db, token);
		// role が増えたときに、黙ってスタッフの検証へ流さない
		return { ok: false, reason: "UNAVAILABLE" };
	};
}
