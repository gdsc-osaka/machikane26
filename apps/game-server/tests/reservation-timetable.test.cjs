const assert = require("node:assert/strict");
const test = require("node:test");
const {
	allSlots, findSlot, isPastCutoff, isDifficulty, eventDays, TEAM_SEATS, TEAM_CAPACITY, MERGE_MAX_PARTY,
} = require("../src/reservation/timetable.ts");

test("48 slots over three days, 16 per day", () => {
	const slots = allSlots();
	assert.equal(slots.length, 48);
	assert.equal(slots.filter((slot) => slot.day === "2026-11-01").length, 16);
	assert.equal(slots[0].slotId, "20261101-1000");
	assert.equal(slots[15].slotId, "20261101-1730");
	assert.equal(slots[47].slotId, "20261103-1730");
});

test("slot start times are JST wall clock", () => {
	// 2026-11-01 10:00 JST === 2026-11-01 01:00 UTC
	assert.equal(findSlot("20261101-1000").startAtMs, Date.UTC(2026, 10, 1, 1, 0));
	assert.equal(findSlot("20261103-1730").startAtMs, Date.UTC(2026, 10, 3, 8, 30));
});

test("findSlot rejects unknown or malformed ids", () => {
	assert.equal(findSlot("20261101-1015"), null);
	assert.equal(findSlot("20261104-1000"), null);
	assert.equal(findSlot("20261101-0930"), null);
	assert.equal(findSlot("nonsense"), null);
	assert.equal(findSlot(""), null);
	assert.equal(findSlot(null), null);
});

test("the cutoff is five minutes before the start", () => {
	const slot = findSlot("20261101-1000");
	const start = slot.startAtMs;
	assert.equal(isPastCutoff(slot, start - 6 * 60_000), false);
	assert.equal(isPastCutoff(slot, start - 5 * 60_000), true);
	assert.equal(isPastCutoff(slot, start), true);
});

test("difficulty guard accepts only the three values", () => {
	assert.equal(isDifficulty("EASY"), true);
	assert.equal(isDifficulty("HARD"), true);
	assert.equal(isDifficulty("easy"), false);
	assert.equal(isDifficulty(null), false);
});

test("capacity constants", () => {
	assert.deepEqual([TEAM_SEATS, TEAM_CAPACITY, MERGE_MAX_PARTY], [4, 6, 3]);
});

test("eventDays lists each open day once, in order", () => {
	assert.deepEqual(eventDays(), ["2026-11-01", "2026-11-02", "2026-11-03"]);
});
