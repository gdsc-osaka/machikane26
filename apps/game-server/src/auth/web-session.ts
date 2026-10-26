import { WEB_COOKIE_NAMES, type ConnectionConfig } from "../config/connection";
import { isId } from "../domain/ids";
import {
	isAuthenticatedIdentity, isIdentityExpired, isWebRole,
	type AuthenticationFailure, type WebIdentity, type WebSessionVerifier,
} from "./identity";

export interface AuthenticatedWebConnection {
	readonly sessionId: string;
	readonly identity: WebIdentity;
}

export type WebAdmissionResult =
	| { readonly ok: true; readonly connection: AuthenticatedWebConnection }
	| { readonly ok: false; readonly status: number; readonly reason: AuthenticationFailure | "INVALID_REQUEST" };

export function cookieValue(header: string | null, name: string): string | null {
	const values = (header ?? "").split(";").flatMap((part) => {
		const separator = part.indexOf("=");
		return separator >= 0 && part.slice(0, separator).trim() === name
			? [part.slice(separator + 1).trim()] : [];
	});
	return values.length === 1 && values[0].length > 0 ? values[0] : null;
}

export async function authenticateWebConnection(
	request: Request,
	config: ConnectionConfig,
	verifySession: WebSessionVerifier,
	now = Date.now(),
): Promise<WebAdmissionResult> {
	if (!config.allowedWebOrigins.includes(request.headers.get("Origin") ?? "")) {
		return { ok: false, status: 403, reason: "FORBIDDEN" };
	}
	const url = new URL(request.url);
	const role = url.searchParams.get("role");
	if (!isWebRole(role)) return { ok: false, status: 400, reason: "INVALID_REQUEST" };
	const token = cookieValue(request.headers.get("Cookie"), WEB_COOKIE_NAMES[role]);
	if (token === null) return { ok: false, status: 401, reason: "UNAUTHENTICATED" };

	let result;
	try {
		result = await verifySession({ role, token });
	} catch {
		return { ok: false, status: 503, reason: "UNAVAILABLE" };
	}
	if (!result.ok) {
		return { ok: false, status: result.reason === "UNAVAILABLE" ? 503 : result.reason === "FORBIDDEN" ? 403 : 401, reason: result.reason };
	}
	const identity = result.identity;
	if (!isAuthenticatedIdentity(identity) || identity.role !== role) {
		return { ok: false, status: 403, reason: "FORBIDDEN" };
	}
	if (isIdentityExpired(identity, now)) return { ok: false, status: 401, reason: "EXPIRED" };
	const sessionId = identity.role === "PARTICIPANT_WEB" ? identity.sessionId : url.searchParams.get("sessionId");
	if (!isId(sessionId)) return { ok: false, status: 400, reason: "INVALID_REQUEST" };
	if (url.searchParams.has("sessionId") && url.searchParams.get("sessionId") !== sessionId) {
		return { ok: false, status: 403, reason: "FORBIDDEN" };
	}
	if (url.searchParams.has("teamId") && (
		identity.role !== "PARTICIPANT_WEB" || url.searchParams.get("teamId") !== identity.teamId
	)) return { ok: false, status: 403, reason: "FORBIDDEN" };
	return { ok: true, connection: { sessionId, identity } };
}
