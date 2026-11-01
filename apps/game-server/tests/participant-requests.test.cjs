const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { handleParticipantRequest } = require("../src/application/participant-requests.ts");
const { isMessage } = require("../src/protocol/transport.ts");
const { fakeD1, migratedDatabase } = require("./support/fake-d1.cjs");

const identity = { role: "PARTICIPANT_WEB", participantAccessId: "access-a", sessionId: "s1", teamId: "A", expiresAt: "2099-01-01T00:00:00Z" };

/** DO Storage (key/value API) in memory; transaction() runs the callback on the same map. */
function memoryStorage(initial = {}) {
	const values = new Map(Object.entries(initial).map(([key, value]) => [key, structuredClone(value)]));
	const api = {
		get: async (key) => structuredClone(values.get(key)),
		put: async (key, value) => {
			if (typeof key === "object") for (const [entry, item] of Object.entries(key)) values.set(entry, structuredClone(item));
			else values.set(key, structuredClone(value));
		},
		transaction: async (callback) => callback(api),
	};
	return { api, values };
}

function seededDb() {
	const db = migratedDatabase();
	db.prepare("INSERT INTO game_sessions VALUES ('s1', NULL, NULL, '2099-01-01T00:00:00.000Z', 'now', 'now')").run();
	db.prepare("INSERT INTO session_teams VALUES ('s1', 'A', 'now')").run();
	db.prepare("INSERT INTO observation_point_configs VALUES ('A-1', 'DEV', 'DEV', 'DEV')").run();
	// One answer row shared by every session and team (migration 0006).
	db.exec("DELETE FROM game_puzzle_configs WHERE id = 1");
	db.prepare(`INSERT INTO game_puzzle_configs (id, correct_observation_yaw, correct_wavelength, correct_sensitivity, correct_ra, correct_dec)
		VALUES (1, 210, 590, 'High', 200, -25)`).run();
	return db;
}

const session = (changes = {}) => ({ sessionId: "s1", status: "ACTIVE", phase: "OBSERVATION", stateVersion: 3, updatedAt: "2026-10-27T00:00:00Z", ...changes });
const team = (changes = {}) => ({
	teamId: "A", wavelength: null, sync: null, interferenceCleared: false, finalPuzzleUnlocked: false,
	coordinatesRevealed: false, ready: false, result: null, updatedAt: "2026-10-27T00:00:00Z", ...changes,
});
const request = (type, payload, requestId = randomUUID()) => ({
	protocolVersion: "0.1", type, requestId, sessionId: "s1", teamId: "A", timestamp: "2026-10-27T00:00:00Z", payload,
});
const run = (storage, db, message) => handleParticipantRequest({
	storage: storage.api, db: fakeD1(db), identity, sessionId: "s1", now: () => "2026-10-27T10:00:00.000Z",
}, message);

test("after the session ends every answer is refused and nothing is written (read-only after-story)", async () => {
	const db = seededDb();
	try {
		for (const [phase, message] of [
			["OBSERVATION", request("OBSERVATION_SUBMITTED", { pointId: "A-1", yaw: 210 })],
			["INTERFERENCE", request("INTERFERENCE_SETTINGS_SUBMITTED", { wavelength: 590, sensitivity: "High" })],
			["INTERFERENCE", request("COORDINATES_SUBMITTED", { coordinates: { ra: 200, dec: -25 } })],
		]) {
			const storage = memoryStorage({
				game_session_state: session({ status: "FINISHED", phase }),
				"team_state:A": team({ coordinatesRevealed: true, finalPuzzleUnlocked: true }),
			});
			const before = JSON.stringify([...storage.values]);
			const outcome = await run(storage, db, message);
			assert.equal(outcome.kind, "error");
			assert.equal(outcome.code, "INVALID_STATE");
			assert.equal(JSON.stringify([...storage.values]), before);
		}
		assert.equal(db.prepare("SELECT COUNT(*) AS count FROM observations").get().count, 0);
	} finally { db.close(); }
});

test("a resend whose DO record was lost is checked against the D1 row: same input replays, a different one is a CONFLICT", async () => {
	const db = seededDb();
	try {
		const requestId = randomUUID();
		// D1 saved the first attempt (yaw 90), then the DO record was lost before it was written.
		db.prepare(`INSERT INTO observations (observation_id, request_id, session_id, team_id, point_id, yaw, submitted_at)
			VALUES ('o-1', ?, 's1', 'A', 'A-1', 90, '2026-10-27T09:59:00.000Z')`).run(requestId);

		const changed = memoryStorage({ game_session_state: session() });
		const conflict = await run(changed, db, request("OBSERVATION_SUBMITTED", { pointId: "A-1", yaw: 210 }, requestId));
		assert.equal(conflict.code, "CONFLICT");
		assert.equal(changed.values.has(`processed_request:${requestId}`), false, "the different input must not be judged or recorded");

		const same = memoryStorage({ game_session_state: session() });
		const replay = await run(same, db, request("OBSERVATION_SUBMITTED", { pointId: "A-1", yaw: 90 }, requestId));
		assert.equal(replay.kind, "result");
		assert.deepEqual(replay.message.payload, { ok: true, observationId: "o-1", submittedAt: "2026-10-27T09:59:00.000Z", correct: false });
		assert.equal(db.prepare("SELECT COUNT(*) AS count FROM observations").get().count, 1);
	} finally { db.close(); }
});

test("a saved result is replayed for the same requestId and a changed body is a CONFLICT", async () => {
	const db = seededDb();
	try {
		const storage = memoryStorage({ game_session_state: session({ phase: "INTERFERENCE" }) });
		const message = request("INTERFERENCE_SETTINGS_SUBMITTED", { wavelength: 450, sensitivity: "High" });
		const first = await run(storage, db, message);
		const again = await run(storage, db, message);
		assert.deepEqual(again.message.payload, first.message.payload);
		assert.equal(again.message.stateVersion, first.message.stateVersion);
		assert.deepEqual(again.deliveries, []);
		const changed = await run(storage, db, { ...message, payload: { wavelength: 590, sensitivity: "High" } });
		assert.equal(changed.code, "CONFLICT");
	} finally { db.close(); }
});

test("correct interference settings clear the team, notify its AR and lock further input", async () => {
	const db = seededDb();
	try {
		const storage = memoryStorage({ game_session_state: session({ phase: "INTERFERENCE" }) });
		const outcome = await run(storage, db, request("INTERFERENCE_SETTINGS_SUBMITTED", { wavelength: 590, sensitivity: "High" }));
		assert.equal(isMessage(outcome.message), true);
		assert.deepEqual(outcome.message.payload, { ok: true, wavelength: 590, sensitivity: "High", interferenceCleared: true });
		assert.equal(outcome.message.stateVersion, 4);
		assert.deepEqual(outcome.deliveries.map((delivery) => [delivery.message.type, delivery.audiences[0].roles]), [["INTERFERENCE_CLEARED", ["AR"]]]);
		assert.equal(storage.values.get("team_state:A").interferenceCleared, true);
		const locked = await run(storage, db, request("INTERFERENCE_SETTINGS_SUBMITTED", { wavelength: 640, sensitivity: "Low" }));
		assert.equal(locked.code, "INVALID_STATE");
	} finally { db.close(); }
});

test("audit entries summarise outcomes without inputs or answers", async () => {
	const db = seededDb();
	try {
		const storage = memoryStorage({
			game_session_state: session({ phase: "INTERFERENCE" }),
			"team_state:A": team({ finalPuzzleUnlocked: true, coordinatesRevealed: true }),
		});
		const wrong = await run(storage, db, request("COORDINATES_SUBMITTED", { coordinates: { ra: 200, dec: 25 } }));
		const right = await run(storage, db, request("COORDINATES_SUBMITTED", { coordinates: { ra: 200, dec: -25 } }));
		assert.deepEqual(wrong.message.payload, { correct: false, raCorrect: true, decCorrect: false });
		assert.deepEqual(right.message.payload, { correct: true, raCorrect: true, decCorrect: true });
		assert.deepEqual(right.deliveries.map((delivery) => delivery.message.type), ["TEAM_READY"]);
		assert.deepEqual([...wrong.audit, ...right.audit].map((entry) => [entry.type, entry.outcome ?? null]),
			[["COORDINATES_SUBMITTED", "INCORRECT"], ["COORDINATES_SUBMITTED", "APPLIED"], ["TEAM_READY", null]]);
		// Only outcome summaries: no inputs or answers (a random requestId may contain any digits, so check fields).
		for (const entry of [...wrong.audit, ...right.audit]) {
			assert.deepEqual(Object.keys(entry.payload ?? {}).filter((key) => !["correct", "interferenceCleared"].includes(key)), []);
			assert.equal(JSON.stringify(entry.payload ?? {}).match(/200|-25/), null);
		}
	} finally { db.close(); }
});

test("the team's last observation and coordinates are kept for the Participant STATE_SYNC", async () => {
	const db = seededDb();
	try {
		const storage = memoryStorage({ game_session_state: session() });
		await run(storage, db, request("OBSERVATION_SUBMITTED", { pointId: "A-1", yaw: 90 }));
		assert.deepEqual(storage.values.get("participant_progress:A").observation, { yaw: 90, correct: false });
		await run(storage, db, request("OBSERVATION_SUBMITTED", { pointId: "A-1", yaw: 210 }));
		assert.deepEqual(storage.values.get("participant_progress:A").observation, { yaw: 210, correct: true });

		storage.values.set("game_session_state", session({ phase: "INTERFERENCE" }));
		storage.values.set("team_state:A", team({ finalPuzzleUnlocked: true, coordinatesRevealed: true }));
		await run(storage, db, request("COORDINATES_SUBMITTED", { coordinates: { ra: 200, dec: 25 } }));
		assert.deepEqual(storage.values.get("participant_progress:A"), {
			observation: { yaw: 210, correct: true },
			coordinatesSubmission: { coordinates: { ra: 200, dec: 25 }, raCorrect: true, decCorrect: false },
		});
	} finally { db.close(); }
});

test("observation yaw accepts ±10 degrees tolerance inclusive and handles 0/360 wrap-around", async () => {
	const db = seededDb();
	try {
		const storage = () => memoryStorage({ game_session_state: session() });

		// Default seededDb has correct_observation_yaw = 210
		for (const [yaw, expected] of [
			[200, true],
			[210, true],
			[220, true],
			[199, false],
			[221, false],
		]) {
			const outcome = await run(storage(), db, request("OBSERVATION_SUBMITTED", { pointId: "A-1", yaw }));
			assert.equal(outcome.message.payload.correct, expected, `yaw ${yaw} expected ${expected} for answer 210`);
		}

		// When configured correct_observation_yaw is 0
		db.prepare("UPDATE game_puzzle_configs SET correct_observation_yaw = 0 WHERE id = 1").run();
		for (const [yaw, expected] of [
			[0, true],
			[360, true],
			[10, true],
			[350, true],
			[11, false],
			[349, false],
		]) {
			const outcome = await run(storage(), db, request("OBSERVATION_SUBMITTED", { pointId: "A-1", yaw }));
			assert.equal(outcome.message.payload.correct, expected, `yaw ${yaw} expected ${expected} for answer 0`);
		}

		// When configured correct_observation_yaw is 360
		db.prepare("UPDATE game_puzzle_configs SET correct_observation_yaw = 360 WHERE id = 1").run();
		for (const [yaw, expected] of [
			[0, true],
			[360, true],
			[10, true],
			[350, true],
			[11, false],
			[349, false],
		]) {
			const outcome = await run(storage(), db, request("OBSERVATION_SUBMITTED", { pointId: "A-1", yaw }));
			assert.equal(outcome.message.payload.correct, expected, `yaw ${yaw} expected ${expected} for answer 360`);
		}
	} finally { db.close(); }
});

test("the answers are shared: any session and team is judged by game_puzzle_configs, and a missing row is a setup error", async () => {
	const db = seededDb();
	try {
		// A session and team with no per-team answer rows at all.
		db.prepare("INSERT INTO game_sessions VALUES ('s2', NULL, NULL, '2099-01-01T00:00:00.000Z', 'now', 'now')").run();
		db.prepare("INSERT INTO session_teams VALUES ('s2', 'C', 'now')").run();
		const other = { ...identity, participantAccessId: "access-c", sessionId: "s2", teamId: "C" };
		const storage = memoryStorage({ game_session_state: session({ sessionId: "s2", phase: "INTERFERENCE" }) });
		const message = { ...request("INTERFERENCE_SETTINGS_SUBMITTED", { wavelength: 590, sensitivity: "High" }), sessionId: "s2", teamId: "C" };
		const run2 = (input) => handleParticipantRequest({
			storage: storage.api, db: fakeD1(db), identity: other, sessionId: "s2", now: () => "2026-10-28T10:00:00.000Z",
		}, input);
		assert.equal((await run2(message)).message.payload.interferenceCleared, true);

		db.prepare("DELETE FROM game_puzzle_configs").run();
		storage.values.delete("team_state:C"); // an unanswered team, so the lock after clearing does not apply
		const missing = await run2({ ...message, requestId: randomUUID(), payload: { wavelength: 450, sensitivity: "Low" } });
		assert.equal(missing.code, "INTERNAL_ERROR");
		assert.equal(missing.retryable, false);
	} finally { db.close(); }
});
