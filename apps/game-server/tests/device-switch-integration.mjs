// Session preparation → AR switch → CONNECTED → #34 QR → READY → 4/4, against the real workerd +
// local D1 (run `npm run dev:test` first). docs/session-preparation-and-ar-switch-guide.md 5.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { connectClient } from "./support/websocket-client.mjs";

const baseUrl = "http://127.0.0.1:8788";
const origin = "http://localhost:3000";
const run = Date.now().toString(36);
const teams = ["A", "B", "C", "D"];
const sockets = [];

function envelope(type, sessionId, teamId, payload = {}, requestId = crypto.randomUUID()) {
	return { protocolVersion: "0.1", type, requestId, sessionId, teamId, timestamp: new Date().toISOString(), payload };
}

async function http(path, { method = "GET", body, cookie, headers = {} } = {}) {
	const response = await fetch(`${baseUrl}${path}`, {
		method,
		headers: {
			...(body === undefined ? {} : { "Content-Type": "application/json" }),
			...(method === "GET" ? {} : { Origin: origin }),
			...(cookie === undefined ? {} : { Cookie: cookie }),
			...headers,
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const text = await response.text();
	return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

async function client(query, headers, path) {
	const connected = await connectClient(baseUrl, query, headers, path);
	sockets.push(connected.socket);
	return connected;
}

async function request(connection, message) {
	connection.socket.send(JSON.stringify(message));
	return connection.wait((value) => value.requestId === message.requestId);
}

function d1(command) {
	const require = createRequire(import.meta.url);
	execFileSync(process.execPath, [require.resolve("wrangler"), "d1", "execute", "game-server-db", "--local", "--config", "tests/wrangler.jsonc",
		"--persist-to", ".wrangler/integration-tests", "--command", command],
		{ cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "ignore" });
}

try {
	// 1. Staff login (shared credential → D1 staff session Cookie).
	assert.equal((await http("/api/auth/staff/login", { method: "POST", body: { password: "wrong" } })).status, 401);
	assert.equal((await http("/api/auth/staff/login", { method: "POST", body: { password: "local-staff-password" }, headers: { Origin: "https://example.invalid" } })).status, 403);
	const login = await http("/api/auth/staff/login", { method: "POST", body: { password: "local-staff-password" } });
	assert.equal(login.status, 200);
	assert.match(login.headers.get("set-cookie"), /^machikane26_staff_session=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Expires=/);
	const staffCookie = login.headers.get("set-cookie").split(";")[0];
	assert.equal((await http("/api/admin/device-switches/current")).status, 401);

	// 2. Prepare a session: D1 + GameState DO, idempotent by requestId.
	const sessionRequest = { requestId: crypto.randomUUID() };
	d1("DELETE FROM game_puzzle_configs WHERE id = 1");
	assert.equal((await http("/api/admin/sessions", { method: "POST", body: sessionRequest, cookie: staffCookie })).body.error, "PUZZLE_CONFIG_MISSING");
	d1("INSERT INTO game_puzzle_configs (id, correct_observation_yaw, correct_wavelength, correct_sensitivity, correct_ra, correct_dec) VALUES (1, 210, 590, 'High', 200, -25) ON CONFLICT(id) DO UPDATE SET correct_observation_yaw=210, correct_wavelength=590, correct_sensitivity='High', correct_ra=200, correct_dec=-25");
	const prepared = await http("/api/admin/sessions", { method: "POST", body: sessionRequest, cookie: staffCookie });
	assert.equal(prepared.status, 200);
	assert.equal(prepared.body.status, "PREPARED");
	assert.equal(prepared.body.created, true);
	const sessionId = prepared.body.sessionId;
	const again = await http("/api/admin/sessions", { method: "POST", body: sessionRequest, cookie: staffCookie });
	assert.deepEqual([again.body.sessionId, again.body.created], [sessionId, false]);
	assert.equal((await http("/api/admin/sessions", { method: "POST", body: { ...sessionRequest, teams: {} }, cookie: staffCookie })).status, 400);

	// 3. Register the four AR devices (fixed slots A-D); each credential is shown once.
	const devices = {};
	for (const team of teams) {
		const clientId = `ar-${run}-${team}`;
		const registered = await http("/api/admin/devices", { method: "POST", body: { clientId, teamSlot: team }, cookie: staffCookie });
		assert.equal(registered.status, 200);
		devices[team] = { clientId, credential: registered.body.credential };
	}

	// 4. Management connections: HELLO with the device credential; no assignment yet.
	for (const team of teams) {
		const device = devices[team];
		device.control = await client("", {}, "/ws/device-control");
		const hello = await request(device.control, envelope("CLIENT_HELLO", null, null, {
			role: "AR", clientId: device.clientId, clientVersion: "integration-test", deviceToken: device.credential,
		}));
		assert.equal(hello.type, "CLIENT_HELLO_RESULT");
		assert.equal(hello.payload.assignedSessionId, null);
	}
	const intruder = await client("", {}, "/ws/device-control");
	const rejected = await request(intruder, envelope("CLIENT_HELLO", null, null, {
		role: "AR", clientId: devices.A.clientId, clientVersion: "integration-test", deviceToken: "wrong",
	}));
	assert.equal(rejected.payload.code, "UNAUTHENTICATED");

	// 5. Switch: the Server saves the assignments, then instructs each device.
	// The local DO keeps earlier runs' switches; replace whatever is left incomplete.
	const invalidLegacyFlag = await http("/api/admin/device-switches", {
		method: "POST", body: { requestId: crypto.randomUUID(), targetSessionId: sessionId, allowActivePreviousSession: "true" }, cookie: staffCookie,
	});
	assert.deepEqual([invalidLegacyFlag.status, invalidLegacyFlag.body.error], [400, "INVALID_REQUEST"]);
	const switchRequest = { requestId: crypto.randomUUID(), targetSessionId: sessionId, replaceIncomplete: true };
	const started = await http("/api/admin/device-switches", { method: "POST", body: switchRequest, cookie: staffCookie });
	assert.equal(started.status, 202);
	const switchId = started.body.deviceSwitch.switchId;
	assert.equal(started.body.deviceSwitch.readyCount, 0);
	const replay = await http("/api/admin/device-switches", { method: "POST", body: switchRequest, cookie: staffCookie });
	assert.deepEqual([replay.status, replay.body.deviceSwitch.switchId, replay.body.replayed], [202, switchId, true]);
	const explicitLegacyDefault = await http("/api/admin/device-switches", {
		method: "POST", body: { ...switchRequest, allowActivePreviousSession: false }, cookie: staffCookie,
	});
	assert.deepEqual([explicitLegacyDefault.status, explicitLegacyDefault.body.replayed], [202, true]);
	for (const team of teams) {
		const assignment = await devices[team].control.wait("AR_SESSION_ASSIGNMENT_SET");
		assert.deepEqual(assignment.payload, { switchId, assignmentVersion: 1, sessionId, teamId: team });
		devices[team].assignment = assignment.payload;
	}

	// 6. New game connections: only the assigned session/team, with the device's own credential.
	const wrongTeam = await client(`sessionId=${sessionId}&teamId=B`);
	const wrongHello = await request(wrongTeam, envelope("CLIENT_HELLO", null, null, {
		role: "AR", clientId: devices.A.clientId, clientVersion: "integration-test", deviceToken: devices.A.credential,
	}));
	assert.equal(wrongHello.payload.code, "UNAUTHENTICATED");
	for (const team of teams) {
		const device = devices[team];
		device.game = await client(`sessionId=${sessionId}&teamId=${team}`);
		const hello = await request(device.game, envelope("CLIENT_HELLO", null, null, {
			role: "AR", clientId: device.clientId, clientVersion: "integration-test", deviceToken: device.credential,
		}));
		assert.equal(hello.payload.assignedTeamId, team);
		await device.game.wait("STATE_SYNC");
	}

	const staff = await client(`role=STAFF_WEB&sessionId=${sessionId}`, { Origin: origin, Cookie: staffCookie });
	await staff.wait("STATE_SYNC");
	const status = (team, payload, requestId) => request(devices[team].control, envelope("AR_SESSION_SWITCH_STATUS", null, null, {
		switchId, assignmentVersion: 1, ...payload,
	}, requestId));
	const progress = async () => (await http(`/api/admin/device-switches/${switchId}`, { cookie: staffCookie })).body.deviceSwitch;

	// 7. QR only after a verified CONNECTED; READY only for the newest issue.
	const early = await request(staff, envelope("PARTICIPANT_JOIN_QR_REQUESTED", sessionId, null, { teamId: "A" }));
	assert.equal(early.payload.code, "INVALID_STATE");
	const issues = {};
	for (const team of teams) {
		const connectedId = crypto.randomUUID();
		const connected = await status(team, { status: "CONNECTED", issueRequestId: null }, connectedId);
		assert.deepEqual(connected.payload, { ok: true, switchId, assignmentVersion: 1 });
		assert.deepEqual((await status(team, { status: "CONNECTED", issueRequestId: null }, connectedId)).payload, connected.payload);
		const issue = await request(staff, envelope("PARTICIPANT_JOIN_QR_REQUESTED", sessionId, null, { teamId: team }));
		assert.equal(issue.type, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
		const qr = await devices[team].game.wait("PARTICIPANT_JOIN_QR_SET");
		assert.equal(qr.payload.issueRequestId, issue.requestId);
		issues[team] = qr.payload;
		if (team === "A") {
			const wrong = await status(team, { status: "READY", issueRequestId: crypto.randomUUID() });
			assert.equal(wrong.payload.code, "INVALID_STATE");
		}
		const ready = await status(team, { status: "READY", issueRequestId: qr.payload.issueRequestId });
		assert.equal(ready.type, "AR_SESSION_SWITCH_STATUS_RESULT");
	}
	let view = await progress();
	assert.equal(view.readyCount, 4);
	assert.ok(view.completedAt);
	assert.ok(view.devices.every((device) => device.status === "READY" && device.managementOnline));
	assert.equal(JSON.stringify(view).includes("join?code="), false);

	// The QR the AR shows joins its team once.
	const code = new URL(issues.A.joinUrl).searchParams.get("code");
	const join = await fetch(`${baseUrl}/api/auth/participant/join`, {
		method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ joinCode: code }),
	});
	assert.deepEqual(await join.json(), { sessionId, teamId: "A" });
	const participantCookie = join.headers.get("set-cookie").split(";")[0];
	// Its first connection tells only the team's AR to hide the used QR; Staff sees the team as joined.
	const phone = await client("role=PARTICIPANT_WEB", { Origin: origin, Cookie: participantCookie });
	await phone.wait("STATE_SYNC");
	const joined = await devices.A.game.wait("PARTICIPANT_JOINED");
	assert.deepEqual([joined.sessionId, joined.teamId, joined.payload], [sessionId, "A", {}]);
	view = await progress();
	assert.equal(view.devices.find((device) => device.teamId === "A").status, "JOINED");
	assert.equal(view.readyCount, 4);
	// A late QR failure from the AR does not mark the joined team as failed.
	await status("A", { status: "FAILED", issueRequestId: issues.A.issueRequestId, errorCode: "QR_UNAVAILABLE", retryable: true });
	assert.equal((await progress()).devices.find((device) => device.teamId === "A").status, "JOINED");
	// A reconnect of the same phone announces nothing again.
	await (await client("role=PARTICIPANT_WEB", { Origin: origin, Cookie: participantCookie })).wait("STATE_SYNC");
	await delay(150);
	for (const team of teams) assert.equal(devices[team].game.queue.some((value) => value.type === "PARTICIPANT_JOINED"), false, team);

	// A valid QR cannot be replaced by another Staff tab's stale initial request.
	const duplicate = await request(staff, envelope("PARTICIPANT_JOIN_QR_REQUESTED", sessionId, null, { teamId: "B" }));
	assert.equal(duplicate.payload.code, "INVALID_STATE");
	assert.equal((await progress()).readyCount, 4);
	// An AR QR failure permits a replacement; a resend of the old READY does not restore it.
	await status("B", { status: "FAILED", issueRequestId: issues.B.issueRequestId, errorCode: "QR_UNAVAILABLE", retryable: true });
	const reissue = await request(staff, envelope("PARTICIPANT_JOIN_QR_REQUESTED", sessionId, null, { teamId: "B" }));
	const newQr = await devices.B.game.wait("PARTICIPANT_JOIN_QR_SET");
	assert.equal(newQr.payload.issueRequestId, reissue.requestId);
	assert.equal((await progress()).readyCount, 3);
	assert.equal((await status("B", { status: "READY", issueRequestId: issues.B.issueRequestId })).payload.code, "INVALID_STATE");
	await status("B", { status: "READY", issueRequestId: newQr.payload.issueRequestId });
	assert.equal((await progress()).readyCount, 4);

	// A lost game connection is no longer counted; the AR reconnects and reports again.
	devices.C.game.socket.close();
	await delay(200);
	view = await progress();
	assert.equal(view.readyCount, 3);
	assert.equal(view.devices.find((device) => device.teamId === "C").status, "PENDING");

	// 8. The next switch moves the devices on; the old game sockets close and old reports are refused.
	// Separate staff browsers share the same pending session, including after a reload.
	const anotherLogin = await http("/api/auth/staff/login", { method: "POST", body: { password: "local-staff-password" } });
	const anotherCookie = anotherLogin.headers.get("set-cookie").split(";")[0];
	assert.equal((await http("/api/admin/session-management")).status, 401);
	const nextRequestId = crypto.randomUUID();
	const [preparedNext, sameNext] = await Promise.all([
		http("/api/admin/sessions/next", { method: "POST", body: { requestId: nextRequestId }, cookie: staffCookie }),
		http("/api/admin/sessions/next", { method: "POST", body: { requestId: crypto.randomUUID() }, cookie: anotherCookie }),
	]);
	assert.equal(preparedNext.status, 200);
	assert.equal(sameNext.body.preparation.sessionId, preparedNext.body.preparation.sessionId);
	const next = { body: { sessionId: preparedNext.body.preparation.sessionId } };
	const management = (await http("/api/admin/session-management", { cookie: anotherCookie })).body;
	assert.equal(management.currentSession.sessionId, sessionId);
	assert.equal(management.nextSession.sessionId, next.body.sessionId);
	assert.equal(management.deviceSwitch.requestId, switchRequest.requestId);
	// The first switch reached 4/4 once, so the next one needs no replaceIncomplete.
	assert.equal((await http(`/_test/sessions/${sessionId}/state`, {
		method: "POST", body: { status: "ACTIVE", phase: "INTERFERENCE" },
		headers: { "X-Test-Signal-Token": "local-test-signal" },
	})).status, 200);
	const oldParticipant = await client("role=PARTICIPANT_WEB", { Origin: origin, Cookie: participantCookie });
	assert.equal((await oldParticipant.wait("STATE_SYNC")).payload.sessionStatus, "ACTIVE");
	assert.equal((await http(`/_test/sessions/${sessionId}/finish-switch-fail-once`, {
		method: "POST", headers: { "X-Test-Signal-Token": "local-test-signal" },
	})).status, 204);
	// The deprecated flag remains accepted for old clients, but never skips finishing the old session.
	const staleConfirmation = await http("/api/admin/device-switches", { method: "POST", cookie: staffCookie,
		body: { requestId: crypto.randomUUID(), targetSessionId: next.body.sessionId, replaceIncomplete: true, expectedCurrentSwitchId: "stale-switch" } });
	assert.equal(staleConfirmation.body.error, "CONFLICT");
	const replacementRequest = { requestId: crypto.randomUUID(), targetSessionId: next.body.sessionId, allowActivePreviousSession: true, expectedCurrentSwitchId: switchId };
	const interrupted = await http("/api/admin/device-switches", { method: "POST", body: replacementRequest, cookie: staffCookie });
	assert.equal(interrupted.status, 503, "a failure after finishing is reported without losing the saved switch request");
	const endedBeforeRetry = await oldParticipant.wait((value) => value.type === "STATE_SYNC" && value.payload.sessionStatus === "FINISHED");
	assert.equal(endedBeforeRetry.payload.gameClearedAt, null);
	assert.equal(devices.A.control.queue.some((value) => value.type === "AR_SESSION_ASSIGNMENT_SET" && value.payload.sessionId === next.body.sessionId), false,
		"assignment is not applied until previous sessions have been finished");
	assert.equal(devices.A.game.socket.readyState, 1);
	const interruptedSwitch = (await http("/api/admin/session-management", { cookie: anotherCookie })).body;
	assert.equal(interruptedSwitch.currentSession.status, "FINISHED");
	assert.equal(interruptedSwitch.nextSession, null);
	const replaced = await http(`/api/admin/device-switches/${interruptedSwitch.deviceSwitch.switchId}/retry`, { method: "POST", body: {}, cookie: anotherCookie });
	assert.equal(replaced.status, 202);
	assert.equal(replaced.body.replayed, true);
	assert.equal((await http("/api/admin/device-switches", { method: "POST", body: replacementRequest, cookie: staffCookie })).body.replayed, true);
	const newManagement = (await http("/api/admin/session-management", { cookie: anotherCookie })).body;
	assert.equal(newManagement.currentSession.sessionId, next.body.sessionId);
	assert.equal(newManagement.currentSession.status, "WAITING");
	assert.equal(newManagement.nextSession, null);
	const latePreparation = await http("/api/admin/sessions/next", { method: "POST", body: { requestId: nextRequestId }, cookie: anotherCookie });
	assert.equal(latePreparation.body.preparation.sessionId, next.body.sessionId);
	assert.equal((await http("/api/admin/session-management", { cookie: anotherCookie })).body.nextSession, null);
	assert.equal((await http(`/api/admin/device-switches/${switchId}/retry`, { method: "POST", body: {}, cookie: staffCookie })).status, 409);
	// (The resend of the first switch request re-sent version 1; the device ignores a repeat.)
	const second = await devices.A.control.wait((value) => value.type === "AR_SESSION_ASSIGNMENT_SET" && value.payload.assignmentVersion === 2);
	assert.equal(second.payload.sessionId, next.body.sessionId);
	assert.equal(await devices.A.game.closed, 4001);
	oldParticipant.socket.close();
	await delay(100);
	const oldParticipantReconnected = await client("role=PARTICIPANT_WEB", { Origin: origin, Cookie: participantCookie });
	const oldSessionSync = await oldParticipantReconnected.wait("STATE_SYNC");
	assert.deepEqual([oldSessionSync.payload.sessionStatus, oldSessionSync.payload.gameClearedAt], ["FINISHED", null]);
	const lateAnswer = await request(oldParticipantReconnected, envelope("INTERFERENCE_SETTINGS_SUBMITTED", sessionId, "A", {
		wavelength: 590, sensitivity: "High",
	}));
	assert.equal(lateAnswer.type, "ERROR");
	assert.equal(lateAnswer.payload.code, "INVALID_STATE");
	assert.equal((await status("A", { status: "CONNECTED", issueRequestId: null })).payload.code, "INVALID_STATE");
	assert.equal((await http("/api/admin/device-switches/current", { cookie: staffCookie })).body.deviceSwitch.switchId, replaced.body.deviceSwitch.switchId);
	assert.equal((await progress()).current, false);
	const oldInstructions = devices.A.control.queue.filter((value) => value.type === "AR_SESSION_ASSIGNMENT_SET" && value.payload.sessionId === sessionId).length;
	const oldReplay = await http("/api/admin/device-switches", { method: "POST", body: switchRequest, cookie: staffCookie });
	assert.deepEqual([oldReplay.status, oldReplay.body.replayed, oldReplay.body.deviceSwitch.current], [202, true, false]);
	await delay(100);
	assert.equal(devices.A.control.queue.filter((value) => value.type === "AR_SESSION_ASSIGNMENT_SET" && value.payload.sessionId === sessionId).length, oldInstructions);
	assert.equal((await http("/api/admin/device-switches/current", { cookie: staffCookie })).body.deviceSwitch.switchId, replaced.body.deviceSwitch.switchId);
	// The second switch has not completed: a third one must say so explicitly.
	const third = await http("/api/admin/sessions", { method: "POST", body: { ...sessionRequest, requestId: crypto.randomUUID() }, cookie: staffCookie });
	const blocked = await http("/api/admin/device-switches", {
		method: "POST", body: { requestId: crypto.randomUUID(), targetSessionId: third.body.sessionId }, cookie: staffCookie,
	});
	assert.deepEqual([blocked.status, blocked.body.error], [409, "SWITCH_IN_PROGRESS"]);

	// A reconnecting management socket gets its latest assignment again.
	const reconnect = await client("", {}, "/ws/device-control");
	await request(reconnect, envelope("CLIENT_HELLO", null, null, {
		role: "AR", clientId: devices.D.clientId, clientVersion: "integration-test", deviceToken: devices.D.credential,
	}));
	assert.equal((await reconnect.wait("AR_SESSION_ASSIGNMENT_SET")).payload.sessionId, next.body.sessionId);
	assert.equal(await devices.D.control.closed, 4000);
	const newGame = await client(`sessionId=${next.body.sessionId}&teamId=D`);
	await request(newGame, envelope("CLIENT_HELLO", null, null, {
		role: "AR", clientId: devices.D.clientId, clientVersion: "integration-test", deviceToken: devices.D.credential,
	}));
	await newGame.wait("STATE_SYNC");
	const rotated = await http("/api/admin/devices", { method: "POST", body: { clientId: devices.D.clientId, teamSlot: "D" }, cookie: staffCookie });
	assert.equal(rotated.status, 200);
	assert.equal(await reconnect.closed, 1008);
	assert.equal(await newGame.closed, 4001);
	const updatedControl = await client("", {}, "/ws/device-control");
	await request(updatedControl, envelope("CLIENT_HELLO", null, null, {
		role: "AR", clientId: devices.D.clientId, clientVersion: "integration-test", deviceToken: rotated.body.credential,
	}));
	await updatedControl.wait("AR_SESSION_ASSIGNMENT_SET");
	const updatedGame = await client(`sessionId=${next.body.sessionId}&teamId=D`);
	await request(updatedGame, envelope("CLIENT_HELLO", null, null, {
		role: "AR", clientId: devices.D.clientId, clientVersion: "integration-test", deviceToken: rotated.body.credential,
	}));
	await updatedGame.wait("STATE_SYNC");
	assert.equal((await http("/_test/device-manager/close-fail-once", {
		method: "POST", headers: { "X-Test-Signal-Token": "local-test-signal" },
	})).status, 204);
	assert.equal((await http(`/_test/sessions/${next.body.sessionId}/close-fail-once`, {
		method: "POST", headers: { "X-Test-Signal-Token": "local-test-signal" },
	})).status, 204);
	assert.equal((await http(`/api/admin/devices/${devices.D.clientId}/revoke`, { method: "POST", cookie: staffCookie })).status, 503);
	updatedControl.socket.send(JSON.stringify(envelope("AR_SESSION_SWITCH_STATUS", null, null, {
		switchId: replaced.body.deviceSwitch.switchId, assignmentVersion: 2, status: "CONNECTED", issueRequestId: null,
	})));
	assert.equal(await updatedControl.closed, 1008);
	updatedGame.socket.send(JSON.stringify(envelope("STATE_SYNC_REQUESTED", next.body.sessionId, "D")));
	assert.equal(await updatedGame.closed, 4001);
	assert.equal((await http(`/api/admin/devices/${devices.D.clientId}/revoke`, { method: "POST", cookie: staffCookie })).status, 200);

	console.log("PASS: Staff login, session preparation, AR switch, QR READY 4/4, replay recovery, credential rotation and revocation with close failures.");
} catch (error) {
	console.error(error instanceof Error ? error.stack : error);
	process.exitCode = 1;
} finally {
	for (const socket of sockets) socket.terminate();
}
