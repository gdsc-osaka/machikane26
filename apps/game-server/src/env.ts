// Shared by the standalone local server and the unified production Worker.
export interface RuntimeEnv {
	GAME_STATE: DurableObjectNamespace;
	game_server_db: D1Database;
	APP_ENV?: string;
	/** Development only: extra Web Origins such as a phone's LAN URL (comma-separated). */
	DEV_ALLOWED_ORIGINS?: string;
	AR_DEVICE_TOKEN?: string;
	HARDWARE_DEVICE_TOKEN?: string;
	AR_INTEGRATION_OPERATOR_TOKEN?: string;
	AR_INTEGRATION_SESSION_ID?: string;
	/**
	 * SHA-256 hex of the shared Staff password (Cloudflare Secret; database-design 4.10).
	 * Unset means Staff login is closed, not open.
	 */
	STAFF_PASSWORD_HASH?: string;
}
