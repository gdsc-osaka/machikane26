import { isIdentityExpired, type AuthenticatedIdentity, type ClientRole } from "../auth/identity";
import type { ConnectionAttachment } from "../websocket/connection";
import { isDeviceControlMessage, type ClientMessage, type ErrorCode, type WebSocketMessage } from "./transport";

// Direction/roles come from message-catalog.md, not JSON's self-declared role.
export const CLIENT_ROLES = {
	CLIENT_HELLO: ["AR", "HARDWARE"],
	AR_SESSION_SWITCH_STATUS: ["AR"],
	AR_TEAM_CLAIM_REQUESTED: ["AR"],
	STATE_SYNC_REQUESTED: ["PARTICIPANT_WEB", "STAFF_WEB", "AR", "HARDWARE"],
	TIME_SYNC_REQUEST: ["PARTICIPANT_WEB", "STAFF_WEB", "AR", "HARDWARE"],
	OBSERVATION_SUBMITTED: ["PARTICIPANT_WEB"],
	INTERFERENCE_START_REQUESTED: ["STAFF_WEB"],
	GAME_START_REQUESTED: ["STAFF_WEB"],
	ANALYSIS_START_REQUESTED: ["STAFF_WEB"],
	PHASE_REWIND_REQUESTED: ["STAFF_WEB"],
	INTERFERENCE_SETTINGS_SUBMITTED: ["PARTICIPANT_WEB"],
	INTERFERENCE_REMOVAL_PRESENTED: ["AR"],
	FINAL_PUZZLE_COMPLETED: ["AR"],
	FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED: ["STAFF_WEB"],
	OBSERVATION_OVERRIDE_REQUESTED: ["STAFF_WEB"],
	INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED: ["STAFF_WEB"],
	INTERFERENCE_CLEAR_OVERRIDE_REQUESTED: ["STAFF_WEB"],
	INTERFERENCE_DEADLINE_ADJUST_REQUESTED: ["STAFF_WEB"],
	COORDINATES_OVERRIDE_REQUESTED: ["STAFF_WEB"],
	TEAM_READY_OVERRIDE_REQUESTED: ["STAFF_WEB"],
	TEAM_RESET_REQUESTED: ["STAFF_WEB"],
	COORDINATES_SUBMITTED: ["PARTICIPANT_WEB"],
	FINAL_TRANSMISSION_REQUESTED: ["STAFF_WEB"],
	STOP_WAVE_EFFECT_REQUESTED: ["STAFF_WEB"],
	PARTICIPANT_JOIN_QR_REQUESTED: ["STAFF_WEB"],
} as const satisfies Record<ClientMessage["type"], readonly ClientRole[]>;

export function authorizeMessage(message: WebSocketMessage, attachment: ConnectionAttachment, now = Date.now()): ErrorCode | null {
	const identity = attachment.identity;
	if (identity === null) return message.type === "CLIENT_HELLO" ? null : "UNAUTHENTICATED";
	if (isIdentityExpired(identity, now)) return "UNAUTHENTICATED";
	// This authorizer is for the existing game connection, never device control.
	if (isDeviceControlMessage(message)) return "FORBIDDEN";
	if (message.type === "CLIENT_HELLO") return identity.role === "AR" || identity.role === "HARDWARE" ? "INVALID_STATE" : "FORBIDDEN";
	const roles: readonly ClientRole[] | undefined = Object.hasOwn(CLIENT_ROLES, message.type)
		? CLIENT_ROLES[message.type as ClientMessage["type"]] : undefined;
	if (!roles?.includes(identity.role)) return "FORBIDDEN";
	// A clock sample belongs to the connection, not to a session or team; the schema requires null for both.
	if (message.type === "TIME_SYNC_REQUEST") return null;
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

/** Identity/direction checks only. The management handler must verify the saved
 * switch/version, actual game connection and QR issue before accepting a report. */
export function authorizeDeviceControlMessage(
	message: WebSocketMessage,
	identity: AuthenticatedIdentity | null,
	now = Date.now(),
): ErrorCode | null {
	if (message.sessionId !== null || message.teamId !== null) return "FORBIDDEN";
	if (identity === null) {
		if (message.type !== "CLIENT_HELLO") return "UNAUTHENTICATED";
		return message.payload.role === "AR" ? null : "FORBIDDEN";
	}
	if (isIdentityExpired(identity, now)) return "UNAUTHENTICATED";
	if (identity.role !== "AR") return "FORBIDDEN";
	if (message.type === "CLIENT_HELLO") return "INVALID_STATE";
	return message.type === "AR_SESSION_SWITCH_STATUS" || message.type === "AR_TEAM_CLAIM_REQUESTED" ? null : "FORBIDDEN";
}
