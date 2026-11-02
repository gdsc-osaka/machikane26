const assert = require("node:assert/strict");
const test = require("node:test");
const { createHash } = require("node:crypto");
const { handleAdminRequest } = require("../src/http/admin.ts");
const { DEVELOPMENT_CONNECTION } = require("../src/config/connection.ts");
const { redeemJoinCode, verifyParticipantAccess } = require("../src/storage/participant-access.ts");
const { fakeD1, migratedDatabase } = require("./support/fake-d1.cjs");

const verifyStaff = async () => ({ ok: true, identity: { role: "STAFF_WEB" } });
const path = (sessionId = "s1", teamId = "A") => `/api/admin/sessions/${sessionId}/teams/${teamId}/participant-rescue`;
function request(pathname = path(), headers = {}) {
	return new Request(`http://localhost:8788${pathname}`, {
		method: "POST",
		headers: { Cookie: "machikane26_staff_session=fixture-staff", Origin: "http://localhost:3000", ...headers },
	});
}

/** Session s1 with team A already registered once (its Cookie lost) and team B never registered. */
function seeded(status = "PLAYING") {
	const db = migratedDatabase();
	db.prepare("INSERT INTO game_sessions VALUES ('s1', NULL, NULL, '2099-01-01T00:00:00.000Z', 'now', 'now')").run();
	for (const team of ["A", "B"]) db.prepare("INSERT INTO session_teams VALUES ('s1', ?, 'now')").run(team);
	db.prepare(`INSERT INTO participant_join_codes (join_code_hash, session_id, team_id, issued_at, expires_at)
		VALUES (?, 's1', 'A', '2026-10-27T00:00:00.000Z', '2099-01-01T00:00:00.000Z')`)
		.run(createHash("sha256").update("first-code").digest("hex"));
	const env = {
		game_server_db: fakeD1(db),
		GAME_STATE: { getByName: (name) => ({ getState: async () => (name === "s1" ? { sessionId: "s1", status } : null) }) },
	};
	return { db, env };
}

test("rescue QR needs Staff authentication and an allowed Origin", async () => {
	const env = { GAME_STATE: { getByName() { assert.fail("denied requests cannot reach the session"); } } };
	assert.equal((await handleAdminRequest(request(path(), { Cookie: "" }), env, DEVELOPMENT_CONNECTION, verifyStaff)).status, 401);
	assert.equal((await handleAdminRequest(request(), env, DEVELOPMENT_CONNECTION,
		async () => ({ ok: true, identity: { role: "PARTICIPANT_WEB" } }))).status, 403);
	assert.equal((await handleAdminRequest(request(path(), { Origin: "https://other.example" }), env, DEVELOPMENT_CONNECTION, verifyStaff)).status, 403);
	assert.equal((await handleAdminRequest(request(path("s1", "E")), env, DEVELOPMENT_CONNECTION, verifyStaff)).status, 400);
});

test("during play, a rescue QR re-registers a team that lost its Cookie and revokes the old Access", async () => {
	const { db, env } = seeded();
	try {
		const first = await redeemJoinCode(env.game_server_db, "first-code");
		assert.equal(first.ok, true);

		const before = Date.now();
		const response = await handleAdminRequest(request(), env, DEVELOPMENT_CONNECTION, verifyStaff);
		assert.equal(response.status, 200);
		assert.equal(response.headers.get("Cache-Control"), "no-store");
		const body = await response.json();
		assert.equal(body.sessionId, "s1");
		assert.equal(body.teamId, "A");
		const url = new URL(body.joinUrl);
		assert.equal(url.origin, "http://localhost:3000");
		assert.equal(url.pathname, "/join");
		// Short-lived: about five minutes, not the 25 minutes of an AR QR.
		const lifetime = Date.parse(body.expiresAt) - before;
		assert.ok(lifetime > 4 * 60 * 1000 && lifetime <= 5 * 60 * 1000 + 1000, `lifetime ${lifetime}`);

		const second = await redeemJoinCode(env.game_server_db, url.searchParams.get("code"));
		assert.equal(second.ok, true);
		assert.equal(second.teamId, "A");
		assert.deepEqual(await verifyParticipantAccess(env.game_server_db, first.accessToken), { ok: false, reason: "REVOKED" });
		assert.equal((await verifyParticipantAccess(env.game_server_db, second.accessToken)).ok, true);

		const audit = db.prepare("SELECT team_id, kind, type, payload FROM game_events").all();
		assert.deepEqual(audit.map((row) => ({ ...row })), [{
			team_id: "A", kind: "EVENT", type: "PARTICIPANT_RESCUE_QR_ISSUED", payload: JSON.stringify({ expiresAt: body.expiresAt }),
		}]);
		assert.ok(!audit[0].payload.includes(url.searchParams.get("code")));
	} finally { db.close(); }
});

test("each press issues a new code and only the newest works", async () => {
	const { db, env } = seeded("WAITING");
	try {
		assert.equal((await redeemJoinCode(env.game_server_db, "first-code")).ok, true);
		const codes = [];
		for (let i = 0; i < 2; i += 1) {
			const response = await handleAdminRequest(request(), env, DEVELOPMENT_CONNECTION, verifyStaff);
			assert.equal(response.status, 200);
			codes.push(new URL((await response.json()).joinUrl).searchParams.get("code"));
		}
		assert.notEqual(codes[0], codes[1]);
		assert.deepEqual(await redeemJoinCode(env.game_server_db, codes[0]), { ok: false, reason: "REVOKED" });
		assert.equal((await redeemJoinCode(env.game_server_db, codes[1])).ok, true);
	} finally { db.close(); }
});

test("rescue is refused for a team that never joined, a finished session and an unknown session", async () => {
	const finished = seeded("FINISHED");
	try {
		assert.equal((await redeemJoinCode(finished.env.game_server_db, "first-code")).ok, true);
		const response = await handleAdminRequest(request(), finished.env, DEVELOPMENT_CONNECTION, verifyStaff);
		assert.equal(response.status, 409);
		assert.deepEqual(await response.json(), { error: "SESSION_FINISHED" });
	} finally { finished.db.close(); }

	const { db, env } = seeded();
	try {
		const notJoined = await handleAdminRequest(request(path("s1", "B")), env, DEVELOPMENT_CONNECTION, verifyStaff);
		assert.equal(notJoined.status, 409);
		assert.deepEqual(await notJoined.json(), { error: "TEAM_NOT_JOINED" });
		const unknown = await handleAdminRequest(request(path("s2", "A")), env, DEVELOPMENT_CONNECTION, verifyStaff);
		assert.equal(unknown.status, 404);
		assert.deepEqual(await unknown.json(), { error: "SESSION_NOT_FOUND" });
		// Nothing was issued by the refused requests.
		assert.equal(db.prepare("SELECT COUNT(*) AS count FROM participant_join_codes").get().count, 1);
	} finally { db.close(); }
});
