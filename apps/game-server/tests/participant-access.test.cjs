const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { createHash } = require("node:crypto");
const { readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { redeemJoinCode, verifyParticipantAccess } = require("../src/storage/participant-access.ts");

/** The subset of D1 used by storage/participant-access.ts, on node:sqlite. batch() is one transaction. */
function fakeD1(db) {
	const statement = (sql, values = []) => ({
		sql, values,
		bind: (...next) => statement(sql, next),
		first: async () => db.prepare(sql).get(...values) ?? null,
		run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }),
	});
	return {
		prepare: (sql) => statement(sql),
		batch: async (statements) => {
			db.exec("BEGIN");
			try {
				const results = statements.map(({ sql, values }) => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }));
				db.exec("COMMIT");
				return results;
			} catch (error) { db.exec("ROLLBACK"); throw error; }
		},
	};
}

function seededDatabase() {
	const db = new DatabaseSync(":memory:");
	const migrations = join(__dirname, "../migrations");
	for (const name of readdirSync(migrations).filter((file) => file.endsWith(".sql")).sort()) {
		db.exec(readFileSync(join(migrations, name), "utf8"));
	}
	db.prepare("INSERT INTO game_sessions VALUES ('s1', NULL, NULL, '2099-01-01T00:00:00.000Z', 'now', 'now')").run();
	db.prepare("INSERT INTO session_teams VALUES ('s1', 'A', 'now')").run();
	db.prepare(`INSERT INTO participant_join_codes (join_code_hash, session_id, team_id, issued_at, expires_at)
		VALUES (?, 's1', 'A', '2026-10-27T00:00:00.000Z', '2099-01-01T00:00:00.000Z')`)
		.run(createHash("sha256").update("join-code").digest("hex"));
	return db;
}

test("the same join code redeemed twice at the same millisecond: one success, one ALREADY_REDEEMED", async () => {
	const db = seededDatabase();
	try {
		const d1 = fakeD1(db);
		const now = Date.parse("2026-10-27T10:00:00.000Z");
		// Both requests read the code as unused before either batch runs (the reviewed race).
		const results = await Promise.all([redeemJoinCode(d1, "join-code", now), redeemJoinCode(d1, "join-code", now)]);
		const succeeded = results.filter((result) => result.ok);
		assert.equal(succeeded.length, 1);
		assert.deepEqual(results.filter((result) => !result.ok).map((result) => result.reason), ["ALREADY_REDEEMED"]);

		// The only active Access is the winner's, and its Cookie still works.
		const active = db.prepare("SELECT participant_access_id FROM participant_accesses WHERE revoked_at IS NULL").all();
		assert.deepEqual(active.map((row) => row.participant_access_id), [succeeded[0].participantAccessId]);
		const verified = await verifyParticipantAccess(d1, succeeded[0].accessToken, now);
		assert.equal(verified.ok, true);
	} finally { db.close(); }
});

test("a later join code for the team revokes the previous Access and issues exactly one new one", async () => {
	const db = seededDatabase();
	try {
		const d1 = fakeD1(db);
		const first = await redeemJoinCode(d1, "join-code", Date.parse("2026-10-27T10:00:00.000Z"));
		db.prepare(`INSERT INTO participant_join_codes (join_code_hash, session_id, team_id, issued_at, expires_at)
			VALUES (?, 's1', 'A', '2026-10-27T00:00:00.000Z', '2099-01-01T00:00:00.000Z')`)
			.run(createHash("sha256").update("second-code").digest("hex"));
		const second = await redeemJoinCode(d1, "second-code", Date.parse("2026-10-27T10:05:00.000Z"));
		assert.equal(first.ok && second.ok, true);
		assert.equal((await verifyParticipantAccess(d1, first.accessToken)).reason, "REVOKED");
		assert.equal((await verifyParticipantAccess(d1, second.accessToken)).ok, true);
	} finally { db.close(); }
});
