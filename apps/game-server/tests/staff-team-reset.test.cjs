const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { handleStaffTeamReset } = require("../src/application/staff-team-reset.ts");
const { executeGameAction } = require("../src/storage/processed-requests.ts");
const { fakeD1, migratedDatabase } = require("./support/fake-d1.cjs");

const staff = { role: "STAFF_WEB", staffSessionId: "staff-01", expiresAt: "2099-01-01T00:00:00Z" };
const NOW = "2026-10-29T10:00:00.000Z";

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
	db.prepare("INSERT INTO session_teams VALUES ('s1', 'B', 'now')").run();
	// observations が観測孔への外部キーを持つので、これが無いと INSERT が通らない
	db.prepare("INSERT INTO observation_point_configs VALUES ('A-1', 'DEV', 'DEV', 'DEV')").run();
	return db;
}

const session = (changes = {}) => ({ sessionId: "s1", status: "ACTIVE", phase: "OBSERVATION", stateVersion: 3, updatedAt: NOW, ...changes });
const team = (changes = {}) => ({
	teamId: "A", wavelength: null, sync: null, interferenceCleared: false, finalPuzzleUnlocked: false,
	coordinatesRevealed: false, ready: false, result: null, updatedAt: NOW, ...changes,
});

/** Staffの要求。封筒の teamId は null で、対象は payload（#29） */
const request = (type, payload, requestId = randomUUID()) => ({
	protocolVersion: "0.1", type, requestId, sessionId: "s1", teamId: null, timestamp: NOW, payload,
});

const run = (storage, db, message) => handleStaffTeamReset({
	storage: storage.api, db: fakeD1(db), identity: staff, sessionId: "s1", now: () => NOW,
}, message);

test("reset removes the first reverse-trace time; old completion replay cannot restore it and a new completion records a new time", async () => {
  const db = seededDb();
  try {
    const storage = memoryStorage({ game_session_state: session({ phase: "INTERFERENCE" }),
      "team_state:A": team({ interferenceCleared: true, finalPuzzleUnlocked: true }) });
    const ar = { kind: "ar", principalId: "ar-A", sessionId: "s1", teamId: "A" };
    const operator = { kind: "operator", principalId: "operator", sessionId: "s1", teamId: null };
    const action = (kind, actor = ar) => ({ kind, requestId: randomUUID(), sessionId: "s1", teamId: "A", actor });
    const first = action("finalPuzzleCompleted");
    assert.equal((await executeGameAction(storage.api, first, "2026-10-29T10:03:00.000Z")).response.ok, true);
    assert.equal(storage.values.get("team_state:A").coordinatesRevealedAt, "2026-10-29T10:03:00.000Z");
    assert.equal((await run(storage, db, request("TEAM_RESET_REQUESTED", { teamId: "A" }))).kind, "result");
    assert.equal(storage.values.get("team_state:A").coordinatesRevealedAt, undefined);
    const replay = await executeGameAction(storage.api, first, "2026-10-29T10:04:00.000Z");
    assert.equal(replay.replayed, true);
    assert.equal(storage.values.get("team_state:A").coordinatesRevealedAt, undefined);
    assert.equal((await executeGameAction(storage.api, action("confirmInterferenceCleared", operator), NOW)).response.ok, true);
    assert.equal((await executeGameAction(storage.api, action("interferenceRemovalPresented"), NOW)).response.ok, true);
    assert.equal((await executeGameAction(storage.api, action("finalPuzzleCompleted"), "2026-10-29T10:05:00.000Z")).response.ok, true);
    assert.equal(storage.values.get("team_state:A").coordinatesRevealedAt, "2026-10-29T10:05:00.000Z");
  } finally { db.close(); }
});

test("teamリセットは現在の進捗だけを消し、観測履歴と処理済みrequestを残す", async () => {
	const db = seededDb();
	try {
		// リセット前に受理済みの要求。これが消えると、同じ requestId の再送が二重処理になる
		const keptRequestKey = "processed_request:r-a";
		const storage = memoryStorage({
			game_session_state: session({ phase: "INTERFERENCE" }),
			"team_state:A": team({ interferenceCleared: true, finalPuzzleUnlocked: true, wavelength: 590, sync: "High" }),
			"team_state:B": team({ teamId: "B", interferenceCleared: true }),
			"participant_progress:A": { observation: { yaw: 210, correct: true }, coordinatesSubmission: null },
			[keptRequestKey]: {
				requestId: "r-a", requestType: "OBSERVATION_OVERRIDE_REQUESTED", fingerprint: "f",
				stateVersion: 3, processedAt: NOW, result: { type: "OBSERVATION_OVERRIDE_REQUESTED_RESULT", payload: {} },
			},
		});
		for (const [teamId, observationId] of [["A", "o-a"], ["B", "o-b"]]) {
			db.prepare(`INSERT INTO observations (observation_id, request_id, session_id, team_id, point_id, yaw, submitted_at)
				VALUES (?, ?, 's1', ?, 'A-1', 210, 'now')`).run(observationId, `r-${observationId}`, teamId);
		}

		const before = storage.values.get("game_session_state").stateVersion;
		const reset = await run(storage, db, request("TEAM_RESET_REQUESTED", { teamId: "A" }));

		assert.deepEqual(reset.message.payload, { ok: true, teamId: "A" });
		assert.equal(reset.message.teamId, null, "要求の返事は封筒を null にする");
		// TEAM_RESET だけは封筒の teamId で対象を示す（#29 の P1 対応）
		const delivery = reset.deliveries[0];
		assert.equal(delivery.message.type, "TEAM_RESET");
		assert.equal(delivery.message.teamId, "A");
		assert.deepEqual(delivery.message.payload, { reset: true });
		assert.deepEqual(delivery.audiences, [
			{ scope: "team", teamId: "A", roles: ["PARTICIPANT_WEB", "AR"] },
			{ scope: "session", roles: ["STAFF_WEB"] },
		]);

		// フラグは初期化、phase は変えない
		assert.deepEqual(storage.values.get("team_state:A"), team({ updatedAt: NOW }));
		assert.equal(storage.values.get("game_session_state").phase, "INTERFERENCE");
		assert.equal(storage.values.get("game_session_state").stateVersion, before + 1);
		// 現在の回答は消すが、D1 の観測履歴は保存する
		assert.equal(db.prepare("SELECT COUNT(*) AS count FROM observations WHERE team_id = 'A'").get().count, 1);
		assert.deepEqual(storage.values.get("participant_progress:A"), { observation: null, coordinatesSubmission: null });
		// ほかのteamと処理済みrequestは残す
		assert.equal(db.prepare("SELECT COUNT(*) AS count FROM observations WHERE team_id = 'B'").get().count, 1);
		assert.equal(storage.values.get("team_state:B").interferenceCleared, true);
		assert.ok(storage.values.has(keptRequestKey));
	} finally { db.close(); }
});

test("リセットの再送や requestId 衝突は、その後に届いた観測を消さない", async () => {
	const db = seededDb();
	try {
		const storage = memoryStorage({ game_session_state: session(), "team_state:A": team() });
		const original = request("TEAM_RESET_REQUESTED", { teamId: "A" });
		assert.equal((await run(storage, db, original)).kind, "result");
		db.prepare(`INSERT INTO observations (observation_id, request_id, session_id, team_id, point_id, yaw, submitted_at)
			VALUES ('later', 'later-request', 's1', 'A', 'A-1', 210, 'now')`).run();
		storage.values.set("participant_progress:A", { observation: { yaw: 210, correct: true }, coordinatesSubmission: null });
		const version = storage.values.get("game_session_state").stateVersion;

		const replay = await run(storage, db, original);
		assert.equal(replay.kind, "result");
		assert.deepEqual(replay.deliveries, []);
		const collision = await run(storage, db, { ...original, payload: { teamId: "B" } });
		assert.equal(collision.kind, "error");
		assert.equal(collision.code, "CONFLICT");
		assert.equal(db.prepare("SELECT COUNT(*) AS count FROM observations WHERE observation_id = 'later'").get().count, 1);
		assert.deepEqual(storage.values.get("participant_progress:A").observation, { yaw: 210, correct: true });
		assert.equal(storage.values.get("game_session_state").stateVersion, version);
	} finally { db.close(); }
});

test("開始前または終了後のリセット拒否は観測を消さない", async () => {
	for (const state of [{ status: "WAITING" }, { phase: "FINISHED" }]) {
		const db = seededDb();
		try {
			db.prepare(`INSERT INTO observations (observation_id, request_id, session_id, team_id, point_id, yaw, submitted_at)
				VALUES ('kept', 'kept-request', 's1', 'A', 'A-1', 210, 'now')`).run();
			const storage = memoryStorage({ game_session_state: session(state), "team_state:A": team() });
			const outcome = await run(storage, db, request("TEAM_RESET_REQUESTED", { teamId: "A" }));
			assert.equal(outcome.kind, "error");
			assert.equal(outcome.code, "INVALID_STATE");
			assert.equal(db.prepare("SELECT COUNT(*) AS count FROM observations WHERE observation_id = 'kept'").get().count, 1);
		} finally { db.close(); }
	}
});

test("D1 が利用できなくても現在の進捗だけをリセットできる", async () => {
	const storage = memoryStorage({
		game_session_state: session(), "team_state:A": team({ interferenceCleared: true }),
		"participant_progress:A": { observation: { yaw: 210, correct: true }, coordinatesSubmission: null },
	});
	const db = { prepare() { throw new Error("D1 unavailable"); } };
	assert.equal((await run(storage, db, request("TEAM_RESET_REQUESTED", { teamId: "A" }))).kind, "result");
	assert.equal(storage.values.get("team_state:A").interferenceCleared, false);
	assert.equal(storage.values.get("participant_progress:A").observation, null);
});

