import assert from "node:assert/strict";
import { connectClient } from "./support/websocket-client.mjs";
import { setTimeout as delay } from "node:timers/promises";

const baseUrl = "http://127.0.0.1:8788";
const sessionId = `integration-${Date.now()}`;
const sockets = [];

async function connect(query, headers = {}) {
	const client = await connectClient(baseUrl, query, headers);
	sockets.push(client.socket);
	return client;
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
	const hello = {
		...message("CLIENT_HELLO", null, null, {
			role, clientId: `fixture-${role}`, clientVersion: "integration-test",
			deviceToken: role === "AR" ? "local-ar-token" : "local-hardware-token",
		}), requestId: crypto.randomUUID(),
	};
	client.socket.send(JSON.stringify(hello));
	const result = await client.wait("CLIENT_HELLO_RESULT");
	assert.equal(result.requestId, hello.requestId);
	assert.equal(result.payload.accepted, true);
	const initial = await client.wait("STATE_SYNC");
	assert.equal(initial.payload.role, role);
	assert.equal(Object.hasOwn(initial, "requestId"), false);
	if (role === "AR") assert.equal(Object.hasOwn(initial.payload, "revealedCoordinates"), false);
	client.socket.send(JSON.stringify(message("STATE_SYNC_REQUESTED",
		result.payload.assignedSessionId, result.payload.assignedTeamId)));
	const sync = await client.wait("STATE_SYNC");
	assert.equal(sync.stateVersion, initial.stateVersion);
	assert.equal(sync.payload.role, role);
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
	const triggerUrl = `${baseUrl}/_test/sessions/${sessionId}/interference/start`;
	assert.equal((await fetch(triggerUrl, { method: "POST" })).status, 401);
	const response = await fetch(`${baseUrl}/_test/sessions/${sessionId}/interference/start`, {
		method: "POST", headers: { "X-Test-Signal-Token": "local-test-signal" },
	});
	assert.equal(response.status, 200);
	const events = await Promise.all(clients.map((client) => client.wait("INTERFERENCE_STARTED")));
	for (const event of events) assert.equal(event.sessionId, sessionId);
	await delay(150);
	assert.equal(other.queue.some((event) => event.type === "INTERFERENCE_STARTED"), false);
	assert.equal((await fetch(triggerUrl, {
		method: "POST", headers: { "X-Test-Signal-Token": "local-test-signal" },
	})).status, 409);

	const clearUrl = `${baseUrl}/_test/sessions/${sessionId}/teams/A/interference/clear`;
	assert.equal((await fetch(clearUrl, { method: "POST" })).status, 401);
	assert.equal((await fetch(clearUrl, {
		method: "POST", headers: { "X-Test-Signal-Token": "local-test-signal" },
	})).status, 200);
	const cleared = await clients[3].wait("INTERFERENCE_CLEARED");
	assert.equal(cleared.sessionId, sessionId);
	assert.equal(cleared.teamId, "A");

	const removal = message("INTERFERENCE_REMOVAL_PRESENTED", sessionId, "A");
	clients[3].socket.send(JSON.stringify(removal));
	const [removalResult, unlocked, interferenceCompleted] = await Promise.all([
		clients[3].wait("INTERFERENCE_REMOVAL_PRESENTED_RESULT"),
		clients[0].wait("FINAL_PUZZLE_UNLOCKED"),
		clients[4].wait("INTERFERENCE_COMPLETED"),
	]);
	assert.equal(removalResult.requestId, removal.requestId);
	assert.deepEqual(removalResult.payload, { ok: true, finalPuzzleUnlocked: true });
	assert.equal(unlocked.teamId, "A");
	assert.equal(interferenceCompleted.teamId, "A");

	const completion = message("FINAL_PUZZLE_COMPLETED", sessionId, "A");
	clients[3].socket.send(JSON.stringify(completion));
	const [completionResult, confirmedForParticipant, confirmedForStaff] = await Promise.all([
		clients[3].wait("FINAL_PUZZLE_COMPLETED_RESULT"),
		clients[0].wait("FINAL_PUZZLE_COMPLETION_CONFIRMED"),
		clients[2].wait("FINAL_PUZZLE_COMPLETION_CONFIRMED"),
	]);
	assert.equal(completionResult.requestId, completion.requestId);
	assert.deepEqual(completionResult.payload, { accepted: true });
	assert.deepEqual(confirmedForParticipant.payload, { coordinatesRevealed: true });
	assert.deepEqual(confirmedForStaff.payload, { coordinatesRevealed: true });
	assert.equal(Object.hasOwn(confirmedForParticipant.payload, "coordinates"), false);
	assert.equal(clients[1].queue.some((event) => event.type === "FINAL_PUZZLE_COMPLETION_CONFIRMED"), false);

	clients[3].socket.send(JSON.stringify(completion));
	const replay = await clients[3].wait("FINAL_PUZZLE_COMPLETED_RESULT");
	assert.equal(replay.requestId, completion.requestId);
	await delay(150);
	assert.equal(clients[0].queue.some((event) => event.type === "FINAL_PUZZLE_COMPLETION_CONFIRMED"), false);
	assert.equal(clients[2].queue.some((event) => event.type === "FINAL_PUZZLE_COMPLETION_CONFIRMED"), false);
	assert.equal(clients[1].queue.some((event) => event.type === "FINAL_PUZZLE_COMPLETION_CONFIRMED"), false);
	console.log("PASS: integrated Worker WebSocket actions persist state, echo results, notify only scoped clients, and replay without duplicate events.");
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
} finally {
	for (const socket of sockets) socket.terminate();
}
