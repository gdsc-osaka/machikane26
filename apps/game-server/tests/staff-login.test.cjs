const test = require("node:test");
const assert = require("node:assert/strict");
const { pbkdf2Sync } = require("node:crypto");
const { handleStaffLogin, handleStaffLogout, handleStaffSession, STAFF_LOGIN_PATH, STAFF_LOGOUT_PATH, STAFF_SESSION_PATH } = require("../src/http/staff-login.ts");
const { createStaffSession, verifyStaffSession, revokeStaffSession, revokeAllStaffSessions } = require("../src/storage/staff-session.ts");
const { sha256Hex } = require("../src/auth/tokens.ts");
const { PRODUCTION_CONNECTION: production, WEB_COOKIE_NAMES, cookieValue } = require("../src/config/connection.ts");
const { d1WebSessionVerifier } = require("../src/auth/d1-web-session.ts");

const PASSWORD = "festival-staff-2026";
const now = Date.parse("2026-11-01T09:00:00Z");
const salt = Buffer.from("staff-test-salt-2026");
const passwordHash = `pbkdf2-sha256$1000$${salt.toString("base64url")}$${pbkdf2Sync(PASSWORD, salt, 1000, 32, "sha256").toString("base64url")}`;

/** Minimal D1 stand-in: one table, matching only the statements this flow issues. */
function fakeDb() {
	const rows = [];
	const run = (sql, args) => {
		if (sql.includes("INSERT INTO staff_sessions")) {
			const [staff_session_id, session_token_hash, issued_at, expires_at] = args;
			rows.push({ staff_session_id, session_token_hash, issued_at, expires_at, revoked_at: null });
			return { meta: { changes: 1 } };
		}
		if (sql.includes("UPDATE staff_sessions") && sql.includes("session_token_hash = ?")) {
			const [revoked_at, hash] = args;
			const target = rows.filter((r) => r.session_token_hash === hash && r.revoked_at === null);
			for (const row of target) row.revoked_at = revoked_at;
			return { meta: { changes: target.length } };
		}
		if (sql.includes("UPDATE staff_sessions")) {
			const [revoked_at, cutoff] = args;
			const target = rows.filter((r) => r.revoked_at === null && Date.parse(r.expires_at) > Date.parse(cutoff));
			for (const row of target) row.revoked_at = revoked_at;
			return { meta: { changes: target.length } };
		}
		throw new Error(`unexpected SQL: ${sql}`);
	};
	const first = (sql, args) => {
		assert.ok(sql.includes("SELECT staff_session_id"));
		return rows.find((r) => r.session_token_hash === args[0]) ?? null;
	};
	return {
		rows,
		prepare(sql) {
			return { bind: (...args) => ({ run: async () => run(sql, args), first: async () => first(sql, args) }) };
		},
	};
}

async function env(overrides = {}) {
	return { game_server_db: fakeDb(), STAFF_PASSWORD_HASH: passwordHash, ...overrides };
}

function loginRequest(body = { password: PASSWORD }, overrides = {}) {
	return new Request(`${production.webOrigin}${STAFF_LOGIN_PATH}`, {
		method: "POST",
		headers: { Origin: production.webOrigin, ...overrides },
		body: typeof body === "string" ? body : JSON.stringify(body),
	});
}

test("session check returns only expiry for a live Cookie and fails closed otherwise", async () => {
	const runtime = await env();
	const issued = await createStaffSession(runtime.game_server_db);
	const request = (cookie, method = "GET") => new Request(`${production.webOrigin}${STAFF_SESSION_PATH}`, {
		method,
		headers: cookie ? { Cookie: `${WEB_COOKIE_NAMES.STAFF_WEB}=${cookie}` } : {},
	});
	const valid = await handleStaffSession(request(issued.sessionToken), runtime);
	assert.equal(valid.status, 200);
	assert.deepEqual(await valid.json(), { expiresAt: issued.expiresAt });
	assert.equal(valid.headers.get("Cache-Control"), "no-store");
	for (const cookie of [null, "wrong-token"]) {
		const response = await handleStaffSession(request(cookie), runtime);
		assert.equal(response.status, 401);
		assert.deepEqual(await response.json(), { error: "UNAUTHENTICATED" });
	}
	await revokeStaffSession(runtime.game_server_db, issued.sessionToken);
	assert.equal((await handleStaffSession(request(issued.sessionToken), runtime)).status, 401);
	const expired = await createStaffSession(runtime.game_server_db);
	runtime.game_server_db.rows.at(-1).expires_at = new Date(Date.now() - 1).toISOString();
	assert.equal((await handleStaffSession(request(expired.sessionToken), runtime)).status, 401);
	const unavailable = await handleStaffSession(request(issued.sessionToken), {
		game_server_db: { prepare() { throw new Error("private database detail"); } },
	});
	assert.equal(unavailable.status, 503);
	assert.deepEqual(await unavailable.json(), { error: "UNAVAILABLE" });
	const wrongMethod = await handleStaffSession(request(null, "POST"), runtime);
	assert.equal(wrongMethod.status, 405);
	assert.equal(wrongMethod.headers.get("Allow"), "GET");
});

test("login issues an HttpOnly Cookie that the verifier then accepts", async () => {
	const runtime = await env();
	const response = await handleStaffLogin(loginRequest(), runtime, production);
	assert.equal(response.status, 200);

	const setCookie = response.headers.get("Set-Cookie");
	const token = cookieValue(setCookie.split(";")[0], WEB_COOKIE_NAMES.STAFF_WEB);
	assert.ok(token.length > 0);
	for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) {
		assert.ok(setCookie.includes(attribute), `${attribute} missing from ${setCookie}`);
	}
	// Only the hash is stored, never the Cookie value itself.
	assert.equal(runtime.game_server_db.rows.length, 1);
	assert.equal(runtime.game_server_db.rows[0].session_token_hash, await sha256Hex(token));
	assert.equal(JSON.stringify(runtime.game_server_db.rows).includes(token), false);

	const verified = await d1WebSessionVerifier(runtime)({ role: "STAFF_WEB", token });
	assert.equal(verified.ok, true);
	assert.equal(verified.identity.role, "STAFF_WEB");
	assert.equal(verified.identity.staffSessionId, runtime.game_server_db.rows[0].staff_session_id);
	// The identity carries no token and no raw row.
	assert.deepEqual(Object.keys(verified.identity).sort(), ["expiresAt", "role", "staffSessionId"]);
});

test("the Cookie expires 10 hours after it is issued", async () => {
	const db = fakeDb();
	const session = await createStaffSession(db, now);
	assert.equal(session.expiresAt, new Date(now + 10 * 60 * 60 * 1000).toISOString());
	assert.equal((await verifyStaffSession(db, session.sessionToken, now + 9 * 60 * 60 * 1000)).ok, true);
	assert.equal((await verifyStaffSession(db, session.sessionToken, now + 10 * 60 * 60 * 1000)).reason, "EXPIRED");
});

test("a wrong password, a missing Secret and a foreign Origin are all refused without a Cookie", async () => {
	const cases = [
		[loginRequest({ password: "wrong" }), await env(), 401],
		[loginRequest({ password: "" }), await env(), 400],
		[loginRequest("not json"), await env(), 400],
		[loginRequest({}), await env(), 400],
		[loginRequest(), await env({ STAFF_PASSWORD_HASH: undefined }), 503],
		[loginRequest(), await env({ STAFF_PASSWORD_HASH: "" }), 503],
		[loginRequest(), await env({ STAFF_PASSWORD_HASH: "   " }), 503],
		[loginRequest({ password: PASSWORD }, { Origin: "https://evil.example" }), await env(), 403],
		[loginRequest({ password: PASSWORD }, { Origin: "" }), await env(), 403],
	];
	for (const [request, runtime, status] of cases) {
		const response = await handleStaffLogin(request, runtime, production);
		assert.equal(response.status, status, `${await response.clone().text()}`);
		assert.equal(response.headers.has("Set-Cookie"), false);
		assert.equal(runtime.game_server_db.rows.length, 0);
	}
});

test("production login fails closed without a limiter and limits each requester independently", async () => {
	const missing = await env({ APP_ENV: "production" });
	assert.equal((await handleStaffLogin(loginRequest(), missing, production)).status, 503);
	const keys = [];
	const limited = await env({ APP_ENV: "production", STAFF_LOGIN_LIMITER: { limit: async ({ key }) => {
		keys.push(key);
		return { success: !key.endsWith("192.0.2.1") };
	} } });
	const attacker = loginRequest(undefined, { "CF-Connecting-IP": "192.0.2.1" });
	const response = await handleStaffLogin(attacker, limited, production);
	assert.equal(response.status, 429);
	assert.equal(response.headers.get("Retry-After"), "60");
	assert.equal((await handleStaffLogin(loginRequest(undefined, { "CF-Connecting-IP": "192.0.2.2" }), limited, production)).status, 200);
	assert.deepEqual(keys, ["staff-login:192.0.2.1", "staff-login:192.0.2.2"]);
});

test("login rejects a GET and a body over the size limit", async () => {
	const runtime = await env();
	const get = new Request(`${production.webOrigin}${STAFF_LOGIN_PATH}`, { headers: { Origin: production.webOrigin } });
	assert.equal((await handleStaffLogin(get, runtime, production)).status, 405);
	const huge = loginRequest({ password: "a".repeat(2048) });
	assert.equal((await handleStaffLogin(huge, runtime, production)).status, 400);
	assert.equal(runtime.game_server_db.rows.length, 0);
});

test("the PBKDF2 password hash accepts surrounding whitespace and refuses legacy SHA-256", async () => {
	for (const stored of [passwordHash, ` ${passwordHash} `, `${passwordHash}\n`]) {
		const runtime = await env({ STAFF_PASSWORD_HASH: stored });
		assert.equal((await handleStaffLogin(loginRequest(), runtime, production)).status, 200);
	}
	const legacy = await env({ STAFF_PASSWORD_HASH: await sha256Hex(PASSWORD) });
	assert.equal((await handleStaffLogin(loginRequest(), legacy, production)).status, 401);
});

test("logout revokes the session and clears the Cookie; the old token stops working", async () => {
	const runtime = await env();
	const token = cookieValue(
		(await handleStaffLogin(loginRequest(), runtime, production)).headers.get("Set-Cookie").split(";")[0],
		WEB_COOKIE_NAMES.STAFF_WEB,
	);
	const response = await handleStaffLogout(new Request(`${production.webOrigin}${STAFF_LOGOUT_PATH}`, {
		method: "POST",
		headers: { Origin: production.webOrigin, Cookie: `${WEB_COOKIE_NAMES.STAFF_WEB}=${token}` },
	}), runtime, production);
	assert.equal(response.status, 204);
	assert.ok(response.headers.get("Set-Cookie").includes("Max-Age=0"));
	assert.equal((await verifyStaffSession(runtime.game_server_db, token)).reason, "REVOKED");
});

test("logout succeeds without a Cookie so a stale browser can always sign out", async () => {
	const runtime = await env();
	const response = await handleStaffLogout(new Request(`${production.webOrigin}${STAFF_LOGOUT_PATH}`, {
		method: "POST", headers: { Origin: production.webOrigin },
	}), runtime, production);
	assert.equal(response.status, 204);
	assert.ok(response.headers.get("Set-Cookie").includes("Max-Age=0"));
});

test("logout reports D1 revocation failure instead of claiming success", async () => {
	const runtime = await env();
	const token = cookieValue(
		(await handleStaffLogin(loginRequest(), runtime, production)).headers.get("Set-Cookie").split(";")[0],
		WEB_COOKIE_NAMES.STAFF_WEB,
	);
	const db = runtime.game_server_db;
	const prepare = db.prepare;
	db.prepare = (sql) => {
		if (sql.includes("UPDATE staff_sessions")) throw new Error("D1 unavailable");
		return prepare(sql);
	};
	const response = await handleStaffLogout(new Request(`${production.webOrigin}${STAFF_LOGOUT_PATH}`, {
		method: "POST", headers: { Origin: production.webOrigin, Cookie: `${WEB_COOKIE_NAMES.STAFF_WEB}=${token}` },
	}), runtime, production);
	assert.equal(response.status, 503);
	assert.equal(response.headers.has("Set-Cookie"), false);
	assert.equal((await verifyStaffSession(db, token)).ok, true);
});

test("an unknown token is UNAUTHENTICATED, and revoking one is not an error", async () => {
	const db = fakeDb();
	assert.equal((await verifyStaffSession(db, "never-issued")).reason, "UNAUTHENTICATED");
	await revokeStaffSession(db, "never-issued");
	assert.equal(db.rows.length, 0);
});

test("rotating the shared credential revokes every live session", async () => {
	const db = fakeDb();
	const live = [await createStaffSession(db, now), await createStaffSession(db, now)];
	assert.equal(await revokeAllStaffSessions(db, now), 2);
	for (const session of live) {
		assert.equal((await verifyStaffSession(db, session.sessionToken, now)).reason, "REVOKED");
	}
	assert.equal(await revokeAllStaffSessions(db, now), 0);
});

test("a D1 failure during login is UNAVAILABLE and leaks no exception text", async () => {
	const runtime = await env();
	runtime.game_server_db.prepare = () => { throw new Error("d1-connection-string-secret"); };
	const response = await handleStaffLogin(loginRequest(), runtime, production);
	assert.equal(response.status, 503);
	const text = await response.text();
	assert.equal(JSON.parse(text).error, "UNAVAILABLE");
	assert.equal(text.includes("d1-connection-string-secret"), false);
	assert.equal(response.headers.has("Set-Cookie"), false);
});
