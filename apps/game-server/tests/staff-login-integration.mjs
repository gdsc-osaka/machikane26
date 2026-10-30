// Real workerd + local D1: login, session check, WebSocket admission and revocation of an open socket.
import assert from "node:assert/strict";
import { connectClient } from "./support/websocket-client.mjs";

const baseUrl = "http://127.0.0.1:8788";
const origin = "http://localhost:3000";
const sessionId = `staff-login-${Date.now()}`;
const endpoint = `${baseUrl}/api/auth/staff`;
assert.equal((await fetch(`${endpoint}/session`)).status, 401);
const login = (password) => fetch(`${endpoint}/login`, {
	method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
	body: JSON.stringify({ password }),
});
const session = (cookie) => fetch(`${endpoint}/session`, { headers: cookie ? { Cookie: cookie } : {} });

assert.equal((await session(null)).status, 401);
assert.equal((await login("wrong-password")).status, 401);
const response = await login("local-staff-password");
assert.equal(response.status, 200);
const { expiresAt } = await response.json();
const cookie = response.headers.get("set-cookie")?.split(";")[0];
assert.match(cookie ?? "", /^machikane26_staff_session=/);
const live = await session(cookie);
assert.equal(live.status, 200);
assert.equal(live.headers.get("cache-control"), "no-store");
assert.deepEqual(await live.json(), { expiresAt });

const client = await connectClient(baseUrl, `role=STAFF_WEB&sessionId=${sessionId}`, { Origin: origin, Cookie: cookie });
try {
	assert.equal((await client.wait("STATE_SYNC")).payload.role, "STAFF_WEB");
	const logout = await fetch(`${endpoint}/logout`, { method: "POST", headers: { Origin: origin, Cookie: cookie } });
	assert.equal(logout.status, 204);
	assert.equal((await session(cookie)).status, 401);
	client.socket.send(JSON.stringify({
		protocolVersion: "0.1", type: "STATE_SYNC_REQUESTED", requestId: crypto.randomUUID(),
		sessionId, teamId: null, timestamp: new Date().toISOString(), payload: {},
	}));
	assert.equal(await client.closed, 1008);
	await assert.rejects(() => connectClient(baseUrl, `role=STAFF_WEB&sessionId=${sessionId}`, { Origin: origin, Cookie: cookie }), /Upgrade rejected: 401/);
	console.log("PASS: Staff login, session check, WebSocket admission, logout and live-socket revocation");
} finally {
	client.socket.close();
}
