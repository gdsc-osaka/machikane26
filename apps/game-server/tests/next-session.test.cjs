const assert = require("node:assert/strict");
const test = require("node:test");
const Module = require("node:module");
const { fakeD1, migratedDatabase } = require("./support/fake-d1.cjs");
const { readNextSession, consumeNextSession } = require("../src/application/next-session.ts");
const { registerArDevice } = require("../src/storage/devices.ts");
const { planDeviceAssignments } = require("../src/domain/device-switch.ts");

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
		finishForSessionSwitch: async () => { finished.push(sessionId); sessions.set(sessionId, { ...sessions.get(sessionId), status: "FINISHED" }); },
		closeDeviceSockets: async () => {},
		}) },
	};
	const manager = new DeviceManager({ storage, getWebSockets: () => [] }, env);
	return { db, storage, manager, env, sessions, finished, failOnce: () => { fail = true; }, initialized: () => initialized };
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
