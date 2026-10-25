import type { WebRole } from "../auth/identity";

export const WEBSOCKET_PATH = "/ws";
export const AUTH_HTTP_PREFIX = "/api/auth/";

export const WEB_COOKIE_NAMES: Readonly<Record<WebRole, string>> = {
	STAFF_WEB: "machikane26_staff_session",
	PARTICIPANT_WEB: "machikane26_participant_access",
};

export interface ConnectionConfig {
	readonly webOrigin: string;
	readonly websocketUrl: string;
	readonly allowedWebOrigins: readonly string[];
	readonly cookie: {
		readonly path: "/";
		readonly httpOnly: true;
		readonly secure: boolean;
		readonly sameSite: "Lax";
	};
}

export const PRODUCTION_CONNECTION: ConnectionConfig = {
	webOrigin: "https://machi26.gdgoc-osaka.jp",
	websocketUrl: "wss://machi26.gdgoc-osaka.jp/ws",
	allowedWebOrigins: ["https://machi26.gdgoc-osaka.jp"],
	cookie: { path: "/", httpOnly: true, secure: true, sameSite: "Lax" },
};

export const DEVELOPMENT_CONNECTION: ConnectionConfig = {
	webOrigin: "http://localhost:3000",
	websocketUrl: "ws://localhost:8787/ws",
	allowedWebOrigins: ["http://localhost:3000", "http://127.0.0.1:3000"],
	cookie: { path: "/", httpOnly: true, secure: false, sameSite: "Lax" },
};

/**
 * Only an explicit local-development setting enables localhost Origins.
 * `devAllowedOrigins` (comma-separated, e.g. a phone's LAN URL `http://192.168.0.10:3000`)
 * is added in development only and ignored in production. The first one also becomes `webOrigin`,
 * so the join URL on the AR's QR opens on the phone instead of the PC's localhost.
 */
export function connectionConfig(environment: string | undefined, devAllowedOrigins?: string): ConnectionConfig {
	if (environment !== "development") return PRODUCTION_CONNECTION;
	const extra = (devAllowedOrigins ?? "").split(",").map((origin) => origin.trim())
		.filter((origin) => /^https?:\/\/[^/\s]+$/.test(origin));
	if (extra.length === 0) return DEVELOPMENT_CONNECTION;
	return {
		...DEVELOPMENT_CONNECTION,
		webOrigin: extra[0],
		allowedWebOrigins: [...new Set([...DEVELOPMENT_CONNECTION.allowedWebOrigins, ...extra])],
	};
}

/** Shared Cookie attributes for the login/join handlers. Domain is intentionally omitted. */
export function sessionCookieAttributes(config: ConnectionConfig): string {
	return `Path=${config.cookie.path}; HttpOnly; SameSite=${config.cookie.sameSite}${config.cookie.secure ? "; Secure" : ""}`;
}
