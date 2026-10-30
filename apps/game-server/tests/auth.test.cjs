const test = require("node:test");
const assert = require("node:assert/strict");
const { authenticateWebConnection } = require("../src/auth/web-session.ts");
const { isAuthenticatedIdentity } = require("../src/auth/identity.ts");
const { PRODUCTION_CONNECTION: production, DEVELOPMENT_CONNECTION: development, connectionConfig, sessionCookieAttributes, WEB_COOKIE_NAMES } = require("../src/config/connection.ts");
const { INTERNAL_WEB_CONNECTION_HEADER: internalHeader, readWebConnection, requestForDurableObject, receivesSessionEvent, receivesTeamEvent, getAttachment } = require("../src/websocket/connection.ts");
const { createWorker } = require("../src/worker.ts");

const now = Date.parse("2026-10-17T00:00:00Z");
const participant = {
	role: "PARTICIPANT_WEB", participantAccessId: "access-01", sessionId: "session-01", teamId: "A",
	expiresAt: "2027-01-01T00:00:00Z",
};
const staff = { role: "STAFF_WEB", staffSessionId: "staff-01", expiresAt: participant.expiresAt };
const accepted = (identity) => async () => ({ ok: true, identity });
function request(query = "role=PARTICIPANT_WEB", overrides = {}) {
	return new Request(`https://machi26.gdgoc-osaka.jp/ws?${query}`, {
		headers: { Origin: production.webOrigin, Cookie: `${WEB_COOKIE_NAMES.PARTICIPANT_WEB}=test-token`, Upgrade: "websocket", ...overrides },
	});
}

test("Participant routing comes from the verified Cookie, not client query fields", async () => {
	const result = await authenticateWebConnection(request(), production, accepted(participant), now);
	assert.deepEqual(result, { ok: true, connection: { sessionId: "session-01", identity: participant } });
	for (const suffix of ["&sessionId=session-other", "&teamId=B"]) {
		assert.equal((await authenticateWebConnection(request(`role=PARTICIPANT_WEB${suffix}`), production, accepted(participant), now)).status, 403);
	}
});

test("Cookie selection is role-specific even when both Web Cookies exist", async () => {
	const seen = [];
	const verify = async (credential) => { seen.push(credential); return { ok: true, identity: staff }; };
	const result = await authenticateWebConnection(request("role=STAFF_WEB&sessionId=selected-session", {
		Cookie: `${WEB_COOKIE_NAMES.STAFF_WEB}=staff-token; ${WEB_COOKIE_NAMES.PARTICIPANT_WEB}=participant-token`,
	}), production, verify, now);
	assert.equal(result.ok, true);
	assert.equal(result.connection.sessionId, "selected-session");
	assert.deepEqual(seen, [{ role: "STAFF_WEB", token: "staff-token" }]);
});

test("Staff must select a valid session, and a query cannot promote Participant identity", async () => {
	const staffCookie = { Cookie: `${WEB_COOKIE_NAMES.STAFF_WEB}=staff-token` };
	assert.equal((await authenticateWebConnection(request("role=STAFF_WEB", staffCookie), production, accepted(staff), now)).status, 400);
	assert.equal((await authenticateWebConnection(request("role=STAFF_WEB&sessionId=session-01", staffCookie), production, accepted(participant), now)).status, 403);
});

test("missing/duplicate auth Cookies do not reach the verifier", async () => {
	let calls = 0;
	const verify = async () => { calls++; return { ok: true, identity: participant }; };
	for (const cookie of ["", `${WEB_COOKIE_NAMES.PARTICIPANT_WEB}=one; ${WEB_COOKIE_NAMES.PARTICIPANT_WEB}=two`]) {
		assert.equal((await authenticateWebConnection(request(undefined, { Cookie: cookie }), production, verify, now)).status, 401);
	}
	assert.equal(calls, 0);
});

test("production Origins are exact; localhost is explicitly development-only", async () => {
	for (const origin of ["", "null", "http://localhost:3000", "https://machi26.gdgoc-osaka.jp.evil.example"]) {
		assert.equal((await authenticateWebConnection(request(undefined, { Origin: origin }), production, accepted(participant), now)).status, 403);
	}
	assert.equal((await authenticateWebConnection(request(undefined, { Origin: "http://localhost:3000" }), development, accepted(participant), now)).ok, true);
	assert.equal(connectionConfig(undefined), production);
	assert.equal(connectionConfig("invalid"), production);
	assert.equal(connectionConfig("development"), development);
	// A phone's LAN Origin is allowed and becomes the origin of the QR join URL, in development only.
	const lan = connectionConfig("development", "http://192.168.0.10:3000, not-an-origin");
	assert.equal(lan.webOrigin, "http://192.168.0.10:3000");
	assert.deepEqual(lan.allowedWebOrigins, [...development.allowedWebOrigins, "http://192.168.0.10:3000"]);
	assert.equal(connectionConfig(undefined, "http://192.168.0.10:3000"), production);
});

test("expiry at the boundary, revoked sessions, unavailable verifier, and exceptions fail closed", async () => {
	assert.equal((await authenticateWebConnection(request(), production, accepted({ ...participant, expiresAt: new Date(now).toISOString() }), now)).reason, "EXPIRED");
	for (const [reason, status] of [["REVOKED", 401], ["EXPIRED", 401], ["UNAUTHENTICATED", 401], ["UNAVAILABLE", 503]]) {
		assert.deepEqual(await authenticateWebConnection(request(), production, async () => ({ ok: false, reason }), now), { ok: false, status, reason });
	}
	assert.deepEqual(await authenticateWebConnection(request(), production, async () => { throw new Error("private token"); }, now), { ok: false, status: 503, reason: "UNAVAILABLE" });
});

test("internal identity validation rejects partial assignments and malformed expiry", () => {
	assert.equal(isAuthenticatedIdentity({ ...participant, expiresAt: "invalid" }), false);
	assert.equal(isAuthenticatedIdentity({ role: "AR", clientId: "ar-01", expiresAt: null, assignment: { sessionId: "session-01", teamId: null } }), false);
	assert.equal(isAuthenticatedIdentity({ role: "AR", clientId: "ar-01", expiresAt: null, assignment: null }), true);
	assert.equal(isAuthenticatedIdentity({ role: "HARDWARE", clientId: "hw-01", expiresAt: null }), true);
});

test("public identity headers are erased and verified context contains no raw Cookie", () => {
	const forged = request(undefined, { [internalHeader]: JSON.stringify({ sessionId: "attacker", identity: staff }) });
	const deviceForward = requestForDurableObject(forged);
	assert.equal(deviceForward.headers.has(internalHeader), false);
	assert.equal(deviceForward.headers.has("Cookie"), false);
	const forward = requestForDurableObject(forged, { sessionId: participant.sessionId, identity: participant });
	assert.deepEqual(readWebConnection(forward), { sessionId: participant.sessionId, identity: participant });
	assert.equal(forward.headers.has("Cookie"), false);
});

test("serialized attachment recovers identity and event recipients respect session, role and expiry", () => {
	const attachment = { sessionId: "session-01", requestedTeamId: null, identity: participant };
	assert.deepEqual(getAttachment({ deserializeAttachment: () => structuredClone(attachment) }), attachment);
	assert.equal(receivesSessionEvent(attachment, "session-01", ["PARTICIPANT_WEB"], now), true);
	assert.equal(receivesSessionEvent(attachment, "session-other", ["PARTICIPANT_WEB"], now), false);
	assert.equal(receivesSessionEvent(attachment, "session-01", ["STAFF_WEB"], now), false);
	assert.equal(receivesTeamEvent(attachment, "session-01", "A", ["PARTICIPANT_WEB"], now), true);
	assert.equal(receivesTeamEvent(attachment, "session-01", "B", ["PARTICIPANT_WEB"], now), false);
	assert.equal(receivesSessionEvent(attachment, "session-01", ["PARTICIPANT_WEB"], Date.parse(participant.expiresAt)), false);
	assert.equal(receivesSessionEvent({ ...attachment, identity: { role: "AR", clientId: "ar-01", assignment: null, expiresAt: null } }, "session-01", ["AR"], now), false);
});

test("Cookie contract is host-only, HttpOnly, with Secure only in production", () => {
	assert.equal(sessionCookieAttributes(production), "Path=/; HttpOnly; SameSite=Lax; Secure");
	assert.equal(sessionCookieAttributes(development), "Path=/; HttpOnly; SameSite=Lax");
});

test("Worker accepts injected server-side verifier and routes only the verified identity", async () => {
	const forwarded = [];
	const env = { GAME_STATE: { getByName: (sessionId) => ({ fetch: async (req) => { forwarded.push([sessionId, readWebConnection(req)]); return new Response("accepted"); } }) } };
	const worker = createWorker(accepted(participant));
	assert.equal((await worker.fetch(request(), env)).status, 200);
	assert.deepEqual(forwarded, [["session-01", { sessionId: "session-01", identity: participant }]]);
	assert.equal((await worker.fetch(request("role=PARTICIPANT_WEB&sessionId=other"), env)).status, 403);
	assert.equal(forwarded.length, 1);
});

test("default Worker never accepts test credentials or public identity headers", async () => {
	const env = { GAME_STATE: { getByName: () => { throw new Error("must not reach DO"); } } };
	assert.equal((await createWorker().fetch(request(), env)).status, 503);
	assert.equal((await createWorker().fetch(request("sessionId=session-01", { [internalHeader]: JSON.stringify({ sessionId: "session-01", identity: staff }) }), env)).status, 400);
});

test("production Worker never enables test routes even with legacy test variables", async () => {
  const env = {
    TEST_SIGNAL_ENABLED: "true", TEST_SIGNAL_TOKEN: "old-test-token",
    GAME_STATE: { getByName: () => { throw new Error("must not reach DO"); } },
  };
  const request = new Request("https://example.com/_test/sessions/session-01/interference/start", {
    method: "POST", headers: { "X-Test-Signal-Token": "old-test-token" },
  });
  assert.equal((await createWorker().fetch(request, env)).status, 404);
});

test("Staff password: the hash script's format verifies; wrong, malformed or missing hashes fail closed", async () => {
	const { execFileSync } = require("node:child_process");
	const { resolve } = require("node:path");
	const { verifyStaffPassword } = require("../src/auth/staff-password.ts");
	const hash = execFileSync(process.execPath, [resolve(__dirname, "../scripts/hash-staff-password.mjs"), "--stdin"], { encoding: "utf8", input: "correct horse" }).trim();
	assert.equal(await verifyStaffPassword("correct horse", hash), true);
	assert.equal(await verifyStaffPassword("correct horsE", hash), false);
	assert.equal(await verifyStaffPassword("", hash), false);
	assert.equal(await verifyStaffPassword("correct horse", undefined), false);
	assert.equal(await verifyStaffPassword("correct horse", hash.replace("pbkdf2-sha256", "sha1")), false);
	assert.equal(await verifyStaffPassword("correct horse", hash.replace("$100000$", "$1000000$")), false);
});
