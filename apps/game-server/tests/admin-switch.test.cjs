const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const test = require("node:test");
const { handleAdminRequest } = require("../src/http/admin.ts");
const { DEVELOPMENT_CONNECTION } = require("../src/config/connection.ts");

const requestId = "394b4c18-7175-43d7-a8e3-d07a2bb129b6";
const targetSessionId = "session-after-deploy";
const verifyStaff = async () => ({ ok: true, identity: { role: "STAFF_WEB" } });

// Format used before session-switch completion was added; represents a hash already stored in DO.
function oldRequestHash(allowActivePreviousSession) {
	return createHash("sha256").update(JSON.stringify({
		allowActivePreviousSession, replaceIncomplete: false, targetSessionId,
	})).digest("hex");
}

function request(body) {
	return new Request("http://localhost:8787/api/admin/device-switches", {
		method: "POST",
		headers: {
			Origin: "http://localhost:3000", "Content-Type": "application/json",
			Cookie: "machikane26_staff_session=staff-token",
		},
		body: JSON.stringify(body),
	});
}

test("old switch requests retain their stored hash across deployment without passing the bypass to DeviceManager", async () => {
	for (const flag of [undefined, false, true]) {
		const persistedHash = oldRequestHash(flag === true);
		let calls = 0;
		const manager = {
			async startSwitch(input) {
				calls += 1;
				assert.equal(Object.hasOwn(input, "allowActivePreviousSession"), false);
				assert.equal(input.requestId, requestId);
				assert.equal(input.requestHash, persistedHash, `legacy flag: ${flag}`);
				return { ok: true, replayed: true, deviceSwitch: { switchId: "saved-switch" } };
			},
		};
		const env = { DEVICE_MANAGER: { getByName: () => manager } };
		const body = { requestId, targetSessionId, ...(flag === undefined ? {} : { allowActivePreviousSession: flag }) };
		const response = await handleAdminRequest(request(body), env, DEVELOPMENT_CONNECTION, verifyStaff);
		assert.equal(response.status, 202);
		assert.equal((await response.json()).replayed, true);
		assert.equal(calls, 1);
	}
});

test("the deprecated switch flag must still be a boolean and unrelated properties are rejected", async () => {
	const env = { DEVICE_MANAGER: { getByName() { assert.fail("invalid requests must not reach the DO"); } } };
	for (const extra of [{ allowActivePreviousSession: "true" }, { allowActivePreviousSession: null }, { unknown: true }]) {
		const response = await handleAdminRequest(request({ requestId, targetSessionId, ...extra }), env, DEVELOPMENT_CONNECTION, verifyStaff);
		assert.equal(response.status, 400);
		assert.deepEqual(await response.json(), { error: "INVALID_REQUEST" });
	}
});
