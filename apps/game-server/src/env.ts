// Shared by the standalone local server and the unified production Worker.
import type { GameState } from "./durable-objects/game-state";
import type { DeviceManager } from "./durable-objects/device-manager";
import type { HardwareHub } from "./durable-objects/hardware-hub";
import type { ReservationDesk } from "./durable-objects/reservation-desk";
export interface RuntimeEnv {
	GAME_STATE: DurableObjectNamespace<GameState>;
	/** The venue's AR device manager (one instance; src/durable-objects/device-manager.ts). */
	DEVICE_MANAGER: DurableObjectNamespace<DeviceManager>;
	/** Venue-wide shared Hardware connection and output state. */
	HARDWARE_HUB: DurableObjectNamespace<HardwareHub>;
	/** 会場の予約台（1インスタンス; src/durable-objects/reservation-desk.ts）。 */
	RESERVATION_DESK: DurableObjectNamespace<ReservationDesk>;
	game_server_db: D1Database;
	APP_ENV?: string;
	/** Development only: extra Web Origins such as a phone's LAN URL (comma-separated). */
	DEV_ALLOWED_ORIGINS?: string;
	AR_DEVICE_TOKEN?: string;
	HARDWARE_DEVICE_TOKEN?: string;
	/** Secret: PBKDF2 hash of the shared Staff password (scripts/hash-staff-password.mjs). */
	STAFF_PASSWORD_HASH?: string;
	STAFF_LOGIN_LIMITER?: RateLimit;
	/** 公開の予約APIをIPごとに制限する。cloudflare/wrangler.jsonc の ratelimits。 */
	RESERVE_LIMITER?: RateLimit;
	AR_INTEGRATION_OPERATOR_TOKEN?: string;
	AR_INTEGRATION_SESSION_ID?: string;
}
