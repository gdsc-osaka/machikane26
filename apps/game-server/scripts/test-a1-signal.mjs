import assert from "node:assert/strict";
import WebSocket from "ws";
import { setTimeout as delay } from "node:timers/promises";

const baseUrl = process.env.A1_TEST_SERVER_URL ?? "http://127.0.0.1:8788";
const sessionId = `a1-${Date.now()}`;
const sockets = [];

async function connect(query, headers = {}) {
	const socket = new WebSocket(`${baseUrl.replace(/^http/, "ws")}/ws?${query}`, { headers });
	sockets.push(socket);
	const queue = [];
	const waiters = [];
	socket.on("message", (data) => {
		const message = JSON.parse(data.toString());
		const index = waiters.findIndex((waiter) => waiter.type === message.type);
		if (index < 0) { queue.push(message); return; }
		const [waiter] = waiters.splice(index, 1);
		clearTimeout(waiter.timeout);
		waiter.resolve(message);
	});
	await new Promise((resolve, reject) => {
		const timeout = setTimeout(() => reject(new Error("Connection timed out")), 5_000);
		socket.once("open", () => { clearTimeout(timeout); resolve(); });
		socket.once("error", (error) => { clearTimeout(timeout); reject(error); });
		socket.once("unexpected-response", (_, response) => {
			clearTimeout(timeout);
			response.resume();
			reject(new Error(`WebSocket upgrade rejected: ${response.statusCode}`));
		});
	});
	return {
		socket, queue,
		wait(type) {
			const index = queue.findIndex((message) => message.type === type);
			if (index >= 0) return Promise.resolve(queue.splice(index, 1)[0]);
			return new Promise((resolve, reject) => {
				const waiter = { type, resolve, timeout: setTimeout(() => {
					waiters.splice(waiters.indexOf(waiter), 1);
					reject(new Error(`Timed out waiting for ${type}`));
				}, 5_000) };
				waiters.push(waiter);
			});
		},
	};
}

function message(type, targetSession, teamId, payload = {}) {
	return { protocolVersion: "0.1", type, requestId: crypto.randomUUID(), sessionId: targetSession, teamId, timestamp: new Date().toISOString(), payload };
}

async function webClient(role, targetSession, teamId) {
	const participant = role === "PARTICIPANT_WEB";
	const cookie = participant
		? `machikane26_participant_access=fixture-participant:${targetSession}:${teamId}`
		: "machikane26_staff_session=fixture-staff";
	const client = await connect(`role=${role}${participant ? "" : `&sessionId=${targetSession}`}`, {
		Origin: "http://localhost:3000", Cookie: cookie,
	});
	const sync = await client.wait("STATE_SYNC");
	assert.equal(sync.payload.role, role);
	assert.equal(sync.sessionId, targetSession);
	if (participant) assert.equal(sync.teamId, teamId);
	client.socket.send(JSON.stringify(message("STATE_SYNC_REQUESTED", targetSession, teamId ?? null)));
	assert.equal((await client.wait("STATE_SYNC")).payload.role, role);
	return client;
}

async function deviceClient(role) {
	const client = await connect(`sessionId=${sessionId}${role === "AR" ? "&teamId=A" : ""}`);
	client.socket.send(JSON.stringify({
		...message("CLIENT_HELLO", null, null, {
			role, clientId: `fixture-${role}`, clientVersion: "a1-test",
			deviceToken: role === "AR" ? "local-ar-token" : "local-hardware-token",
		}), requestId: crypto.randomUUID(),
	}));
	assert.equal((await client.wait("CLIENT_HELLO_RESULT")).payload.accepted, true);
	await client.wait("STATE_SYNC");
	return client;
}

try {
	const clients = await Promise.all([
		webClient("PARTICIPANT_WEB", sessionId, "A"),
		webClient("PARTICIPANT_WEB", sessionId, "B"),
		webClient("STAFF_WEB", sessionId),
		deviceClient("AR"), deviceClient("HARDWARE"),
	]);
	const other = await webClient("PARTICIPANT_WEB", `${sessionId}-other`, "A");
	const response = await fetch(`${baseUrl}/_test/sessions/${sessionId}/interference/start`, {
		method: "POST", headers: { "X-Test-Signal-Token": "local-test-signal" },
	});
	assert.equal(response.status, 200);
	const events = await Promise.all(clients.map((client) => client.wait("INTERFERENCE_STARTED")));
	for (const event of events) assert.equal(event.sessionId, sessionId);
	await delay(150);
	assert.equal(other.queue.some((event) => event.type === "INTERFERENCE_STARTED"), false);
	console.log("PASS: injected Participant A/B, Staff, AR and Hardware received the event; another session did not.");
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
} finally {
	for (const socket of sockets) socket.terminate();
}
