import {
	identityTeamId, isAuthenticatedIdentity, isIdentityExpired, isRecord,
	type AuthenticatedIdentity, type ClientRole,
} from "../auth/identity";
import { isId, isTeamId, type TeamId } from "../domain/ids";
import type { AuthenticatedWebConnection } from "../auth/web-session";

// This header is written only by the Worker before calling its private DO binding.
export const INTERNAL_WEB_CONNECTION_HEADER = "x-machikane-web-connection";

/**
 * Close code for a Participant socket replaced by a newer connection with the same Cookie
 * (protocol-design 3.2). The closed client must not reconnect automatically.
 */
export const REPLACED_CONNECTION_CLOSE_CODE = 4000;

/**
 * Close code for a Participant socket whose Access was revoked by a later QR join for the team.
 * Reconnecting with that Cookie fails (401), so the client asks for the QR again instead.
 */
export const REVOKED_ACCESS_CLOSE_CODE = 4001;

/**
 * Close code for an AR game socket whose session assignment was switched (docs/qr-session-ar-spec.md 6.1).
 * Same value as REVOKED_ACCESS_CLOSE_CODE: that one is sent only to Participant sockets and this one
 * only to AR sockets, and the AR app (#35) already waits for its new assignment on 4001.
 */
export const ASSIGNMENT_CHANGED_CLOSE_CODE = 4001;

/**
 * A registered AR device's game connection: the D1 assignment it was admitted with, and an ID for
 * this socket so the DeviceManager can tell a reconnect from the old socket's late close.
 */
export interface DeviceConnection {
	readonly credentialHash: string;
	readonly assignmentVersion: number;
	readonly switchId: string;
	readonly connectionId: string;
}

export interface ConnectionAttachment {
	readonly sessionId: string;
	readonly requestedTeamId: TeamId | null;
	readonly identity: AuthenticatedIdentity | null;
	readonly helloDeadline?: number;
	/** Set only for a registered AR device (not the shared test token). */
	readonly device?: DeviceConnection;
}

export function readWebConnection(request: Request): AuthenticatedWebConnection | null {
	const raw = request.headers.get(INTERNAL_WEB_CONNECTION_HEADER);
	if (raw === null) return null;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!isRecord(parsed) || !isId(parsed.sessionId) || !isAuthenticatedIdentity(parsed.identity)) return null;
		const identity = parsed.identity;
		if (identity.role !== "STAFF_WEB" && identity.role !== "PARTICIPANT_WEB") return null;
		if (identity.role === "PARTICIPANT_WEB" && identity.sessionId !== parsed.sessionId) return null;
		return { sessionId: parsed.sessionId, identity };
	} catch {
		return null;
	}
}

export function requestForDurableObject(request: Request, connection?: AuthenticatedWebConnection): Request {
	const headers = new Headers(request.headers);
	headers.delete(INTERNAL_WEB_CONNECTION_HEADER);
	headers.delete("Cookie");
	if (connection !== undefined) headers.set(INTERNAL_WEB_CONNECTION_HEADER, JSON.stringify(connection));
	return new Request(request, { headers });
}

export function getAttachment(socket: WebSocket): ConnectionAttachment | null {
	let attachment: unknown;
	try { attachment = socket.deserializeAttachment(); }
	catch { return null; }
	if (!isRecord(attachment) || !isId(attachment.sessionId)) return null;
	if (attachment.requestedTeamId !== null && !isTeamId(attachment.requestedTeamId)) return null;
	if (attachment.identity !== null && !isAuthenticatedIdentity(attachment.identity)) return null;
	if (attachment.helloDeadline !== undefined && (typeof attachment.helloDeadline !== "number" || !Number.isFinite(attachment.helloDeadline))) return null;
	if (attachment.device !== undefined && !isDeviceConnection(attachment.device)) return null;
	return attachment as unknown as ConnectionAttachment;
}

function isDeviceConnection(value: unknown): value is DeviceConnection {
	return isRecord(value) && Number.isInteger(value.assignmentVersion) && (value.assignmentVersion as number) >= 1
		&& isId(value.switchId) && isId(value.connectionId)
		&& typeof value.credentialHash === "string" && /^[0-9a-f]{64}$/.test(value.credentialHash);
}

export function helloExpired(attachment: ConnectionAttachment, now = Date.now()): boolean {
	return attachment.identity === null && (attachment.helloDeadline === undefined || now >= attachment.helloDeadline);
}

export function receivesSessionEvent(
	attachment: ConnectionAttachment,
	sessionId: string,
	roles: readonly ClientRole[],
	now = Date.now(),
): boolean {
	const identity = attachment.identity;
	if (identity === null || isIdentityExpired(identity, now) || !roles.includes(identity.role)) return false;
	if (attachment.sessionId !== sessionId) return false;
	if (identity.role === "AR") return identity.assignment?.sessionId === sessionId;
	return identity.role !== "PARTICIPANT_WEB" || identity.sessionId === sessionId;
}

export function receivesTeamEvent(
	attachment: ConnectionAttachment,
	sessionId: string,
	teamId: TeamId,
	roles: readonly ClientRole[],
	now = Date.now(),
): boolean {
	return receivesSessionEvent(attachment, sessionId, roles, now) && identityTeamId(attachment.identity) === teamId;
}
