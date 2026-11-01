import assert from "node:assert/strict";
import { test } from "node:test";
import { arManagementEndpoint } from "../src/features/staff/session-management/ar-management-endpoint.ts";

test("Staff endpoint becomes the iPad management endpoint without session-specific parameters", () => {
  assert.equal(arManagementEndpoint("wss://example.test/ws?sessionId=old&role=STAFF_WEB"), "wss://example.test/ws/device-control");
  assert.equal(arManagementEndpoint("ws://192.168.1.2:8787/ws#example"), "ws://192.168.1.2:8787/ws/device-control");
  assert.equal(arManagementEndpoint("https://example.test/ws"), null);
  assert.equal(arManagementEndpoint("wss://user:password@example.test/ws"), null);
  assert.equal(arManagementEndpoint("not a URL"), null);
});
