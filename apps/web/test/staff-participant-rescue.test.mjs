import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const load = createRequire(import.meta.url);
const {
  participantRescuePath, participantRescueSessionId, requestParticipantRescue, mockParticipantRescue,
} = load("../src/features/staff/session-management/participant-rescue.ts");
const { StaffHttpError } = load("../src/features/staff/session-management/http.ts");

const management = (status, phase = "OBSERVATION") => ({ currentSession: { sessionId: "s-1", status, phase } });

test("the rescue QR is offered before and during a game, not after it finished", () => {
  assert.equal(participantRescueSessionId(null), null);
  assert.equal(participantRescueSessionId({ currentSession: null }), null);
  assert.equal(participantRescueSessionId(management("WAITING")), "s-1");
  assert.equal(participantRescueSessionId(management("ACTIVE", "FINAL")), "s-1");
  assert.equal(participantRescueSessionId(management("ACTIVE", "FINISHED")), null);
  assert.equal(participantRescueSessionId(management("FINISHED", "FINISHED")), null);
});

test("the rescue request posts to the team's Staff endpoint and returns the join URL", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
    sessionId: "s 1", teamId: "B", joinUrl: "https://example.test/join?code=abc", expiresAt: "2026-11-02T10:05:00.000Z",
  }));
  const result = await requestParticipantRescue("s 1", "B");
  assert.deepEqual(result, { teamId: "B", joinUrl: "https://example.test/join?code=abc", expiresAt: "2026-11-02T10:05:00.000Z" });
  const [path, options] = fetch.mock.calls[0].arguments;
  assert.equal(path, "/api/admin/sessions/s%201/teams/B/participant-rescue");
  assert.equal(path, participantRescuePath("s 1", "B"));
  assert.equal(options.method, "POST");
});

test("a team that never joined is explained instead of a generic failure", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: "TEAM_NOT_JOINED" }, { status: 409 }));
  await assert.rejects(requestParticipantRescue("s-1", "C"),
    (error) => error instanceof StaffHttpError && error.code === "TEAM_NOT_JOINED" && error.message.includes("AR端末"));
});

test("the mock rescue uses the mock join code for the team", () => {
  const rescue = mockParticipantRescue("http://localhost:3000", "D", 0);
  assert.equal(rescue.joinUrl, "http://localhost:3000/join?code=D");
  assert.equal(rescue.expiresAt, new Date(5 * 60_000).toISOString());
});
