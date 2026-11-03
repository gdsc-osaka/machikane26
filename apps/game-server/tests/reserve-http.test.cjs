const assert = require("node:assert/strict");
const test = require("node:test");
const { isReservePath, handleReserveRequest } = require("../src/http/reserve.ts");

const ORIGIN = "https://machi26.gdgoc-osaka.jp";
const config = { allowedWebOrigins: [ORIGIN] };
const SLOT = "20261101-1000";
const TOKEN = "t".repeat(64);
const STAFF_COOKIE = "machikane26_staff_session=abc";

function fakeDesk() {
	const reservations = new Map();
	return {
		calls: [],
		async book(input) {
			this.calls.push(["book", input]);
			const reservationId = `R${reservations.size}`;
			reservations.set(reservationId, { ...input, status: "booked" });
			return {
				ok: true, reservationId, cancelToken: TOKEN, slotId: input.slotId,
				difficulty: input.difficulty, partySize: input.partySize,
			};
		},
		async lookup(reservationId, token) {
			const found = reservations.get(reservationId);
			if (found === undefined || token !== TOKEN) return null;
			return {
				reservationId, slotId: found.slotId, partySize: found.partySize,
				difficulty: found.difficulty, status: found.status,
			};
		},
		async cancel(reservationId, token) {
			this.calls.push(["cancel", reservationId, token]);
			return reservations.has(reservationId) && (token === null || token === TOKEN);
		},
		async checkIn(reservationId) {
			this.calls.push(["checkIn", reservationId]);
			return reservations.has(reservationId);
		},
		async availability(size, difficulty, nowMs) {
			this.calls.push(["availability", size, difficulty]);
			return [{ slotId: SLOT, day: "2026-11-01", startAtMs: nowMs, state: "open", remainingSeats: 6 }];
		},
		async day(day) {
			this.calls.push(["day", day]);
			return [{ slotId: SLOT, startAtMs: 0, closed: false, teams: [] }];
		},
		async setSlotClosed(slotId, closed) {
			this.calls.push(["setSlotClosed", slotId, closed]);
			return true;
		},
	};
}

function envWith(desk) {
	return { RESERVATION_DESK: { getByName: () => desk } };
}

const allowStaff = async () => ({ ok: true, identity: { role: "STAFF_WEB", staffSessionId: "s1", expiresAt: 0 } });
const denyStaff = async () => ({ ok: false, reason: "UNAUTHENTICATED" });

function get(path, cookie) {
	const headers = cookie === undefined ? undefined : { Cookie: cookie };
	return new Request(`${ORIGIN}${path}`, { headers });
}

function post(path, body, options) {
	const { origin = ORIGIN, cookie } = options ?? {};
	const headers = { "Content-Type": "application/json" };
	if (origin !== null) headers.Origin = origin;
	if (cookie !== undefined) headers.Cookie = cookie;
	return new Request(`${ORIGIN}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}

test("isReservePath matches the reserve API only", () => {
	assert.equal(isReservePath("/api/reserve/availability"), true);
	assert.equal(isReservePath("/api/reserve/staff/day"), true);
	assert.equal(isReservePath("/api/reserved"), false);
	assert.equal(isReservePath("/api/admin/devices"), false);
	assert.equal(isReservePath("/reserve"), false);
});

test("availability requires a valid size and difficulty", async () => {
	const desk = fakeDesk();
	const ok = await handleReserveRequest(
		get("/api/reserve/availability?size=2&difficulty=EASY"), envWith(desk), config, denyStaff,
	);
	assert.equal(ok.status, 200);
	assert.equal((await ok.json()).slots.length, 1);
	assert.equal(ok.headers.get("Cache-Control"), "no-store");

	const bad = ["?size=0&difficulty=EASY", "?size=7&difficulty=EASY", "?size=2&difficulty=easy", "?size=two&difficulty=EASY", ""];
	for (const query of bad) {
		const response = await handleReserveRequest(
			get(`/api/reserve/availability${query}`), envWith(desk), config, denyStaff,
		);
		assert.equal(response.status, 400, query);
	}
});

test("booking returns the reservation and refuses a cross-site origin", async () => {
	const desk = fakeDesk();
	const ok = await handleReserveRequest(
		post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }), envWith(desk), config, denyStaff,
	);
	assert.equal(ok.status, 200);
	const body = await ok.json();
	assert.equal(body.reservationId, "R0");
	assert.equal(body.cancelToken.length, 64);

	const cross = await handleReserveRequest(
		post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }, { origin: "https://evil.example" }),
		envWith(desk), config, denyStaff,
	);
	assert.equal(cross.status, 403);
});

test("a rejected booking maps to 409 and keeps the reason", async () => {
	// body の検証は通るが DO が拒否する場合(満席・受付終了・未知の枠)を 409 にする。
	const refusing = { ...fakeDesk(), async book() { return { ok: false, reason: "FULL" }; } };
	const response = await handleReserveRequest(
		post("/api/reserve/book", { slotId: SLOT, partySize: 6, difficulty: "EASY" }),
		envWith(refusing), config, denyStaff,
	);
	assert.equal(response.status, 409);
	assert.equal((await response.json()).reason, "FULL");
});

test("booking validates its body", async () => {
	const desk = fakeDesk();
	const bad = [
		{},
		{ slotId: SLOT, partySize: 2 },
		{ slotId: SLOT, partySize: "2", difficulty: "EASY" },
		{ slotId: 1, partySize: 2, difficulty: "EASY" },
		{ slotId: SLOT, partySize: 7, difficulty: "EASY" },
	];
	for (const body of bad) {
		const response = await handleReserveRequest(post("/api/reserve/book", body), envWith(desk), config, denyStaff);
		assert.equal(response.status, 400, JSON.stringify(body));
	}
});

test("lookup and cancel need the token and hide a wrong one as 404", async () => {
	const desk = fakeDesk();
	const env = envWith(desk);
	await handleReserveRequest(post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }), env, config, denyStaff);

	const found = await handleReserveRequest(
		post("/api/reserve/lookup", { reservationId: "R0", cancelToken: TOKEN }), env, config, denyStaff,
	);
	assert.equal(found.status, 200);
	assert.equal((await found.json()).status, "booked");

	const wrong = await handleReserveRequest(
		post("/api/reserve/lookup", { reservationId: "R0", cancelToken: "x".repeat(64) }), env, config, denyStaff,
	);
	assert.equal(wrong.status, 404);

	const cancelled = await handleReserveRequest(
		post("/api/reserve/cancel", { reservationId: "R0", cancelToken: TOKEN }), env, config, denyStaff,
	);
	assert.equal(cancelled.status, 200);
});

test("staff routes need a staff cookie", async () => {
	const desk = fakeDesk();
	const anonymous = await handleReserveRequest(
		get("/api/reserve/staff/day?date=2026-11-01"), envWith(desk), config, denyStaff,
	);
	assert.equal(anonymous.status, 401);

	const staff = await handleReserveRequest(
		get("/api/reserve/staff/day?date=2026-11-01", STAFF_COOKIE),
		envWith(desk), config, allowStaff,
	);
	assert.equal(staff.status, 200);
	assert.equal((await staff.json()).slots.length, 1);
});

test("staff booking ignores the cutoff", async () => {
	const desk = fakeDesk();
	const response = await handleReserveRequest(
		post("/api/reserve/staff/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }, { cookie: STAFF_COOKIE }),
		envWith(desk), config, allowStaff,
	);
	assert.equal(response.status, 200);
	assert.equal(desk.calls.find((call) => call[0] === "book")[1].ignoreCutoff, true);
});

test("the public booking route never ignores the cutoff", async () => {
	const desk = fakeDesk();
	await handleReserveRequest(
		post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }), envWith(desk), config, denyStaff,
	);
	assert.equal(desk.calls.find((call) => call[0] === "book")[1].ignoreCutoff, false);
});

test("staff cancel passes a null token", async () => {
	const desk = fakeDesk();
	const env = envWith(desk);
	await handleReserveRequest(
		post("/api/reserve/staff/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }, { cookie: STAFF_COOKIE }), env, config, allowStaff,
	);
	const response = await handleReserveRequest(
		post("/api/reserve/staff/cancel", { reservationId: "R0" }, { cookie: STAFF_COOKIE }), env, config, allowStaff,
	);
	assert.equal(response.status, 200);
	assert.deepEqual(desk.calls.find((call) => call[0] === "cancel"), ["cancel", "R0", null]);
});

test("staff can close and reopen a slot", async () => {
	const desk = fakeDesk();
	const response = await handleReserveRequest(
		post("/api/reserve/staff/slot", { slotId: SLOT, closed: true }, { cookie: STAFF_COOKIE }), envWith(desk), config, allowStaff,
	);
	assert.equal(response.status, 200);
	assert.deepEqual(desk.calls.at(-1), ["setSlotClosed", SLOT, true]);
});

test("unknown reserve paths are 404", async () => {
	const desk = fakeDesk();
	const response = await handleReserveRequest(get("/api/reserve/nope"), envWith(desk), config, denyStaff);
	assert.equal(response.status, 404);
});

function limiter(allow) {
	const calls = [];
	return { calls, limit: async (input) => { calls.push(input.key); return { success: allow }; } };
}

test("public booking is rate limited per IP, staff booking is not", async () => {
	const desk = fakeDesk();
	const blocked = limiter(false);
	const env = { ...envWith(desk), RESERVE_LIMITER: blocked };

	const request = new Request(`${ORIGIN}/api/reserve/book`, {
		method: "POST",
		headers: { "Content-Type": "application/json", Origin: ORIGIN, "CF-Connecting-IP": "203.0.113.9" },
		body: JSON.stringify({ slotId: SLOT, partySize: 2, difficulty: "EASY" }),
	});
	const limited = await handleReserveRequest(request, env, config, denyStaff);
	assert.equal(limited.status, 429);
	assert.equal(limited.headers.get("Retry-After"), "60");
	assert.deepEqual(blocked.calls, ["reserve-book:203.0.113.9"]);
	// 制限に当たった予約は DO まで届かない。
	assert.equal(desk.calls.filter((call) => call[0] === "book").length, 0);

	const staff = await handleReserveRequest(
		post("/api/reserve/staff/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }, { cookie: STAFF_COOKIE }),
		env, config, allowStaff,
	);
	assert.equal(staff.status, 200);
	assert.equal(blocked.calls.length, 1, "スタッフの代理予約は制限しない");
});

test("an allowed request passes through the limiter", async () => {
	const desk = fakeDesk();
	const allowed = limiter(true);
	const response = await handleReserveRequest(
		post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }),
		{ ...envWith(desk), RESERVE_LIMITER: allowed }, config, denyStaff,
	);
	assert.equal(response.status, 200);
	assert.equal(allowed.calls.length, 1);
});

test("production refuses to book when the limiter binding is missing", async () => {
	const desk = fakeDesk();
	const response = await handleReserveRequest(
		post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }),
		{ ...envWith(desk), APP_ENV: "production" }, config, denyStaff,
	);
	assert.equal(response.status, 503);
	assert.equal(desk.calls.filter((call) => call[0] === "book").length, 0);
});

test("a limiter failure does not silently let the booking through", async () => {
	const desk = fakeDesk();
	const broken = { limit: async () => { throw new Error("limiter down"); } };
	const response = await handleReserveRequest(
		post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }),
		{ ...envWith(desk), RESERVE_LIMITER: broken }, config, denyStaff,
	);
	assert.equal(response.status, 503);
	assert.equal(desk.calls.filter((call) => call[0] === "book").length, 0);
});

test("the staff ledger returns the event days so the client does not hard-code them", async () => {
	const desk = fakeDesk();
	const response = await handleReserveRequest(
		get("/api/reserve/staff/day?date=2026-11-01", STAFF_COOKIE), envWith(desk), config, allowStaff,
	);
	assert.equal(response.status, 200);
	const body = await response.json();
	assert.deepEqual(body.days, ["2026-11-01", "2026-11-02", "2026-11-03"]);
	assert.equal(body.slots.length, 1);
});

test("a failing reservation desk returns 503, not a bare 500", async () => {
	const broken = {
		async availability() { throw new Error("DO unavailable"); },
		async book() { throw new Error("DO unavailable"); },
	};
	const availability = await handleReserveRequest(
		get("/api/reserve/availability?size=2&difficulty=EASY"), envWith(broken), config, denyStaff,
	);
	assert.equal(availability.status, 503);
	assert.equal((await availability.json()).error, "UNAVAILABLE");

	const booking = await handleReserveRequest(
		post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }), envWith(broken), config, denyStaff,
	);
	assert.equal(booking.status, 503);
});

test("public booking forwards the device's current ticket", async () => {
	const desk = fakeDesk();
	const replaces = { reservationId: "R9", cancelToken: TOKEN };
	const response = await handleReserveRequest(
		post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY", replaces }), envWith(desk), config, denyStaff,
	);
	assert.equal(response.status, 200);
	assert.deepEqual(desk.calls.find((call) => call[0] === "book")[1].replaces, replaces);
});

test("a malformed ticket in a booking is a bad request", async () => {
	const desk = fakeDesk();
	for (const replaces of ["R9", { reservationId: "R9" }, { reservationId: "R9", cancelToken: "short" }]) {
		const response = await handleReserveRequest(
			post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY", replaces }), envWith(desk), config, denyStaff,
		);
		assert.equal(response.status, 400);
	}
});

test("staff booking never replaces anything", async () => {
	const desk = fakeDesk();
	await handleReserveRequest(
		post("/api/reserve/staff/book", { slotId: SLOT, partySize: 2, difficulty: "EASY", replaces: { reservationId: "R9", cancelToken: TOKEN } }, { cookie: STAFF_COOKIE }),
		envWith(desk), config, allowStaff,
	);
	assert.equal(desk.calls.find((call) => call[0] === "book")[1].replaces, undefined);
});

test("lookup passes the server clock to the desk", async () => {
	const desk = fakeDesk();
	let seenNow;
	desk.lookup = async (reservationId, token, nowMs) => {
		seenNow = nowMs;
		return { reservationId, slotId: SLOT, partySize: 2, difficulty: "EASY", status: "booked", expired: false };
	};
	const before = Date.now();
	const response = await handleReserveRequest(
		post("/api/reserve/lookup", { reservationId: "R0", cancelToken: TOKEN }), envWith(desk), config, denyStaff,
	);
	assert.equal(response.status, 200);
	assert.ok(typeof seenNow === "number" && seenNow >= before);
	assert.equal((await response.json()).expired, false);
});
