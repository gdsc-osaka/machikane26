import type { RuntimeEnv } from "../env";
import type { ReservationDesk } from "./reservation-desk";

// Kept apart from the ReservationDesk class so the Worker and the HTTP handler can call it
// without loading `cloudflare:workers` (Node unit tests import the handler directly).

const DESK_NAME = "desk";

/** 会場の予約台は1インスタンスだけで、全ての枠の確保をそこで直列化する。 */
export function reservationDesk(env: RuntimeEnv): DurableObjectStub<ReservationDesk> {
	return env.RESERVATION_DESK.getByName(DESK_NAME) as unknown as DurableObjectStub<ReservationDesk>;
}
