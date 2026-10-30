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
	const storage = {
		get: async (key) => structuredClone(values.get(key)),
		put: async (key, value) => {
			if (typeof key === "object") for (const [name, entry] of Object.entries(key)) values.set(name, structuredClone(entry));
			else values.set(key, structuredClone(value));
		},
		delete: async (key) => values.delete(key),
		list: async ({ prefix }) => {
			const result = new Map();
			for (const [key, value] of values) if (key.startsWith(prefix)) result.set(key, structuredClone(value));
			return result;
		},
	};
	return new ReservationDesk({ storage }, {});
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
	assert.deepEqual(await d.lookup(booked.reservationId, booked.cancelToken), {
		reservationId: booked.reservationId, slotId: SLOT, partySize: 2, difficulty: "EASY", status: "booked",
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
