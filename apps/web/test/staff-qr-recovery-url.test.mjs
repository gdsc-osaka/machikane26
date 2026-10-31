import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const load = createRequire(import.meta.url);
const { participantRecoveryUrl } = load("../src/features/staff/session-management/participant-recovery-url.ts");

test("the recovery URL points to setup at the domain root", () => {
  assert.equal(participantRecoveryUrl("https://example.test", "/staff"), "https://example.test/setup");
});

test("the recovery URL preserves an app prefix such as /game", () => {
  assert.equal(participantRecoveryUrl("https://example.test", "/game/staff"), "https://example.test/game/setup");
  assert.equal(participantRecoveryUrl("https://example.test", "/game/staff/cue"), "https://example.test/game/setup");
});
