const assert = require("node:assert/strict");
const test = require("node:test");
const Module = require("node:module");

const originalLoad = Module._load;
Module._load = function (id, ...args) {
	if (id === "cloudflare:workers") {
		return { DurableObject: class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } };
	}
	return originalLoad.call(this, id, ...args);
};
let ReservationDesk;
try { ({ ReservationDesk } = require("../src/durable-objects/reservation-desk.ts")); }
finally { Module._load = originalLoad; }

const { findSlot } = require("../src/reservation/timetable.ts");

function desk() {
	const values = new Map();
	// 実機では別のリクエストが割り込むので、ストレージ操作のたびに他の処理へ譲る。
	// マイクロタスクで譲るだけでは、crypto.subtle.digest(マクロタスク)で待っている
	// 他のリクエストが再開できず、競合を再現できない。
	const yieldToOthers = () => new Promise((resolve) => setImmediate(resolve));
	const storage = {
		get: async (key) => {
			await yieldToOthers();
			return structuredClone(values.get(key));
		},
		put: async (key, value) => {
			await yieldToOthers();
			if (typeof key === "object") for (const [name, entry] of Object.entries(key)) values.set(name, structuredClone(entry));
			else values.set(key, structuredClone(value));
		},
		delete: async (key) => {
			await yieldToOthers();
			return values.delete(key);
		},
		list: async ({ prefix }) => {
			await yieldToOthers();
			const result = new Map();
			for (const [key, value] of values) if (key.startsWith(prefix)) result.set(key, structuredClone(value));
			return result;
		},
	};
	// 本物の input gate が閉じるのはストレージ操作の最中だけなので、読み書きの間に
	// 非ストレージの await を挟むと割り込まれる。この fake も await のたびに他へ譲るため、
	// blockConcurrencyWhile で囲っていない読み書きは実機と同じように競合する。
	let gate = Promise.resolve();
	const blockConcurrencyWhile = (callback) => {
		const run = gate.then(callback, callback);
		gate = run.then(() => undefined, () => undefined);
		return run;
	};
	const ctx = { storage, blockConcurrencyWhile };
	const instance = new ReservationDesk(ctx, {});
	instance.__ctx = ctx;
	return instance;
}

/**
 * blockConcurrencyWhile の callback が投げると、実機では Durable Object ごと終了・
 * リセットされ、進行中の他の予約まで巻き込まれる。そうなっていないことを確かめるため、
 * callback が例外で終わったかどうかを記録する desk を作る。
 */
function deskWithFailingStorage(failOn) {
	const d = desk();
	const ctx = d.__ctx;
	const original = ctx.storage[failOn];
	ctx.storage[failOn] = async (...args) => {
		ctx.storage[failOn] = original;
		throw new Error("storage unavailable");
	};
	let callbackThrew = false;
	const inner = ctx.blockConcurrencyWhile;
	ctx.blockConcurrencyWhile = (callback) => inner(async () => {
		try {
			return await callback();
		} catch (error) {
			callbackThrew = true;
			throw error;
		}
	});
	return { desk: d, didCallbackThrow: () => callbackThrew };
}

const SLOT = "20261101-1000";
const BEFORE = findSlot(SLOT).startAtMs - 60 * 60 * 1000;

test("booking returns a reservation id and a cancel token", async () => {
	const d = desk();
	const result = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(result.ok, true);
	assert.match(result.reservationId, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
	assert.equal(result.cancelToken.length, 64);
	assert.equal(result.slotId, SLOT);
});

test("lookup needs the matching cancel token", async () => {
	const d = desk();
	const booked = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.deepEqual(await d.lookup(booked.reservationId, booked.cancelToken, BEFORE), {
		reservationId: booked.reservationId, slotId: SLOT, partySize: 2, difficulty: "EASY", status: "booked",
		expired: false,
	});
	assert.equal(await d.lookup(booked.reservationId, "0".repeat(64)), null);
	assert.equal(await d.lookup("ZZZZZZ", booked.cancelToken), null);
});

test("two small parties of the same difficulty share one team", async () => {
	const d = desk();
	await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	const [slot] = await d.day("2026-11-01");
	assert.equal(slot.teams.length, 1);
	assert.equal(slot.teams[0].filled, 4);
});

test("a party of four keeps its own team", async () => {
	const d = desk();
	await d.book({ slotId: SLOT, partySize: 4, difficulty: "EASY", nowMs: BEFORE });
	await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	const [slot] = await d.day("2026-11-01");
	assert.equal(slot.teams.length, 2);
	assert.deepEqual(slot.teams.map((team) => team.filled), [4, 2]);
});

test("the slot fills up after four teams", async () => {
	const d = desk();
	for (let index = 0; index < 4; index += 1) {
		assert.equal((await d.book({ slotId: SLOT, partySize: 6, difficulty: "HARD", nowMs: BEFORE })).ok, true);
	}
	assert.deepEqual(await d.book({ slotId: SLOT, partySize: 6, difficulty: "HARD", nowMs: BEFORE }), { ok: false, reason: "FULL" });
});

test("cancelling frees the seat and rejects a wrong token", async () => {
	const d = desk();
	const booked = await d.book({ slotId: SLOT, partySize: 6, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(await d.cancel(booked.reservationId, "0".repeat(64)), false);
	assert.equal(await d.cancel(booked.reservationId, booked.cancelToken), true);
	const [slot] = await d.day("2026-11-01");
	assert.equal(slot.teams.length, 0);
	assert.equal((await d.lookup(booked.reservationId, booked.cancelToken)).status, "cancelled");
});

test("cancelling one member keeps the team for the others", async () => {
	const d = desk();
	const first = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(await d.cancel(first.reservationId, first.cancelToken), true);
	const [slot] = await d.day("2026-11-01");
	assert.equal(slot.teams.length, 1);
	assert.equal(slot.teams[0].filled, 2);
});

test("staff cancel works without a token", async () => {
	const d = desk();
	const booked = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(await d.cancel(booked.reservationId, null), true);
});

test("booking is refused after the cutoff unless staff override it", async () => {
	const d = desk();
	const after = findSlot(SLOT).startAtMs;
	assert.deepEqual(await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: after }), { ok: false, reason: "PAST" });
	assert.equal((await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: after, ignoreCutoff: true })).ok, true);
});

test("an unknown slot id is refused", async () => {
	const d = desk();
	assert.deepEqual(await d.book({ slotId: "20261104-1000", partySize: 2, difficulty: "EASY", nowMs: BEFORE }), { ok: false, reason: "UNKNOWN_SLOT" });
});

test("closing a slot stops new bookings but keeps existing ones", async () => {
	const d = desk();
	const booked = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(await d.setSlotClosed(SLOT, true), true);
	assert.deepEqual(await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE }), { ok: false, reason: "CLOSED" });
	assert.equal((await d.lookup(booked.reservationId, booked.cancelToken)).status, "booked");
	assert.equal(await d.setSlotClosed(SLOT, false), true);
	assert.equal((await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE })).ok, true);
});

test("check-in marks the reservation", async () => {
	const d = desk();
	const booked = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(await d.checkIn(booked.reservationId), true);
	assert.equal((await d.lookup(booked.reservationId, booked.cancelToken)).status, "checked_in");
	assert.equal(await d.checkIn("ZZZZZZ"), false);
});

test("availability covers all 48 slots and reflects bookings", async () => {
	const d = desk();
	const before = await d.availability(2, "EASY", BEFORE);
	assert.equal(before.length, 48);
	assert.equal(before[0].state, "open");
	for (let index = 0; index < 4; index += 1) {
		await d.book({ slotId: SLOT, partySize: 6, difficulty: "HARD", nowMs: BEFORE });
	}
	const after = await d.availability(2, "EASY", BEFORE);
	assert.equal(after[0].state, "full");
	assert.equal(after[1].state, "open");
});

test("availability marks slots whose cutoff has passed", async () => {
	const d = desk();
	const later = findSlot("20261101-1200").startAtMs;
	const list = await d.availability(2, "EASY", later);
	assert.equal(list.find((slot) => slot.slotId === "20261101-1000").state, "past");
	assert.equal(list.find((slot) => slot.slotId === "20261101-1230").state, "open");
});

test("simultaneous bookings never oversell the four team seats", async () => {
	const d = desk();
	// 同時に5件。席は4つしかないので、成功は4件、残り1件はFULLでなければならない。
	const results = await Promise.all(
		Array.from({ length: 5 }, () => d.book({ slotId: SLOT, partySize: 6, difficulty: "HARD", nowMs: BEFORE })),
	);
	assert.equal(results.filter((result) => result.ok).length, 4);
	assert.deepEqual(results.filter((result) => !result.ok), [{ ok: false, reason: "FULL" }]);

	const [slot] = await d.day("2026-11-01");
	assert.equal(slot.teams.length, 4);
	assert.deepEqual([...new Set(slot.teams.map((team) => team.seatIndex))].sort(), [0, 1, 2, 3]);

	// 成功した予約はすべて台帳から引ける。上書きで消えたものがあってはならない。
	const booked = results.filter((result) => result.ok);
	const onBoard = slot.teams.flatMap((team) => team.members.map((member) => member.reservationId));
	assert.equal(onBoard.length, 4);
	for (const result of booked) {
		assert.ok(onBoard.includes(result.reservationId), `${result.reservationId} が台帳に無い`);
		assert.notEqual(await d.lookup(result.reservationId, result.cancelToken), null);
	}
});

test("simultaneous small bookings merge without losing anyone", async () => {
	const d = desk();
	const results = await Promise.all(
		Array.from({ length: 6 }, () => d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE })),
	);
	assert.equal(results.filter((result) => result.ok).length, 6);
	const [slot] = await d.day("2026-11-01");
	const total = slot.teams.reduce((sum, team) => sum + team.filled, 0);
	assert.equal(total, 12);
	for (const team of slot.teams) assert.ok(team.filled <= 6, "6名を超えたチームがある");
});

test("a cancel racing a booking keeps both outcomes", async () => {
	const d = desk();
	const first = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	const [cancelled, added] = await Promise.all([
		d.cancel(first.reservationId, first.cancelToken),
		d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE }),
	]);
	assert.equal(cancelled, true);
	assert.equal(added.ok, true);

	// 後から入れた予約が、キャンセルの書き込みで消えていないこと。
	assert.notEqual(await d.lookup(added.reservationId, added.cancelToken), null);
	const [slot] = await d.day("2026-11-01");
	const total = slot.teams.reduce((sum, team) => sum + team.filled, 0);
	assert.equal(total, 2);
});

test("a checked-in reservation cannot be cancelled from the visitor's phone", async () => {
	const d = desk();
	const booked = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(await d.checkIn(booked.reservationId), true);
	assert.equal(await d.cancel(booked.reservationId, booked.cancelToken), false);
	assert.equal((await d.lookup(booked.reservationId, booked.cancelToken)).status, "checked_in");
	// 誤って受付したときのため、スタッフ操作は通す。
	assert.equal(await d.cancel(booked.reservationId, null), true);
});

test("a cancelled member keeps its receipt even after the team is dissolved", async () => {
	const d = desk();
	const first = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	const second = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	// 同じチームに入っていること（相席）。
	const [before] = await d.day("2026-11-01");
	assert.equal(before.teams.length, 1);

	assert.equal(await d.cancel(first.reservationId, first.cancelToken), true);
	assert.equal(await d.cancel(second.reservationId, second.cancelToken), true);
	const [after] = await d.day("2026-11-01");
	assert.equal(after.teams.length, 0);

	// 先にキャンセルした方も「キャンセル済み」と答えられること。
	assert.equal((await d.lookup(first.reservationId, first.cancelToken)).status, "cancelled");
	assert.equal((await d.lookup(second.reservationId, second.cancelToken)).status, "cancelled");
});

test("a storage failure surfaces as an error without resetting the object", async () => {
	const { desk: d, didCallbackThrow } = deskWithFailingStorage("put");
	await assert.rejects(
		() => d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE }),
		/storage unavailable/,
	);
	// 例外が blockConcurrencyWhile の外へ出ていれば実機ではDOごとリセットされる。
	assert.equal(didCallbackThrow(), false, "例外を gate の中から投げてはいけない");

	// 同じインスタンスで続けて予約できること。
	const recovered = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(recovered.ok, true);
});

// ---- 1端末1件（期限は開始から10分後、サーバーの時刻で判定） ----

const OTHER_SLOT = "20261101-1100";
const START = findSlot(SLOT).startAtMs;
const GRACE = 10 * 60 * 1000;

function ticketOf(booked) {
	return { reservationId: booked.reservationId, cancelToken: booked.cancelToken };
}

test("lookup reports expiry by the server clock, ten minutes after the start", async () => {
	const d = desk();
	const booked = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal((await d.lookup(booked.reservationId, booked.cancelToken, START + GRACE - 1)).expired, false);
	assert.equal((await d.lookup(booked.reservationId, booked.cancelToken, START + GRACE)).expired, true);
});

test("booking with an active ticket replaces the previous reservation", async () => {
	const d = desk();
	const first = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	const second = await d.book({
		slotId: OTHER_SLOT, partySize: 3, difficulty: "NORMAL", nowMs: BEFORE, replaces: ticketOf(first),
	});
	assert.equal(second.ok, true);
	assert.equal(second.replacedReservationId, first.reservationId);
	assert.equal((await d.lookup(first.reservationId, first.cancelToken, BEFORE)).status, "cancelled");
	assert.equal((await d.lookup(second.reservationId, second.cancelToken, BEFORE)).status, "booked");
	const slots = await d.day("2026-11-01");
	assert.equal(slots.find((slot) => slot.slotId === SLOT).teams.length, 0);
});

test("a failed replacement keeps the previous reservation", async () => {
	const d = desk();
	const first = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	for (let index = 0; index < 4; index += 1) {
		await d.book({ slotId: OTHER_SLOT, partySize: 6, difficulty: "HARD", nowMs: BEFORE });
	}
	const refused = await d.book({
		slotId: OTHER_SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE, replaces: ticketOf(first),
	});
	assert.deepEqual(refused, { ok: false, reason: "FULL" });
	assert.equal((await d.lookup(first.reservationId, first.cancelToken, BEFORE)).status, "booked");
});

test("replacing within the same slot frees the old seat first", async () => {
	const d = desk();
	const mine = await d.book({ slotId: SLOT, partySize: 6, difficulty: "EASY", nowMs: BEFORE });
	for (let index = 0; index < 3; index += 1) {
		await d.book({ slotId: SLOT, partySize: 6, difficulty: "HARD", nowMs: BEFORE });
	}
	// 枠は満席だが、自分の席を手放せば難易度を変えて入り直せる。
	const changed = await d.book({
		slotId: SLOT, partySize: 6, difficulty: "NORMAL", nowMs: BEFORE, replaces: ticketOf(mine),
	});
	assert.equal(changed.ok, true);
	const [slot] = await d.day("2026-11-01");
	assert.equal(slot.teams.length, 4);
	assert.equal(slot.teams.filter((team) => team.difficulty === "NORMAL").length, 1);
});

test("an active checked-in reservation blocks a new booking from the same device", async () => {
	const d = desk();
	const first = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	await d.checkIn(first.reservationId);
	const refused = await d.book({
		slotId: OTHER_SLOT, partySize: 2, difficulty: "EASY", nowMs: START + GRACE - 1, replaces: ticketOf(first),
	});
	assert.deepEqual(refused, { ok: false, reason: "CHECKED_IN" });
	assert.equal((await d.lookup(first.reservationId, first.cancelToken, BEFORE)).status, "checked_in");
});

test("an expired reservation is left as is and does not block a new one", async () => {
	const d = desk();
	const first = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	await d.checkIn(first.reservationId);
	const later = await d.book({
		slotId: OTHER_SLOT, partySize: 2, difficulty: "EASY", nowMs: START + GRACE, replaces: ticketOf(first),
	});
	assert.equal(later.ok, true);
	assert.equal(later.replacedReservationId, undefined);
	assert.equal((await d.lookup(first.reservationId, first.cancelToken, BEFORE)).status, "checked_in");
});

test("an expired booking that never checked in is not cancelled by a new one", async () => {
	const d = desk();
	const first = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	const later = await d.book({
		slotId: OTHER_SLOT, partySize: 2, difficulty: "EASY", nowMs: START + GRACE, replaces: ticketOf(first),
	});
	assert.equal(later.ok, true);
	assert.equal(later.replacedReservationId, undefined);
	assert.equal((await d.lookup(first.reservationId, first.cancelToken, BEFORE)).status, "booked");
});

test("an unusable ticket does not block a booking", async () => {
	const d = desk();
	const first = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	await d.cancel(first.reservationId, first.cancelToken);
	const afterCancel = await d.book({
		slotId: OTHER_SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE, replaces: ticketOf(first),
	});
	assert.equal(afterCancel.ok, true);
	assert.equal(afterCancel.replacedReservationId, undefined);

	// トークンが合わない控えでは、他人の予約を取り消さない。
	const other = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	const forged = await d.book({
		slotId: OTHER_SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE,
		replaces: { reservationId: other.reservationId, cancelToken: "0".repeat(64) },
	});
	assert.equal(forged.ok, true);
	assert.equal(forged.replacedReservationId, undefined);
	assert.equal((await d.lookup(other.reservationId, other.cancelToken, BEFORE)).status, "booked");
});
