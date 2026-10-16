import { isId, isTeamId, type TeamId } from "../domain/ids";

export interface ParticipantIdentity {
	readonly role: "PARTICIPANT_WEB";
	readonly participantAccessId: string;
	readonly sessionId: string;
	readonly teamId: TeamId;
	readonly expiresAt: string;
}

export interface StaffIdentity {
	readonly role: "STAFF_WEB";
	readonly staffSessionId: string;
	readonly expiresAt: string;
}

export interface ArIdentity {
	readonly role: "AR";
	readonly clientId: string;
	readonly assignment: { readonly sessionId: string; readonly teamId: TeamId } | null;
	readonly expiresAt: null;
}

export interface HardwareIdentity {
	readonly role: "HARDWARE";
	readonly clientId: string;
	readonly expiresAt: null;
}

export type WebIdentity = ParticipantIdentity | StaffIdentity;
export type DeviceIdentity = ArIdentity | HardwareIdentity;
export type AuthenticatedIdentity = WebIdentity | DeviceIdentity;
export type ClientRole = AuthenticatedIdentity["role"];
export type WebRole = WebIdentity["role"];

export type AuthenticationFailure = "UNAUTHENTICATED" | "EXPIRED" | "REVOKED" | "FORBIDDEN" | "UNAVAILABLE";
export type AuthenticationResult<T extends AuthenticatedIdentity = AuthenticatedIdentity> =
	| { readonly ok: true; readonly identity: T }
	| { readonly ok: false; readonly reason: AuthenticationFailure };

/** The Web BE supplies this function; it must check the server-side session record. */
export type WebSessionVerifier = (credential: {
	readonly role: WebRole;
	readonly token: string;
}) => Promise<AuthenticationResult<WebIdentity>>;

// Fail closed until the Web BE provides a real verifier. No token is accepted by default.
export const unavailableWebSessionVerifier: WebSessionVerifier = async () => ({ ok: false, reason: "UNAVAILABLE" });

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isWebRole(value: unknown): value is WebRole {
	return value === "PARTICIPANT_WEB" || value === "STAFF_WEB";
}

export function isAuthenticatedIdentity(value: unknown): value is AuthenticatedIdentity {
	if (!isRecord(value)) return false;
	if (isWebRole(value.role)) {
		if (typeof value.expiresAt !== "string" || !Number.isFinite(Date.parse(value.expiresAt))) return false;
		return value.role === "STAFF_WEB"
			? isId(value.staffSessionId)
			: isId(value.participantAccessId) && isId(value.sessionId) && isTeamId(value.teamId);
	}
	if (!isId(value.clientId) || value.expiresAt !== null) return false;
	if (value.role === "HARDWARE") return true;
	return value.role === "AR" && (value.assignment === null || (
		isRecord(value.assignment) && isId(value.assignment.sessionId) && isTeamId(value.assignment.teamId)
	));
}

export function isIdentityExpired(identity: AuthenticatedIdentity, now = Date.now()): boolean {
	return identity.expiresAt !== null && Date.parse(identity.expiresAt) <= now;
}

export function identityTeamId(identity: AuthenticatedIdentity | null): TeamId | null {
	if (identity?.role === "PARTICIPANT_WEB") return identity.teamId;
	return identity?.role === "AR" ? identity.assignment?.teamId ?? null : null;
}
