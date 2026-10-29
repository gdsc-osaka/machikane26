// Shared by the standalone local server and the unified production Worker.
export interface RuntimeEnv {
	GAME_STATE: DurableObjectNamespace;
	HARDWARE_HUB: DurableObjectNamespace;
	game_server_db: D1Database;
	APP_ENV?: string;
	/** Development only: extra Web Origins such as a phone's LAN URL (comma-separated). */
	DEV_ALLOWED_ORIGINS?: string;
	AR_DEVICE_TOKEN?: string;
	HARDWARE_DEVICE_TOKEN?: string;
	AR_INTEGRATION_OPERATOR_TOKEN?: string;
	AR_INTEGRATION_SESSION_ID?: string;
}
