// 生成した検証コードが、message-catalog の例を受け付け、壊れた message を弾くことを確かめる。
//   npm test --workspace @machikane26/ts-contracts
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import validate from "../src/generated/validate-message.js";

const envelope = (type, payload, extra = {}) => ({
  protocolVersion: "0.1",
  type,
  sessionId: "session-001",
  teamId: "A",
  timestamp: "2026-10-05T10:00:00.000Z",
  payload,
  ...extra,
});

const participantSync = {
  role: "PARTICIPANT_WEB",
  sessionStatus: "ACTIVE",
  phase: "INTERFERENCE",
  teamId: "A",
  wavelength: null,
  sensitivity: null,
  interferenceCleared: false,
  finalPuzzleUnlocked: false,
  coordinatesRevealed: false,
  ready: false,
  stopWaveEffectStarted: false,
  stopWaveEffectStartedAt: null,
  stopWaveEffectEndsAt: null,
  gameClearedAt: null,
  result: null,
  afterStoryAvailableUntil: "2027-01-01T00:00:00+09:00",
  interferenceEndsAt: null,
  observation: null,
  coordinatesSubmission: null,
};

const requestId = "0192f0c4-7a3e-7b1c-9d2e-3f4a5b6c7d8e";

test("Hardware STATE_SYNC validates its persistent output snapshot", () => {
  const sync = (activeEffects) => envelope("STATE_SYNC", { role: "HARDWARE", activeEffects }, {
    sessionId: null, teamId: null, stateVersion: 12,
  });
  assert.equal(validate(sync([])), true);
  assert.equal(validate(sync([{ effectType: "INTERFERENCE_WARNING_LIGHT" }])), true);
  assert.equal(validate(sync([{ effectType: "DIM_LIGHT" }])), true);
  assert.equal(validate(sync([{ effectType: "SUCCESS_SOUND" }])), false);
  assert.equal(validate(sync([{ effectType: "DIM_LIGHT", sessionId: "session-1" }])), false);
});

test("参加者向け STATE_SYNC を受け付ける", () => {
  assert.equal(validate(envelope("STATE_SYNC", participantSync, { stateVersion: 3 })), true);
});

test("STATE_SYNC は stateVersion が必須", () => {
  assert.equal(validate(envelope("STATE_SYNC", participantSync)), false);
});

test("Staff reverse trace duration accepts missing, null and nonnegative integers only", () => {
  const team = { teamId: "A", wavelength: null, sensitivity: null, interferenceCleared: true,
    finalPuzzleUnlocked: true, coordinatesRevealed: true, ready: false, result: null,
    observation: null, coordinatesSubmission: null };
  const staffSync = (entry) => envelope("STATE_SYNC", { role: "STAFF_WEB", sessionStatus: "ACTIVE",
    phase: "INTERFERENCE", teams: [entry], participatingTeamIds: ["A"], stopWaveEffectStarted: false,
    stopWaveEffectStartedAt: null, stopWaveEffectEndsAt: null, gameClearedAt: null }, { teamId: null, stateVersion: 1 });
  assert.equal(validate(staffSync(team)), true, "old server may omit the field");
  for (const value of [null, 0, 192000, Number.MAX_SAFE_INTEGER]) {
    assert.equal(validate(staffSync({ ...team, reverseTraceElapsedMs: value })), true, String(value));
  }
  for (const value of [-1, 1.5, "192000", Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(validate(staffSync({ ...team, reverseTraceElapsedMs: value })), false, String(value));
  }
  assert.equal(validate(staffSync({ ...team, coordinatesRevealedAt: "2026-10-29T10:00:00Z" })), false,
    "internal completion timestamp is not a Staff wire property");
});

test("OBSERVATION_SUBMITTED は水平角 yaw（0〜360）を受け付ける", () => {
  const ok = envelope("OBSERVATION_SUBMITTED", { pointId: "A-1", yaw: 210 }, { requestId });
  assert.equal(validate(ok), true);
  const outOfRange = envelope("OBSERVATION_SUBMITTED", { pointId: "A-1", yaw: 361 }, { requestId });
  assert.equal(validate(outOfRange), false);
});

test("COORDINATES_SUBMITTED は度単位のRA 0〜359 / DEC −90〜90", () => {
  for (const coordinates of [{ ra: 0, dec: -90 }, { ra: 200, dec: -25 }, { ra: 359, dec: 90 }]) {
    assert.equal(validate(envelope("COORDINATES_SUBMITTED", { coordinates }, { requestId })), true);
  }
  for (const coordinates of [{ ra: -1, dec: 0 }, { ra: 360, dec: 0 }, { ra: 0, dec: -91 }, { ra: 0, dec: 91 }, { ra: 12.5, dec: 1 }]) {
    assert.equal(validate(envelope("COORDINATES_SUBMITTED", { coordinates }, { requestId })), false);
  }
});

test("STOP_WAVE_EFFECT_STARTED と GAME_CLEARED を受け付ける", () => {
  const started = envelope(
    "STOP_WAVE_EFFECT_STARTED",
    { started: true, startedAt: "2026-10-05T10:00:00.000Z", endsAt: "2026-10-05T10:00:15.000Z" },
    { teamId: null, stateVersion: 10 },
  );
  const cleared = envelope(
    "GAME_CLEARED",
    { clearedAt: "2026-10-05T10:00:15.000Z" },
    { teamId: null, stateVersion: 11 },
  );
  assert.equal(validate(started), true, JSON.stringify(validate.errors));
  assert.equal(validate(cleared), true, JSON.stringify(validate.errors));
});

test("知らない type と余分な field を弾く", () => {
  assert.equal(validate(envelope("UNKNOWN", {})), false);
  assert.equal(validate({ ...envelope("STATE_SYNC", participantSync, { stateVersion: 1 }), extra: 1 }), false);
});

test("Staffの中謎設定は片方だけでも指定できるが、空の設定や不正な値は拒否する", () => {
  for (const settings of [{ wavelength: 450 }, { sensitivity: "High" }, { wavelength: 420, sensitivity: "Low" }]) {
    assert.equal(validate(envelope("INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED", { teamId: "A", ...settings }, { requestId, teamId: null })), true);
  }
  for (const settings of [{}, { wavelength: 451 }, { sensitivity: "Unknown" }]) {
    assert.equal(validate(envelope("INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED", { teamId: "A", ...settings }, { requestId, teamId: null })), false);
  }
});

test("session Schemaのチームリセット要求も生成されたvalidatorで検証する", () => {
  assert.equal(validate(envelope("TEAM_RESET_REQUESTED", { teamId: "A" }, { requestId, teamId: null })), true);
  assert.equal(validate(envelope("TEAM_RESET_REQUESTED", { teamId: "E" }, { requestId, teamId: null })), false);
});

test("日時と UUID の形式を検証する", () => {
  const badTime = envelope("STATE_SYNC", participantSync, { stateVersion: 1, timestamp: "yesterday" });
  const badId = envelope("OBSERVATION_SUBMITTED", { pointId: "A-1", yaw: 210 }, { requestId: "abc" });
  assert.equal(validate(badTime), false);
  assert.equal(validate(badId), false);
});

test("Staffの代理設定は片方だけ指定できるが、空の設定や不正値は拒否する", () => {
  for (const settings of [{ wavelength: 450 }, { sensitivity: "High" }, { wavelength: 420, sensitivity: "Low" }]) {
    assert.equal(validate(envelope("INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED", { teamId: "A", ...settings }, { requestId, teamId: null })), true);
  }
  for (const settings of [{}, { wavelength: 451 }, { sensitivity: "Unknown" }]) {
    assert.equal(validate(envelope("INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED", { teamId: "A", ...settings }, { requestId, teamId: null })), false);
  }
});

test("mainのチームリセットSchemaも共有validatorに含む", () => {
  assert.equal(validate(envelope("TEAM_RESET_REQUESTED", { teamId: "A" }, { requestId, teamId: null })), true);
  assert.equal(validate(envelope("TEAM_RESET_REQUESTED", { teamId: "E" }, { requestId, teamId: null })), false);
});

test("管理接続の契約例も共有validatorで検証し、ゲームのsessionやstateVersionを拒否する", () => {
  const catalog = readFileSync(new URL("../../protocol/docs/message-catalog.md", import.meta.url), "utf8");
  const examples = [...catalog.matchAll(/```json\s*([\s\S]*?)```/g)]
    .map((match) => JSON.parse(match[1])).filter(({ type }) => type.startsWith("AR_SESSION_"));
  assert.deepEqual([...new Set(examples.map(({ type }) => type))].sort(), [
    "AR_SESSION_ASSIGNMENT_SET", "AR_SESSION_SWITCH_STATUS", "AR_SESSION_SWITCH_STATUS_RESULT",
  ]);
  for (const example of examples) {
    const message = envelope(example.type, example.payload, {
      sessionId: null, teamId: null,
      ...(example.type === "AR_SESSION_ASSIGNMENT_SET" ? {} : { requestId }), ...example,
    });
    assert.equal(validate(message), true, `${example.type}: ${JSON.stringify(validate.errors)}`);
    assert.equal(validate({ ...message, sessionId: "old-session" }), false);
    assert.equal(validate({ ...message, stateVersion: 1 }), false);
  }
});
