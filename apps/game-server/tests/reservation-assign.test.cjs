const assert = require("node:assert/strict");
const test = require("node:test");
const { assignTeam, slotAvailability } = require("../src/reservation/assign.ts");

function team(seatIndex, difficulty, filled, open = true) {
	return { seatIndex, difficulty, open, filled };
}
function slot(teams, closed = false) {
	return { closed, teams };
}

test("a party of four or more takes a fresh, closed team seat", () => {
	assert.deepEqual(assignTeam(slot([]), 4, "EASY"), { kind: "create", seatIndex: 0, open: false });
});

test("a party of three or fewer opens a mergeable team when none exists", () => {
	assert.deepEqual(assignTeam(slot([]), 2, "NORMAL"), { kind: "create", seatIndex: 0, open: true });
});

test("a small party joins the same difficulty with the least room left (best-fit)", () => {
	const current = slot([team(0, "EASY", 1), team(1, "EASY", 4), team(2, "EASY", 2)]);
	// 残席は 5 / 2 / 4。2人が入れる中で最も残席の少ない seat 1 を選ぶ。
	assert.deepEqual(assignTeam(current, 2, "EASY"), { kind: "join", seatIndex: 1 });
});

test("a small party does not join a different difficulty", () => {
	const current = slot([team(0, "HARD", 1)]);
	assert.deepEqual(assignTeam(current, 2, "EASY"), { kind: "create", seatIndex: 1, open: true });
});

test("a small party does not join a team created by a large party", () => {
	const current = slot([team(0, "EASY", 4, false)]);
	assert.deepEqual(assignTeam(current, 2, "EASY"), { kind: "create", seatIndex: 1, open: true });
});

test("a small party does not overflow a team past six", () => {
	const current = slot([team(0, "EASY", 5)]);
	assert.deepEqual(assignTeam(current, 2, "EASY"), { kind: "create", seatIndex: 1, open: true });
	assert.deepEqual(assignTeam(current, 1, "EASY"), { kind: "join", seatIndex: 0 });
});

test("a new team fills the lowest free seat index", () => {
	const current = slot([team(0, "EASY", 6), team(2, "HARD", 6)]);
	assert.deepEqual(assignTeam(current, 4, "NORMAL"), { kind: "create", seatIndex: 1, open: false });
});

test("rejects when all four seats are taken and no merge is possible", () => {
	const full = slot([team(0, "EASY", 6), team(1, "EASY", 6), team(2, "HARD", 6), team(3, "NORMAL", 6)]);
	assert.deepEqual(assignTeam(full, 2, "EASY"), { kind: "reject", reason: "FULL" });
	assert.deepEqual(assignTeam(full, 5, "EASY"), { kind: "reject", reason: "FULL" });
});

test("merging still works when every seat is taken", () => {
	const current = slot([team(0, "EASY", 2), team(1, "EASY", 6), team(2, "HARD", 6), team(3, "NORMAL", 6)]);
	assert.deepEqual(assignTeam(current, 3, "EASY"), { kind: "join", seatIndex: 0 });
	assert.deepEqual(assignTeam(current, 4, "EASY"), { kind: "reject", reason: "FULL" });
});

test("rejects party sizes outside one to six", () => {
	assert.deepEqual(assignTeam(slot([]), 0, "EASY"), { kind: "reject", reason: "PARTY_SIZE" });
	assert.deepEqual(assignTeam(slot([]), 7, "EASY"), { kind: "reject", reason: "PARTY_SIZE" });
	assert.deepEqual(assignTeam(slot([]), 2.5, "EASY"), { kind: "reject", reason: "PARTY_SIZE" });
});

test("rejects a closed slot before anything else", () => {
	assert.deepEqual(assignTeam(slot([], true), 2, "EASY"), { kind: "reject", reason: "CLOSED" });
});

test("availability reports open with a free seat", () => {
	assert.deepEqual(slotAvailability(slot([]), 2, "EASY", false), { state: "open", remainingSeats: 6 });
});

test("availability reports few when only a merge is possible", () => {
	const current = slot([team(0, "EASY", 2), team(1, "EASY", 6), team(2, "HARD", 6), team(3, "NORMAL", 6)]);
	assert.deepEqual(slotAvailability(current, 2, "EASY", false), { state: "few", remainingSeats: 4 });
});

test("availability reports full, closed and past", () => {
	const full = slot([team(0, "EASY", 6), team(1, "EASY", 6), team(2, "HARD", 6), team(3, "NORMAL", 6)]);
	assert.deepEqual(slotAvailability(full, 2, "EASY", false), { state: "full", remainingSeats: 0 });
	assert.deepEqual(slotAvailability(slot([], true), 2, "EASY", false), { state: "closed", remainingSeats: 0 });
	assert.deepEqual(slotAvailability(slot([]), 2, "EASY", true), { state: "past", remainingSeats: 0 });
});

test("past takes precedence over closed", () => {
	assert.equal(slotAvailability(slot([], true), 2, "EASY", true).state, "past");
});

test("a slot with a free team seat stays open even when a merge would happen", () => {
	// 3名以下は空きチーム席があっても先に合流する。合流したこと自体は満席の印ではない。
	const current = slot([team(0, "EASY", 4), team(1, "EASY", 4, false), team(2, "HARD", 3)]);
	assert.deepEqual(assignTeam(current, 2, "EASY"), { kind: "join", seatIndex: 0 });
	assert.deepEqual(slotAvailability(current, 2, "EASY", false), { state: "open", remainingSeats: 6 });
});

test("few only once every team seat is taken", () => {
	const threeSeats = slot([team(0, "EASY", 2), team(1, "EASY", 6), team(2, "HARD", 6)]);
	assert.equal(slotAvailability(threeSeats, 2, "EASY", false).state, "open");
	const fourSeats = slot([...threeSeats.teams, team(3, "NORMAL", 6)]);
	assert.equal(slotAvailability(fourSeats, 2, "EASY", false).state, "few");
});
