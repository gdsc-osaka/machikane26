import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const load = createRequire(import.meta.url);
const { staffHttp, StaffHttpError } = load("../src/features/staff/session-management/http.ts");

test("Staff logout accepts 204 without parsing a response body", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  assert.equal(await staffHttp("/api/auth/staff/logout", {}), undefined);
});

test("Staff HTTP still returns JSON and rejects server errors or invalid JSON", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ sessionId: "current-session" }));
  assert.deepEqual(await staffHttp("/api/admin/session-management"), { sessionId: "current-session" });
  fetch.mock.mockImplementation(async () => Response.json({ error: "UNAVAILABLE" }, { status: 503 }));
  await assert.rejects(staffHttp("/api/auth/staff/logout", {}), (error) => error instanceof StaffHttpError && error.status === 503);
  fetch.mock.mockImplementation(async () => new Response("invalid JSON", { status: 200 }));
  await assert.rejects(staffHttp("/api/admin/session-management"), (error) => error instanceof StaffHttpError && error.code === "UNAVAILABLE");
});

test("a stalled management request fails closed within the deadline", async (t) => {
  let signal;
  t.mock.method(globalThis, "fetch", async (_path, options) => {
    signal = options.signal;
    return new Promise(() => {});
  });
  await assert.rejects(staffHttp("/api/admin/session-management", undefined, 5),
    (error) => error instanceof StaffHttpError && error.code === "UNAVAILABLE");
  assert.equal(signal.aborted, true);
});
