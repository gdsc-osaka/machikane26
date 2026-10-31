const assert = require("node:assert/strict");
const test = require("node:test");
const Module = require("node:module");
const { fakeD1, migratedDatabase } = require("./support/fake-d1.cjs");
const { readNextSession, consumeNextSession } = require("../src/application/next-session.ts");
const { registerArDevice } = require("../src/storage/devices.ts");
const { planDeviceAssignments } = require("../src/domain/device-switch.ts");
const { sha256Hex } = require("../src/auth/tokens.ts");

const originalLoad = Module._load;
Module._load = function (id, ...args) {
	if (id === "cloudflare:workers") return { DurableObject: class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } };
	return originalLoad.call(this, id, ...args);
};
let DeviceManager;
try { ({ DeviceManager } = require("../src/durable-objects/device-manager.ts")); }
finally { Module._load = originalLoad; }

function fixture() {
	const db = migratedDatabase();
	db.exec("DELETE FROM game_puzzle_configs WHERE id = 1");
	db.exec("INSERT INTO game_puzzle_configs (id, correct_observation_yaw, correct_wavelength, correct_sensitivity, correct_ra, correct_dec) VALUES (1, 210, 590, 'High', 200, -25)");
	const values = new Map();
	const storage = {
		get: async (key) => structuredClone(values.get(key)),
		put: async (key, value) => {
			if (typeof key === "object") for (const [name, entry] of Object.entries(key)) values.set(name, structuredClone(entry));
			else values.set(key, structuredClone(value));
		},
		delete: async (key) => values.delete(key),
	};
	storage.transaction = async (callback) => callback(storage);
	let fail = false;
	let failFinish = false;
	let initialized = 0;
	const sessions = new Map();
	const finished = [];
	const env = {
		game_server_db: fakeD1(db),
		GAME_STATE: { getByName: (sessionId) => ({ prepareSession: async () => {
			initialized += 1;
			if (fail) { fail = false; throw new Error("DO unavailable"); }
			sessions.set(sessionId, { sessionId, status: "WAITING", phase: "OBSERVATION" });
		}, getState: async () => sessions.get(sessionId) ?? null,
		finishForSessionSwitch: async () => {
			if (failFinish) { failFinish = false; throw new Error("finish failed"); }
			finished.push(sessionId); sessions.set(sessionId, { ...sessions.get(sessionId), status: "FINISHED" });
		},
		closeDeviceSockets: async () => {},
		}) },
	};
	const manager = new DeviceManager({ storage, getWebSockets: () => [] }, env);
	return { db, storage, manager, env, sessions, finished,
		failOnce: () => { fail = true; }, failFinishOnce: () => { failFinish = true; }, initialized: () => initialized };
}

test("no registered AR devices: switching completes, remains visible, and can move to the next session", async () => {
	const f = fixture();
	try {
		const prepared = await f.manager.prepareNextSession(crypto.randomUUID());
		const request = { requestId: crypto.randomUUID(), requestHash: "empty", targetSessionId: prepared.preparation.sessionId };
		const switched = await f.manager.startSwitch(request);
		assert.equal(switched.ok, true);
		assert.equal(switched.deviceSwitch.deviceCount, 0);
		assert.equal(switched.deviceSwitch.readyCount, 0);
		assert.deepEqual(switched.deviceSwitch.devices, []);
		assert.ok(switched.deviceSwitch.completedAt);
		const view = await f.manager.getSessionManagement();
		assert.equal(view.currentSession.sessionId, request.targetSessionId);
		assert.equal(view.currentSession.status, "WAITING");
		assert.equal(view.nextSession, null);
		const replayed = await f.manager.startSwitch(request);
		assert.equal(replayed.deviceSwitch.completedAt, switched.deviceSwitch.completedAt);

		f.sessions.get(request.targetSessionId).status = "ACTIVE";
		const next = await f.manager.prepareNextSession(crypto.randomUUID());
		const nextRequest = { requestId: crypto.randomUUID(), requestHash: "next-empty", targetSessionId: next.preparation.sessionId };
		f.failFinishOnce();
		await assert.rejects(f.manager.startSwitch(nextRequest), /finish failed/);
		assert.equal((await f.manager.getSwitch("current")).completedAt, null, "cannot enable game start until old-session cleanup succeeds");
		const resumed = await f.manager.startSwitch(nextRequest);
		assert.equal(resumed.ok, true);
		assert.ok(resumed.deviceSwitch.completedAt);
		assert.equal(f.sessions.get(request.targetSessionId).status, "FINISHED");
		assert.equal((await f.manager.getSessionManagement()).currentSession.sessionId, nextRequest.targetSessionId);
	} finally { f.db.close(); }
});

for (const count of [0, 1]) {
	test(`a legacy device without a team slot cannot select the old session after a ${count}-device switch`, async () => {
		const f = fixture();
		try {
			const previous = (await f.manager.prepareNextSession(crypto.randomUUID())).preparation.sessionId;
			await f.manager.startSwitch({ requestId: crypto.randomUUID(), requestHash: "old", targetSessionId: previous });
			f.sessions.get(previous).status = "ACTIVE";
			await registerArDevice(f.env.game_server_db, "legacy-ar", "B");
			f.db.prepare("UPDATE managed_devices SET team_slot = NULL, assigned_session_id = ?, assigned_team_id = 'B' WHERE client_id = 'legacy-ar'").run(previous);
			if (count === 1) await registerArDevice(f.env.game_server_db, "current-ar", "A");

			const next = (await f.manager.prepareNextSession(crypto.randomUUID())).preparation.sessionId;
			const switched = await f.manager.startSwitch({ requestId: crypto.randomUUID(), requestHash: "new", targetSessionId: next });
			assert.equal(switched.ok, true);
			assert.equal(switched.deviceSwitch.deviceCount, count);
			assert.ok(f.finished.includes(previous), "legacy assignments must still be included in old-session cleanup");
			assert.equal(f.sessions.get(previous).status, "FINISHED");
			const view = await f.manager.getSessionManagement();
			assert.equal(view.currentSession.sessionId, next);
			assert.equal(view.currentSession.status, "WAITING");
			assert.equal(view.assignmentConflict, false);
			assert.equal(f.db.prepare("SELECT assigned_session_id FROM managed_devices WHERE client_id = 'legacy-ar'").get().assigned_session_id, previous);
		} finally { f.db.close(); }
	});
}

for (const count of [1, 2, 3]) {
	test(`${count} registered AR devices: only those slots are assigned and their READY reports complete the switch`, async () => {
		const f = fixture();
		try {
			const slots = ["A", "C", "D"].slice(0, count);
			const devices = [];
			for (const teamSlot of slots) {
				const clientId = `ar-${teamSlot}`;
				const { credential } = await registerArDevice(f.env.game_server_db, clientId, teamSlot);
				devices.push({ clientId, credential, teamSlot });
			}
			const prepared = await f.manager.prepareNextSession(crypto.randomUUID());
			const sessionId = prepared.preparation.sessionId;
			const switched = await f.manager.startSwitch({ requestId: crypto.randomUUID(), requestHash: "partial", targetSessionId: sessionId });
			assert.equal(switched.ok, true);
			assert.equal(switched.deviceSwitch.deviceCount, count);
			assert.deepEqual(switched.deviceSwitch.devices.map((device) => device.teamId), [...slots].sort());
			assert.ok(switched.deviceSwitch.devices.every((device) => device.assigned && !device.gameConnected));
			assert.equal(switched.deviceSwitch.completedAt, null, "registered devices must still complete their preparation");
			assert.equal((await f.manager.getSessionManagement()).currentSession.sessionId, sessionId);
			for (const [index, device] of devices.entries()) {
				const attachment = { clientId: device.clientId, credentialHash: await sha256Hex(device.credential) };
				const messages = [];
				const socket = { readyState: 1, deserializeAttachment: () => attachment, send: (raw) => messages.push(JSON.parse(raw)), close: () => {} };
				const notice = { clientId: device.clientId, sessionId, teamId: device.teamSlot, assignmentVersion: 1,
					switchId: switched.deviceSwitch.switchId, connectionId: crypto.randomUUID() };
				await f.manager.gameConnectionOpened(notice);
				const report = async (status, issueRequestId = null) => {
					await f.manager.webSocketMessage(socket, JSON.stringify({ protocolVersion: "0.1", type: "AR_SESSION_SWITCH_STATUS",
						requestId: crypto.randomUUID(), sessionId: null, teamId: null, timestamp: new Date().toISOString(),
						payload: { switchId: notice.switchId, assignmentVersion: 1, status, issueRequestId } }));
					assert.equal(messages.at(-1).type, "AR_SESSION_SWITCH_STATUS_RESULT");
				};
				await report("CONNECTED");
				const issueRequestId = crypto.randomUUID();
				assert.equal(await f.manager.recordQrIssue(notice, { issueRequestId, expiresAt: new Date(Date.now() + 60_000).toISOString() }), true);
				await report("READY", issueRequestId);
				if (index < count - 1) assert.equal((await f.manager.getSwitch("current")).completedAt, null);
			}
			const completed = await f.manager.getSwitch("current");
			assert.equal(completed.readyCount, count);
			assert.ok(completed.completedAt);
		} finally { f.db.close(); }
	});
}

test("different staff requests share one durable next session; consumed requests do not recreate a pending slot", async () => {
	const f = fixture();
	try {
		const [first, second] = await Promise.all([f.manager.prepareNextSession(crypto.randomUUID()), f.manager.prepareNextSession(crypto.randomUUID())]);
		assert.equal(first.ok, true);
		assert.deepEqual(second.preparation, first.preparation);
		assert.equal(f.db.prepare("SELECT COUNT(*) n FROM game_sessions").get().n, 1);
		assert.equal(f.initialized(), 1);
		assert.deepEqual(await readNextSession(f.storage), first.preparation);
		await consumeNextSession(f.storage, first.preparation.sessionId);
		const replay = await f.manager.prepareNextSession(first.preparation.requestId);
		assert.deepEqual(replay.preparation, first.preparation);
		assert.equal(await readNextSession(f.storage), null, "a late retry must not resurrect the consumed session");
		const next = await f.manager.prepareNextSession(crypto.randomUUID());
		assert.notEqual(next.preparation.sessionId, first.preparation.sessionId);
		assert.equal(f.db.prepare("SELECT COUNT(*) n FROM game_sessions").get().n, 2);
	} finally { f.db.close(); }
});

test("preparation resumes after D1 succeeded and GameState initialization failed, even from another staff request", async () => {
	const f = fixture();
	try {
		f.failOnce();
		await assert.rejects(f.manager.prepareNextSession(crypto.randomUUID()), /DO unavailable/);
		assert.equal((await readNextSession(f.storage)).status, "CREATING");
		const resumed = await f.manager.prepareNextSession(crypto.randomUUID());
		assert.equal(resumed.preparation.status, "PREPARED");
		assert.equal(f.db.prepare("SELECT COUNT(*) n FROM game_sessions").get().n, 1);
		assert.equal(f.initialized(), 2);
	} finally { f.db.close(); }
});

test("replacing all devices cannot hide the current session or leave it active after the next switch", async () => {
	const f = fixture();
	try {
		const previous = "previous-session";
		f.sessions.set(previous, { sessionId: previous, status: "ACTIVE", phase: "ANALYSIS" });
		const oldDevices = ["A", "B", "C", "D"].map((teamSlot) => ({ clientId: `old-${teamSlot}`, teamSlot, assignmentVersion: 0 }));
		await f.storage.put({ current_switch_id: "old-switch", "switch:old-switch": {
			switchId: "old-switch", requestId: crypto.randomUUID(), requestHash: "old-hash", targetSessionId: previous,
			createdAt: new Date().toISOString(), completedAt: new Date().toISOString(), replacedAt: null,
			devices: planDeviceAssignments(oldDevices).devices.map((device) => ({ ...device, assigned: true })),
		} });
		for (const team of ["A", "B", "C", "D"]) await registerArDevice(f.env.game_server_db, `replacement-${team}`, team);
		assert.equal((await f.manager.getSessionManagement()).currentSession.sessionId, previous);
		const prepared = await f.manager.prepareNextSession(crypto.randomUUID());
		const switched = await f.manager.startSwitch({ requestId: crypto.randomUUID(), requestHash: "new-hash", targetSessionId: prepared.preparation.sessionId, replaceIncomplete: false, expectedCurrentSwitchId: "old-switch" });
		assert.equal(switched.ok, true);
		assert.ok(f.finished.includes(previous));
		assert.equal(f.sessions.get(previous).status, "FINISHED");
		const view = await f.manager.getSessionManagement();
		assert.equal(view.currentSession.sessionId, prepared.preparation.sessionId);
		assert.equal(view.nextSession, null);
	} finally { f.db.close(); }
});
