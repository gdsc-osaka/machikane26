import { isIdentityExpired, type ClientRole } from "../auth/identity";
import type { ConnectionAttachment } from "../websocket/connection";
import type { ClientMessage, ErrorCode, WebSocketMessage } from "./transport";

// Direction/roles come from message-catalog.md, not JSON's self-declared role.
export const CLIENT_ROLES = {
	CLIENT_HELLO: ["AR", "HARDWARE"],
	STATE_SYNC_REQUESTED: ["PARTICIPANT_WEB", "STAFF_WEB", "AR", "HARDWARE"],
	OBSERVATION_SUBMITTED: ["PARTICIPANT_WEB"],
	INTERFERENCE_START_REQUESTED: ["STAFF_WEB"],
	INTERFERENCE_SETTINGS_SUBMITTED: ["PARTICIPANT_WEB"],
	INTERFERENCE_REMOVAL_PRESENTED: ["AR"],
	FINAL_PUZZLE_COMPLETED: ["AR"],
	FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED: ["STAFF_WEB"],
	OBSERVATION_OVERRIDE_REQUESTED: ["STAFF_WEB"],
	INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED: ["STAFF_WEB"],
	INTERFERENCE_CLEAR_OVERRIDE_REQUESTED: ["STAFF_WEB"],
	COORDINATES_OVERRIDE_REQUESTED: ["STAFF_WEB"],
	TEAM_READY_OVERRIDE_REQUESTED: ["STAFF_WEB"],
	TEAM_RESET_REQUESTED: ["STAFF_WEB"],
	COORDINATES_SUBMITTED: ["PARTICIPANT_WEB"],
	FINAL_TRANSMISSION_REQUESTED: ["STAFF_WEB"],
	STOP_WAVE_EFFECT_REQUESTED: ["STAFF_WEB"],
} as const satisfies Record<ClientMessage["type"], readonly ClientRole[]>;

export function authorizeMessage(message: WebSocketMessage, attachment: ConnectionAttachment, now = Date.now()): ErrorCode | null {
	const identity = attachment.identity;
	if (identity === null) return message.type === "CLIENT_HELLO" ? null : "UNAUTHENTICATED";
	if (isIdentityExpired(identity, now)) return "UNAUTHENTICATED";
	if (message.type === "CLIENT_HELLO") return identity.role === "AR" || identity.role === "HARDWARE" ? "INVALID_STATE" : "FORBIDDEN";
	const roles: readonly ClientRole[] | undefined = Object.hasOwn(CLIENT_ROLES, message.type)
		? CLIENT_ROLES[message.type as ClientMessage["type"]] : undefined;
	if (!roles?.includes(identity.role)) return "FORBIDDEN";
	if (identity.role === "HARDWARE" || (identity.role === "AR" && identity.assignment === null)) {
		return message.type === "STATE_SYNC_REQUESTED" && message.sessionId === null && message.teamId === null ? null : "FORBIDDEN";
	}
	const sessionId = identity.role === "PARTICIPANT_WEB" ? identity.sessionId
		: identity.role === "AR" ? identity.assignment!.sessionId : attachment.sessionId;
	if (sessionId !== attachment.sessionId || message.sessionId !== sessionId) return "FORBIDDEN";
	if (identity.role === "PARTICIPANT_WEB" && message.teamId !== identity.teamId) return "FORBIDDEN";
	if (identity.role === "AR" && message.teamId !== identity.assignment!.teamId) return "FORBIDDEN";
	if (identity.role === "STAFF_WEB" && message.teamId !== null) return "FORBIDDEN";
	return null;
}
