import assert from "node:assert/strict";
import { test } from "node:test";
import type { StorageLike } from "../src/features/nova/run-storage.ts";
import {
  checkShouldLatchAchievement,
  clearAchievementLatch,
  clearOtherAchievementSession,
  loadAchievementLatch,
  saveAchievementLatch,
  sanitizeAchievementResolution,
  sanitizeTeamAchievement,
  validateAchievementLatchData,
  validateSanitizedPresentation,
  type SanitizedAchievementPresentation,
} from "../src/features/nova/achievement-hold.ts";
import type { AchievementResolution, TeamAchievement } from "../src/features/nova/achievement-results.ts";

function createMockStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

test("checkShouldLatchAchievement triggers exclusively on real 3D Q06 playback reaching 16.684 sec", () => {
  // 1. Before threshold (16.684) in real 3D Q06: strictly false
  assert.equal(checkShouldLatchAchievement({ cueId: "Q06_ENDING", playbackTimeSec: 0, isLive3d: true }), false);
  assert.equal(checkShouldLatchAchievement({ cueId: "Q06_ENDING", playbackTimeSec: 10.5, isLive3d: true }), false);
  assert.equal(checkShouldLatchAchievement({ cueId: "Q06_ENDING", playbackTimeSec: 16.683, isLive3d: true }), false);

  // 2. Exactly at or after threshold in real 3D Q06: true
  assert.equal(checkShouldLatchAchievement({ cueId: "Q06_ENDING", playbackTimeSec: 16.684, isLive3d: true }), true);
  assert.equal(checkShouldLatchAchievement({ cueId: "Q06_ENDING", playbackTimeSec: 20.0, isLive3d: true }), true);
  assert.equal(checkShouldLatchAchievement({ cueId: "Q06_ENDING", playbackTimeSec: 25.505, isLive3d: true }), true);
  assert.equal(checkShouldLatchAchievement({ cueId: "Q06_ENDING", playbackTimeSec: 35.0, isLive3d: true }), true);

  // 3. MP4 mode (not 3D) policy unchanged: never triggers timing latch (no unsupported MP4 timing)
  assert.equal(checkShouldLatchAchievement({ cueId: "Q06_ENDING", playbackTimeSec: 20.0, isLive3d: false }), false);

  // 4. Other cues or null: never triggers
  assert.equal(checkShouldLatchAchievement({ cueId: null, playbackTimeSec: 20.0, isLive3d: true }), false);
  assert.equal(checkShouldLatchAchievement({ cueId: "Q01_INTRO", playbackTimeSec: 20.0, isLive3d: true }), false);
  assert.equal(checkShouldLatchAchievement({ cueId: "Q05_SUCCESS", playbackTimeSec: 20.0, isLive3d: true }), false);
  assert.equal(checkShouldLatchAchievement({ cueId: "TIME_LEFT_10", playbackTimeSec: 20.0, isLive3d: true }), false);
});

test("sanitizeTeamAchievement extracts only public display properties without raw values or snapshots", () => {
  const dirtyTeam: TeamAchievement & {
    rawObservationAngle?: number;
    secretToken?: string;
    rawSnapshot?: unknown;
  } = {
    teamId: "A",
    teamName: "チームA",
    observation: { state: "COMPLETED", label: "入力完了" },
    interferenceRemoval: { state: "COMPLETED", label: "完了" },
    reverseTracing: { state: "COMPLETED", label: "完了" },
    clearTime: "4:35",
    rawObservationAngle: 90,
    secretToken: "secret-token-123",
    rawSnapshot: { complex: "object" },
  };

  const sanitized = sanitizeTeamAchievement(dirtyTeam);
  assert.equal(sanitized.teamId, "A");
  assert.equal(sanitized.teamName, "チームA");
  assert.equal(sanitized.observation.state, "COMPLETED");
  assert.equal(sanitized.observation.label, "入力完了");
  assert.equal(sanitized.clearTime, "4:35");

  // Ensure raw sensitive keys are completely omitted
  assert.equal("rawObservationAngle" in sanitized, false);
  assert.equal("secretToken" in sanitized, false);
  assert.equal("rawSnapshot" in sanitized, false);
});

test("sanitizeAchievementResolution handles empty, unavailable, and ready states cleanly", () => {
  const readyRes: AchievementResolution = {
    status: "READY",
    teams: [
      {
        teamId: "B",
        teamName: "チームB",
        observation: { state: "COMPLETED", label: "入力完了" },
        interferenceRemoval: { state: "COMPLETED", label: "完了" },
        reverseTracing: { state: "UNCOMPLETED", label: "未完了" },
        clearTime: null,
      },
    ],
  };
  const sanitized = sanitizeAchievementResolution(readyRes);
  assert.equal(sanitized.status, "READY");
  assert.equal(sanitized.teams.length, 1);
  assert.equal(sanitized.teams[0]?.teamId, "B");
  assert.equal(sanitized.teams[0]?.clearTime, null);

  const unavailableRes: AchievementResolution = {
    status: "UNAVAILABLE",
    reason: "接続切断中",
    teams: [],
  };
  const sanitizedUnavail = sanitizeAchievementResolution(unavailableRes);
  assert.equal(sanitizedUnavail.status, "UNAVAILABLE");
  assert.equal(sanitizedUnavail.reason, "接続切断中");
  assert.equal(sanitizedUnavail.teams.length, 0);
});

test("validateSanitizedPresentation rejects malformed or fabricated structures", () => {
  // Valid presentation
  const valid: SanitizedAchievementPresentation = {
    status: "READY",
    teams: [
      {
        teamId: "A",
        teamName: "チームA",
        observation: { state: "COMPLETED", label: "入力完了" },
        interferenceRemoval: { state: "COMPLETED", label: "完了" },
        reverseTracing: { state: "COMPLETED", label: "完了" },
        clearTime: "5:12",
      },
    ],
  };
  assert.ok(validateSanitizedPresentation(valid) !== null);

  // Invalid status
  assert.equal(validateSanitizedPresentation({ ...valid, status: "INVALID" }), null);

  // Missing teams
  assert.equal(validateSanitizedPresentation({ status: "READY" }), null);

  // Invalid observation state
  const badObs = {
    status: "READY",
    teams: [
      {
        teamId: "A",
        teamName: "チームA",
        observation: { state: "HACKED", label: "入力完了" },
        interferenceRemoval: { state: "COMPLETED", label: "完了" },
        reverseTracing: { state: "COMPLETED", label: "完了" },
        clearTime: null,
      },
    ],
  };
  assert.equal(validateSanitizedPresentation(badObs), null);

  // Numeric clearTime instead of string/null
  const badTime = {
    status: "READY",
    teams: [
      {
        teamId: "A",
        teamName: "チームA",
        observation: { state: "COMPLETED", label: "入力完了" },
        interferenceRemoval: { state: "COMPLETED", label: "完了" },
        reverseTracing: { state: "COMPLETED", label: "完了" },
        clearTime: 12345,
      },
    ],
  };
  assert.equal(validateSanitizedPresentation(badTime), null);
});

test("saveAchievementLatch and loadAchievementLatch strictly isolate sessions and validate on reload", () => {
  const storage = createMockStorage();
  const session1 = "session-2026-001";
  const session2 = "session-2026-002";

  const pres1: SanitizedAchievementPresentation = {
    status: "READY",
    teams: [
      {
        teamId: "A",
        teamName: "チームA",
        observation: { state: "COMPLETED", label: "入力完了" },
        interferenceRemoval: { state: "COMPLETED", label: "完了" },
        reverseTracing: { state: "COMPLETED", label: "完了" },
        clearTime: "3:45",
      },
    ],
  };

  // 1. Save latch for session 1
  const saveRes = saveAchievementLatch(session1, pres1, storage, 1700000000000);
  assert.equal(saveRes.ok, true);

  // 2. Reload with same session restores latch and sanitized presentation
  const loadedSame = loadAchievementLatch(session1, storage);
  assert.ok(loadedSame !== null);
  assert.equal(loadedSame.sessionId, session1);
  assert.equal(loadedSame.latched, true);
  assert.equal(loadedSame.presentation.teams[0]?.teamId, "A");
  assert.equal(loadedSame.presentation.teams[0]?.clearTime, "3:45");

  // 3. Requesting different session returns null: strictly no old data leaking into new session
  const loadedOther = loadAchievementLatch(session2, storage);
  assert.equal(loadedOther, null);

  // Selecting the same session retains the record. A new session removes it permanently.
  assert.equal(clearOtherAchievementSession(session1, storage).ok, true);
  assert.ok(loadAchievementLatch(session1, storage));
  assert.equal(clearOtherAchievementSession(session2, storage).ok, true);
  assert.equal(loadAchievementLatch(session1, storage), null);
  assert.equal(saveAchievementLatch(session1, pres1, storage, 1700000000000).ok, true);

  // 4. Session clear removes persisted record to prevent resurrection
  clearAchievementLatch(session1, storage);
  assert.equal(loadAchievementLatch(session1, storage), null);
});

test("storage unavailable is handled gracefully without crashing", () => {
  const brokenStorage: StorageLike = {
    getItem() {
      throw new Error("SecurityError: localStorage is disabled");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
  };

  const pres: SanitizedAchievementPresentation = {
    status: "READY",
    teams: [],
  };

  // Save handles exception gracefully and reports failure
  const saveRes = saveAchievementLatch("s-test", pres, brokenStorage);
  assert.equal(saveRes.ok, false);
  assert.match(saveRes.error ?? "", /QuotaExceededError/);

  // Load handles exception gracefully
  const loadRes = loadAchievementLatch("s-test", brokenStorage);
  assert.equal(loadRes, null);

  // Missing storage entirely handles gracefully
  const nullSave = saveAchievementLatch("s-test", pres, undefined);
  assert.equal(nullSave.ok, false);
});
