import assert from "node:assert/strict";
import { test } from "node:test";
import { readAfterStoryAccess } from "../src/features/participant/after-story-access.ts";

const signal = () => new AbortController().signal;
const response = (status: number, body: unknown) => (async () => Response.json(body, { status })) as typeof fetch;

test("after-story access distinguishes authorization, incomplete progress and expiry", async () => {
  assert.deepEqual(await readAfterStoryAccess(signal(), response(200, { afterStoryAvailableUntil: "2027-01-01T00:00:00+09:00" })), {
    status: "allowed", availableUntil: "2027-01-01T00:00:00+09:00",
  });
  assert.deepEqual(await readAfterStoryAccess(signal(), response(403, { error: "NOT_CLEARED", teamId: "B" })), { status: "not-cleared", teamId: "B" });
  assert.deepEqual(await readAfterStoryAccess(signal(), response(401, { error: "EXPIRED" })), { status: "expired" });
  assert.deepEqual(await readAfterStoryAccess(signal(), response(401, { error: "REVOKED" })), { status: "unregistered" });
});

test("missing deadlines, invalid responses and network failures fail closed", async () => {
  for (const [status, body] of [[200, {}], [200, { afterStoryAvailableUntil: "invalid" }], [503, { error: "UNAVAILABLE" }], [403, { error: "NOT_CLEARED", teamId: "E" }]] as const) {
    assert.equal((await readAfterStoryAccess(signal(), response(status, body))).status, "unavailable");
  }
  assert.equal((await readAfterStoryAccess(signal(), (async () => { throw new Error("Offline"); }) as typeof fetch)).status, "unavailable");
});
