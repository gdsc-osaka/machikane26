import type { WebSessionVerifier } from "../auth/identity";
import { cookieValue, WEB_COOKIE_NAMES, type ConnectionConfig } from "../config/connection";
import { reservationDesk } from "../durable-objects/reservation-desk-stub";
import type { RuntimeEnv } from "../env";
import { eventDays, isDifficulty, TEAM_CAPACITY, type Difficulty } from "../reservation/timetable";
import { hasAllowedOrigin, json, readJsonObject } from "./common";

// 予約の公開APIとスタッフAPI。
//
//   GET  /api/reserve/availability?size=&difficulty=
//   POST /api/reserve/book            { slotId, partySize, difficulty, replaces?: { reservationId, cancelToken } }
//   POST /api/reserve/lookup          { reservationId, cancelToken }
//   POST /api/reserve/cancel          { reservationId, cancelToken }
//   GET  /api/reserve/staff/day?date=
//   POST /api/reserve/staff/check-in  { reservationId }
//   POST /api/reserve/staff/cancel    { reservationId }
//   POST /api/reserve/staff/book      { slotId, partySize, difficulty }
//   POST /api/reserve/staff/slot      { slotId, closed }
//
// 参加者Cookieを読まないし発行もしない。ゲーム本体の認証経路とは独立している。

export const RESERVE_PREFIX = "/api/reserve";
const STAFF_PREFIX = "/api/reserve/staff/";
const MAX_BODY_BYTES = 1024;

export function isReservePath(pathname: string): boolean {
	return pathname === RESERVE_PREFIX || pathname.startsWith(`${RESERVE_PREFIX}/`);
}

function badRequest(): Response {
	return json({ error: "BAD_REQUEST" }, 400);
}

function readPartySize(value: unknown): number | null {
	return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= TEAM_CAPACITY ? value : null;
}

interface Ticket {
	reservationId: string;
	cancelToken: string;
}

function readBookBody(
	body: Record<string, unknown>,
): { slotId: string; partySize: number; difficulty: Difficulty; replaces?: Ticket } | null {
	const partySize = readPartySize(body.partySize);
	if (typeof body.slotId !== "string" || partySize === null || !isDifficulty(body.difficulty)) return null;
	const input = { slotId: body.slotId, partySize, difficulty: body.difficulty };
	if (body.replaces === undefined) return input;
	const replaces = readTicket(body.replaces);
	return replaces === null ? null : { ...input, replaces };
}

function readTicket(value: unknown): Ticket | null {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
	const record = value as Record<string, unknown>;
	const reservationId = readReservationId(record);
	const cancelToken = readCancelToken(record);
	return reservationId === null || cancelToken === null ? null : { reservationId, cancelToken };
}

function readReservationId(body: Record<string, unknown>): string | null {
	return typeof body.reservationId === "string" && body.reservationId.length > 0 && body.reservationId.length <= 16
		? body.reservationId : null;
}

function readCancelToken(body: Record<string, unknown>): string | null {
	return typeof body.cancelToken === "string" && body.cancelToken.length === 64 ? body.cancelToken : null;
}

/**
 * 公開の予約はログインを求めないので、IPごとの回数で歯止めをかける。
 * 全体で192席しかなく、スクリプトなら一息に埋められるため。Origin の照合は
 * 別サイトのページからの送信を防ぐもので、ブラウザを使わない直接アクセスは素通りする。
 * 判定に使う CF-Connecting-IP は Cloudflare が付け直すのでクライアントは詐称できない。
 */
async function limitPublicBooking(request: Request, env: RuntimeEnv): Promise<Response | null> {
	if (env.APP_ENV === "production" && env.RESERVE_LIMITER === undefined) {
		console.error("RESERVE_LIMITER is not configured");
		return json({ error: "UNAVAILABLE" }, 503);
	}
	if (env.RESERVE_LIMITER === undefined) return null;
	const requester = request.headers.get("CF-Connecting-IP");
	if (env.APP_ENV === "production" && !requester) return json({ error: "UNAVAILABLE" }, 503);
	try {
		const { success } = await env.RESERVE_LIMITER.limit({ key: `reserve-book:${requester ?? "local"}` });
		if (!success) return json({ error: "RATE_LIMITED" }, 429, { "Retry-After": "60" });
	} catch {
		return json({ error: "UNAVAILABLE" }, 503);
	}
	return null;
}

async function authenticateStaff(request: Request, verify: WebSessionVerifier): Promise<Response | null> {
	const token = cookieValue(request.headers.get("Cookie"), WEB_COOKIE_NAMES.STAFF_WEB);
	if (token === null) return json({ error: "UNAUTHENTICATED" }, 401);
	try {
		const result = await verify({ role: "STAFF_WEB", token });
		if (result.ok && result.identity.role === "STAFF_WEB") return null;
		if (!result.ok && result.reason === "UNAVAILABLE") return json({ error: "UNAVAILABLE" }, 503);
		return json({ error: result.ok ? "FORBIDDEN" : result.reason }, result.ok ? 403 : 401);
	} catch {
		return json({ error: "UNAVAILABLE" }, 503);
	}
}

export async function handleReserveRequest(
	request: Request, env: RuntimeEnv, config: ConnectionConfig, verify: WebSessionVerifier,
): Promise<Response> {
	// 予約台(DO)の障害が素の500にならないようにする。クライアントは500を恒久的な障害と
	// みなして「会場受付へ」の画面に切り替えるため、一時的な不調は503で返して区別する。
	try {
		return await routeReserveRequest(request, env, config, verify);
	} catch {
		return json({ error: "UNAVAILABLE" }, 503);
	}
}

async function routeReserveRequest(
	request: Request, env: RuntimeEnv, config: ConnectionConfig, verify: WebSessionVerifier,
): Promise<Response> {
	const url = new URL(request.url);
	const path = url.pathname;
	const isStaff = path.startsWith(STAFF_PREFIX);

	if (isStaff) {
		const denied = await authenticateStaff(request, verify);
		if (denied !== null) return denied;
	}
	if (request.method === "POST" && !hasAllowedOrigin(request, config)) {
		return json({ error: "FORBIDDEN_ORIGIN" }, 403);
	}

	const desk = reservationDesk(env);

	if (request.method === "GET" && path === `${RESERVE_PREFIX}/availability`) {
		const size = readPartySize(Number(url.searchParams.get("size")));
		const difficulty = url.searchParams.get("difficulty");
		if (size === null || !isDifficulty(difficulty)) return badRequest();
		return json({ slots: await desk.availability(size, difficulty, Date.now()) });
	}

	if (request.method === "GET" && path === `${STAFF_PREFIX}day`) {
		const date = url.searchParams.get("date");
		if (date === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return badRequest();
		// 開催日もここで返す。画面側が日付を別に持つと、片方だけ直したときに空の台帳になる。
		return json({ days: eventDays(), slots: await desk.day(date) });
	}

	if (request.method !== "POST") return json({ error: "NOT_FOUND" }, 404);
	const body = await readJsonObject(request, MAX_BODY_BYTES);
	if (body === null) return badRequest();

	if (path === `${RESERVE_PREFIX}/book` || path === `${STAFF_PREFIX}book`) {
		// スタッフは認証済みで、現場の飛び込み対応で連続して入れることがあるため制限しない。
		if (!isStaff) {
			const limited = await limitPublicBooking(request, env);
			if (limited !== null) return limited;
		}
		const input = readBookBody(body);
		if (input === null) return badRequest();
		// 端末ごと1件の判定は来場者の予約だけにかける。スタッフの代理予約は端末と結びつかない。
		const { replaces, ...slotInput } = input;
		const result = await desk.book({
			...slotInput, nowMs: Date.now(), ignoreCutoff: isStaff, ...(isStaff || replaces === undefined ? {} : { replaces }),
		});
		if (!result.ok) return json({ reason: result.reason }, 409);
		return json(result);
	}

	if (path === `${RESERVE_PREFIX}/lookup` || path === `${RESERVE_PREFIX}/cancel`) {
		const reservationId = readReservationId(body);
		const cancelToken = readCancelToken(body);
		if (reservationId === null || cancelToken === null) return badRequest();
		if (path.endsWith("/lookup")) {
			// 期限切れの判定はサーバーの時刻で行い、端末の時計を信用しない。
			const found = await desk.lookup(reservationId, cancelToken, Date.now());
			// 予約の存在自体を漏らさないため、トークン不一致も404にする。
			return found === null ? json({ error: "NOT_FOUND" }, 404) : json(found);
		}
		const cancelled = await desk.cancel(reservationId, cancelToken);
		return cancelled ? json({ ok: true }) : json({ error: "NOT_FOUND" }, 404);
	}

	if (path === `${STAFF_PREFIX}check-in` || path === `${STAFF_PREFIX}cancel`) {
		const reservationId = readReservationId(body);
		if (reservationId === null) return badRequest();
		const done = path.endsWith("/check-in")
			? await desk.checkIn(reservationId)
			: await desk.cancel(reservationId, null);
		return done ? json({ ok: true }) : json({ error: "NOT_FOUND" }, 404);
	}

	if (path === `${STAFF_PREFIX}slot`) {
		if (typeof body.slotId !== "string" || typeof body.closed !== "boolean") return badRequest();
		const done = await desk.setSlotClosed(body.slotId, body.closed);
		return done ? json({ ok: true }) : json({ error: "NOT_FOUND" }, 404);
	}

	return json({ error: "NOT_FOUND" }, 404);
}
