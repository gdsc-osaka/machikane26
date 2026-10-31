const assert = require("node:assert/strict");
const test = require("node:test");
const { handleAdminRequest } = require("../src/http/admin.ts");
const { DEVELOPMENT_CONNECTION } = require("../src/config/connection.ts");

const verifyStaff = async () => ({ ok: true, identity: { role: "STAFF_WEB" } });
const configuration = { soundClientId: "sound-pc-01", ledClientId: "led-01" };
const update = { configuration, expectedConfiguration: configuration };
function request(body, headers = {}) {
  return new Request("http://localhost:8788/api/admin/hardware", {
    method: body === undefined ? "GET" : "POST",
    headers: { Cookie: "machikane26_staff_session=fixture-staff", Origin: "http://localhost:3000", "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test("Hardware monitoring requires Staff authentication and ID updates require an allowed Origin", async () => {
  const noBinding = { HARDWARE_HUB: { getByName() { assert.fail("denied requests cannot reach HardwareHub"); } } };
  const anonymous = await handleAdminRequest(request(undefined, { Cookie: "" }), noBinding, DEVELOPMENT_CONNECTION, verifyStaff);
  assert.equal(anonymous.status, 401);
  const participant = await handleAdminRequest(request(), noBinding, DEVELOPMENT_CONNECTION,
    async () => ({ ok: true, identity: { role: "PARTICIPANT_WEB" } }));
  assert.equal(participant.status, 403);
  const crossSite = await handleAdminRequest(request(update, { Origin: "https://other.example" }), noBinding, DEVELOPMENT_CONNECTION, verifyStaff);
  assert.equal(crossSite.status, 403);
});

test("Hardware API returns uncached status and validates both expected client IDs before saving", async () => {
  let saved = null;
  const status = { configuration, devices: [], otherConnectedClientIds: [], checkedAt: new Date().toISOString() };
  const env = { HARDWARE_HUB: { getByName: () => ({
    getConnectionStatus: async () => status,
    configureDevices: async (value, expected) => { saved = { configuration: value, expectedConfiguration: expected }; return true; },
  }) } };
  const get = await handleAdminRequest(request(), env, DEVELOPMENT_CONNECTION, verifyStaff);
  assert.equal(get.status, 200);
  assert.equal(get.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await get.json(), status);
  const post = await handleAdminRequest(request(update), env, DEVELOPMENT_CONNECTION, verifyStaff);
  assert.equal(post.status, 200);
  assert.deepEqual(saved, update);
  saved = null;
  for (const invalid of [null, {}, configuration, { ...update, extra: true },
    { ...update, configuration: { ...configuration, ledClientId: "sound-pc-01" } },
    { ...update, configuration: { ...configuration, soundClientId: "not an id" } },
    { configuration }, { ...update, expectedConfiguration: {} }]) {
    assert.equal((await handleAdminRequest(request(invalid), env, DEVELOPMENT_CONNECTION, verifyStaff)).status, 400);
  }
  assert.equal(saved, null);
});

test("a stale Hardware configuration is returned as CONFLICT without claiming success", async () => {
  const env = { HARDWARE_HUB: { getByName: () => ({
    configureDevices: async () => false,
    getConnectionStatus() { assert.fail("a failed save must not return a successful status"); },
  }) } };
  const result = await handleAdminRequest(request(update), env, DEVELOPMENT_CONNECTION, verifyStaff);
  assert.equal(result.status, 409);
  assert.deepEqual(await result.json(), { error: "CONFLICT" });
});

test("Hub errors are reported as unavailable rather than disconnected", async () => {
  const env = { HARDWARE_HUB: { getByName: () => ({ getConnectionStatus() { throw new Error("unavailable"); } }) } };
  const result = await handleAdminRequest(request(), env, DEVELOPMENT_CONNECTION, verifyStaff);
  assert.equal(result.status, 503);
  assert.deepEqual(await result.json(), { error: "UNAVAILABLE" });
});
