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

// Only an explicit local-development setting enables localhost Origins.
export function connectionConfig(environment: string | undefined): ConnectionConfig {
	return environment === "development" ? DEVELOPMENT_CONNECTION : PRODUCTION_CONNECTION;
}

/** Shared Cookie attributes for the future login/join handlers. Domain is intentionally omitted. */
export function sessionCookieAttributes(config: ConnectionConfig): string {
	return `Path=${config.cookie.path}; HttpOnly; SameSite=${config.cookie.sameSite}${config.cookie.secure ? "; Secure" : ""}`;
}
