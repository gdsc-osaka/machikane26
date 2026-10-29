// Real workerd + local D1: login, WebSocket admission and revocation of an open socket.
import assert from "node:assert/strict";
import { connectClient } from "./support/websocket-client.mjs";

const baseUrl = "http://127.0.0.1:8788";
const origin = "http://localhost:3000";
const sessionId = `staff-login-${Date.now()}`;
const endpoint = `${baseUrl}/api/auth/staff`;
const login = (password) => fetch(`${endpoint}/login`, {
	method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
	body: JSON.stringify({ password }),
});

assert.equal((await login("wrong-password")).status, 401);
const response = await login("local-staff-password");
assert.equal(response.status, 200);
const cookie = response.headers.get("set-cookie")?.split(";")[0];
assert.match(cookie ?? "", /^machikane26_staff_session=/);

const client = await connectClient(baseUrl, `role=STAFF_WEB&sessionId=${sessionId}`, { Origin: origin, Cookie: cookie });
try {
	assert.equal((await client.wait("STATE_SYNC")).payload.role, "STAFF_WEB");
	const logout = await fetch(`${endpoint}/logout`, { method: "POST", headers: { Origin: origin, Cookie: cookie } });
	assert.equal(logout.status, 204);
	client.socket.send(JSON.stringify({
		protocolVersion: "0.1", type: "STATE_SYNC_REQUESTED", requestId: crypto.randomUUID(),
		sessionId, teamId: null, timestamp: new Date().toISOString(), payload: {},
	}));
	assert.equal(await client.closed, 1008);
	await assert.rejects(() => connectClient(baseUrl, `role=STAFF_WEB&sessionId=${sessionId}`, { Origin: origin, Cookie: cookie }), /Upgrade rejected: 401/);
	console.log("PASS: Staff login, WebSocket admission, logout and live-socket revocation");
} finally {
	client.socket.close();
}
