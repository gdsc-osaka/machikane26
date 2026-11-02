// Participant requests against the real workerd + local D1 (run `npm run dev:test` first).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { connectClient } from "./support/websocket-client.mjs";
import { setTimeout as delay } from "node:timers/promises";

const baseUrl = "http://127.0.0.1:8788";
const sessionId = `participant-${Date.now()}`;
const sockets = [];

function message(type, teamId, payload = {}) {
	return { protocolVersion: "0.1", type, requestId: crypto.randomUUID(), sessionId, teamId, timestamp: new Date().toISOString(), payload };
}

async function participant(teamId, cookie = `machikane26_participant_access=fixture-participant:${sessionId}:${teamId}`) {
	const client = await connectClient(baseUrl, "role=PARTICIPANT_WEB", { Origin: "http://localhost:3000", Cookie: cookie });
	sockets.push(client.socket);
	await client.wait("STATE_SYNC");
	return client;
}

async function setState(body, targetSession = sessionId) {
	const response = await fetch(`${baseUrl}/_test/sessions/${targetSession}/state`, {
		method: "POST", headers: { "X-Test-Signal-Token": "local-test-signal" }, body: JSON.stringify(body),
	});
	assert.equal(response.status, 200);
}

async function send(client, request, type) {
	client.socket.send(JSON.stringify(request));
	const reply = await client.wait((value) => value.requestId === request.requestId);
	if (reply.type !== "ERROR") assert.equal(reply.type, type);
	return reply;
}

try {
	// This suite must be independent of other local tests that set the shared answer row.
	execFileSync("npx", ["wrangler", "d1", "execute", "game-server-db", "--local", "--config", "tests/wrangler.jsonc",
		"--persist-to", ".wrangler/integration-tests", "--command",
		"INSERT INTO game_puzzle_configs (id, correct_observation_yaw, correct_wavelength, correct_sensitivity, correct_ra, correct_dec) VALUES (1, 210, 590, 'High', 12, 35) ON CONFLICT(id) DO UPDATE SET correct_observation_yaw=210, correct_wavelength=590, correct_sensitivity='High', correct_ra=12, correct_dec=35"],
		{ cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "ignore" });
	// Session, teams, answers (590 / High / RA 12 / DEC 35) and point configs in the local D1.
	const issueJoinCode = () => /join\?code=(\S+)/.exec(execFileSync(process.execPath, [
		fileURLToPath(new URL("../scripts/dev-issue-join-codes.mjs", import.meta.url)),
		"--session", sessionId, "--teams", "A", "--config", "tests/wrangler.jsonc", "--persist-to", ".wrangler/integration-tests",
	], { cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: ["ignore", "pipe", "ignore"], encoding: "utf8" }))[1];
	const joinCode = issueJoinCode();

	// QR join: the one-time code becomes the HttpOnly Participant Cookie.
	const join = (code, origin = "http://localhost:3000") => fetch(`${baseUrl}/api/auth/participant/join`, {
		method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ joinCode: code }),
	});
	assert.equal((await join(joinCode, "https://example.invalid")).status, 403);
	assert.equal((await join("unknown-code")).status, 401);
	const joined = await join(joinCode);
	assert.equal(joined.status, 200);
	assert.deepEqual(await joined.json(), { sessionId, teamId: "A" });
	assert.match(joined.headers.get("set-cookie"), /^machikane26_participant_access=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Expires=/);
	const firstCookie = joined.headers.get("set-cookie").split(";")[0];
	// The session check tells Participant Web whether its registration is still valid.
	const sessionCheck = (cookie) => fetch(`${baseUrl}/api/auth/participant/session`, { headers: cookie ? { Cookie: cookie } : {} });
	const checked = await sessionCheck(firstCookie);
	assert.equal(checked.status, 200);
	assert.deepEqual(await checked.json(), { sessionId, teamId: "A" });
	assert.equal((await sessionCheck(null)).status, 401);
	const reused = await join(joinCode);
	assert.equal(reused.status, 409);
	assert.deepEqual(await reused.json(), { error: "ALREADY_REDEEMED" });

	const a = await participant("A");
	const b = await participant("B");
	const staff = await connectClient(baseUrl, `role=STAFF_WEB&sessionId=${sessionId}`, {
		Origin: "http://localhost:3000", Cookie: "machikane26_staff_session=fixture-staff",
	});
	sockets.push(staff.socket);
	await staff.wait("STATE_SYNC");
	const ar = await connectClient(baseUrl, `sessionId=${sessionId}&teamId=A`);
	sockets.push(ar.socket);
	ar.socket.send(JSON.stringify({ ...message("CLIENT_HELLO", null, {
		role: "AR", clientId: "fixture-ar", clientVersion: "integration-test", deviceToken: "local-ar-token",
	}), sessionId: null }));
	await ar.wait("STATE_SYNC");

	// Observation: only during ACTIVE / OBSERVATION; judged against the small-puzzle answer (210),
	// saved to D1 either way, and never shared with other teams.
	const observation = { pointId: "A-1", yaw: 210 };
	assert.equal((await send(a, message("OBSERVATION_SUBMITTED", "A", observation), "OBSERVATION_SUBMITTED_RESULT")).payload.code, "INVALID_STATE");
	await setState({ status: "ACTIVE", phase: "OBSERVATION" });
	const wrongYaw = await send(a, message("OBSERVATION_SUBMITTED", "A", { pointId: "A-1", yaw: 90 }), "OBSERVATION_SUBMITTED_RESULT");
	assert.equal(wrongYaw.payload.correct, false);
	const observed = message("OBSERVATION_SUBMITTED", "A", observation);
	const saved = await send(a, observed, "OBSERVATION_SUBMITTED_RESULT");
	assert.equal(saved.payload.ok, true);
	assert.equal(saved.payload.correct, true);
	await delay(150);
	// Neither a wrong nor a right angle reaches other teams (or anyone besides the sender's RESULT).
	assert.deepEqual([...a.queue, ...b.queue].filter((event) => event.type.startsWith("OBSERVATION")), []);
	// Resend with the same requestId: the saved result, not a second row; a changed body is a CONFLICT.
	assert.deepEqual((await send(a, observed, "OBSERVATION_SUBMITTED_RESULT")).payload, saved.payload);
	assert.equal((await send(a, { ...observed, payload: { ...observation, yaw: 90 } }, "OBSERVATION_SUBMITTED_RESULT")).payload.code, "CONFLICT");
	assert.equal((await send(a, message("OBSERVATION_SUBMITTED", "A", { ...observation, pointId: "unknown" }), "OBSERVATION_SUBMITTED_RESULT")).payload.details.field, "pointId");

	// Interference: wrong answer is saved, the right one clears it, then the inputs are locked.
	const settings = (wavelength, sensitivity) => message("INTERFERENCE_SETTINGS_SUBMITTED", "A", { wavelength, sensitivity });
	assert.equal((await send(a, settings(590, "High"), "INTERFERENCE_SETTINGS_SUBMITTED_RESULT")).payload.code, "INVALID_STATE");
	await setState({ phase: "INTERFERENCE" });
	const wrong = await send(a, settings(450, "High"), "INTERFERENCE_SETTINGS_SUBMITTED_RESULT");
	assert.deepEqual(wrong.payload, { ok: true, wavelength: 450, sensitivity: "High", interferenceCleared: false });
	const right = await send(a, settings(590, "High"), "INTERFERENCE_SETTINGS_SUBMITTED_RESULT");
	assert.equal(right.payload.interferenceCleared, true);
	const cleared = await ar.wait("INTERFERENCE_CLEARED");
	assert.equal(cleared.teamId, "A");
	assert.equal(cleared.stateVersion, right.stateVersion);
	// The AR's game action (domain/game-actions.ts) builds on the Participant's answer.
	const removal = message("INTERFERENCE_REMOVAL_PRESENTED", "A");
	ar.socket.send(JSON.stringify(removal));
	assert.equal((await ar.wait((value) => value.requestId === removal.requestId)).payload.finalPuzzleUnlocked, true);
	assert.equal((await a.wait("FINAL_PUZZLE_UNLOCKED")).teamId, "A");
	assert.equal((await send(a, settings(640, "Low"), "INTERFERENCE_SETTINGS_SUBMITTED_RESULT")).payload.code, "INVALID_STATE");
	a.socket.send(JSON.stringify(message("STATE_SYNC_REQUESTED", "A")));
	const synced = await a.wait("STATE_SYNC");
	assert.equal(synced.payload.wavelength, 590);
	assert.equal(synced.payload.interferenceCleared, true);

	// Coordinates: rejected before reveal; per-axis result; correct makes the team READY.
	const coordinates = (ra, dec) => message("COORDINATES_SUBMITTED", "A", { coordinates: { ra, dec } });
	assert.equal((await send(a, coordinates(12, 35), "COORDINATES_SUBMITTED_RESULT")).payload.code, "INVALID_STATE");
	await setState({ teams: { A: { finalPuzzleUnlocked: true, coordinatesRevealed: true } } });
	assert.deepEqual((await send(a, coordinates(12, 30), "COORDINATES_SUBMITTED_RESULT")).payload, { correct: false, raCorrect: true, decCorrect: false });
	const ready = await send(a, coordinates(12, 35), "COORDINATES_SUBMITTED_RESULT");
	assert.deepEqual(ready.payload, { correct: true, raCorrect: true, decCorrect: true });
	assert.equal((await a.wait("TEAM_READY")).stateVersion, ready.stateVersion);
	assert.equal((await staff.wait("TEAM_READY")).teamId, "A");
	await delay(150);
	assert.equal(b.queue.some((event) => event.type === "TEAM_READY"), false);
	assert.equal((await send(a, coordinates(12, 35), "COORDINATES_SUBMITTED_RESULT")).payload.code, "INVALID_STATE");

	// A second socket with the same Cookie replaces the first one.
	await participant("A");
	assert.equal(await a.closed, 4000);

	// Re-registering the team from a new QR revokes the old Access and closes its live socket at once.
	const oldDevice = await participant("A", firstCookie);
	// This is the first connection of the Access redeemed at the start.
	await ar.wait("PARTICIPANT_JOINED");
	assert.equal((await join(issueJoinCode())).status, 200);
	assert.equal(await oldDevice.closed, 4001);
	await assert.rejects(participant("A", firstCookie), /Upgrade rejected: 401/);
	const revoked = await sessionCheck(firstCookie);
	assert.equal(revoked.status, 401);
	assert.deepEqual(await revoked.json(), { error: "REVOKED" });

	// Staff issues the team's QR: only the team's AR gets the join URL, and its code joins team A once.
	const qrRequest = message("PARTICIPANT_JOIN_QR_REQUESTED", null, { teamId: "A" });
	const qrResult = await send(staff, qrRequest, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
	assert.equal(qrResult.payload.ok, true);
	const qr = await ar.wait("PARTICIPANT_JOIN_QR_SET");
	assert.equal(qr.payload.issueRequestId, qrRequest.requestId);
	assert.equal(qr.payload.expiresAt, qrResult.payload.expiresAt);
	const qrUrl = new URL(qr.payload.joinUrl);
	assert.equal(`${qrUrl.origin}${qrUrl.pathname}`, "http://localhost:3000/join");
	const qrJoin = await join(qrUrl.searchParams.get("code"));
	assert.equal(qrJoin.status, 200);
	assert.deepEqual(await qrJoin.json(), { sessionId, teamId: "A" });
	assert.equal((await join(qrUrl.searchParams.get("code"))).status, 409);
	// The new Access's first connection tells the AR to hide the used QR; a reconnect does not.
	const qrCookie = qrJoin.headers.get("set-cookie").split(";")[0];
	const qrPhone = await participant("A", qrCookie);
	assert.deepEqual((await ar.wait("PARTICIPANT_JOINED")).payload, {});
	await participant("A", qrCookie);
	assert.equal(await qrPhone.closed, 4000);
	await delay(150);
	assert.equal(ar.queue.some((event) => event.type === "PARTICIPANT_JOINED"), false);
	// A newer QR revokes the unused one still on screen.
	await send(staff, message("PARTICIPANT_JOIN_QR_REQUESTED", null, { teamId: "A" }), "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
	const replaced = new URL((await ar.wait("PARTICIPANT_JOIN_QR_SET")).payload.joinUrl).searchParams.get("code");
	await send(staff, message("PARTICIPANT_JOIN_QR_REQUESTED", null, { teamId: "A" }), "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
	await ar.wait("PARTICIPANT_JOIN_QR_SET");
	assert.deepEqual(await (await join(replaced)).json(), { error: "REVOKED" });
	// Team B has no AR connected: nothing is issued.
	assert.equal((await send(staff, message("PARTICIPANT_JOIN_QR_REQUESTED", null, { teamId: "B" }), "PARTICIPANT_JOIN_QR_REQUESTED_RESULT")).payload.code, "INVALID_STATE");

	// The shared answer row is used even for a different session; no per-session answer is needed.
	const unconfigured = `${sessionId}-unconfigured`;
	await setState({ status: "ACTIVE", phase: "INTERFERENCE" }, unconfigured);
	const lonely = await participant("A", `machikane26_participant_access=fixture-participant:${unconfigured}:A`);
	const shared = await send(lonely, {
		...message("INTERFERENCE_SETTINGS_SUBMITTED", "A", { wavelength: 590, sensitivity: "High" }), sessionId: unconfigured,
	}, "INTERFERENCE_SETTINGS_SUBMITTED_RESULT");
	assert.equal(shared.payload.interferenceCleared, true);

	console.log("PASS: QR join, Staff-issued AR QR, Observation, Interference settings, coordinates, resend/CONFLICT, connection replacement, Access reissue and shared answers.");
} catch (error) {
	console.error(error instanceof Error ? error.stack : error);
	process.exitCode = 1;
} finally {
	for (const socket of sockets) socket.terminate();
}
