import assert from "node:assert/strict";
import { test } from "node:test";
import type { NovaSnapshot, NovaTeamSnapshot } from "../src/features/nova/model.ts";
import { toNovaTeamSnapshot, type StaffTeamStateWithOptionalObservation } from "../src/features/nova/server-adapter.ts";
import {
  isNovaEndingAchievementVisible,
  isFreshAchievementSnapshot,
  formatReverseTraceTime,
  mapBooleanAchievement,
  mapObservationStatus,
  NOVA_Q06_ACHIEVEMENT_END_SEC,
  NOVA_Q06_ACHIEVEMENT_START_SEC,
  resolveNovaTeamAchievements,
} from "../src/features/nova/achievement-results.ts";

test("clear time shows real elapsed minutes and seconds only", () => {
  assert.equal(formatReverseTraceTime(275900), "4:35");
  assert.equal(formatReverseTraceTime(0), "0:00");
  assert.equal(formatReverseTraceTime(1215000), "20:15");
  assert.equal(formatReverseTraceTime(null), null);
  assert.equal(formatReverseTraceTime(-1), null);
  assert.equal(formatReverseTraceTime(NaN), null);
  assert.equal(formatReverseTraceTime(1.5), null);
});

test("a clock-only republication does not restore a stale result", () => {
  const old = { sessionId: "s", connectionEpoch: "e", receivedSeq: 3 };
  assert.equal(isFreshAchievementSnapshot(old, { ...old }), false);
  assert.equal(isFreshAchievementSnapshot(old, { ...old, receivedSeq: 4 }), true);
  assert.equal(isFreshAchievementSnapshot(old, { ...old, connectionEpoch: "new", receivedSeq: 1 }), true);
});

test("missing server flags are never presented as incomplete achievements", () => {
  const team = toNovaTeamSnapshot({ teamId: "A", observation: null } as StaffTeamStateWithOptionalObservation);
  const snapshot = createMockSnapshot({ participatingTeamIds: ["A"], teams: [team] });
  const [result] = resolveNovaTeamAchievements({ snapshot, sessionId: "test-session" }).teams;
  assert.equal(result?.observation.label, "未入力");
  assert.equal(result?.interferenceRemoval.state, "UNKNOWN");
  assert.equal(result?.reverseTracing.state, "UNKNOWN");
});

test("the server's clear time reaches completed teams only", () => {
  const team = toNovaTeamSnapshot({ teamId: "A", observation: null, finalPuzzleUnlocked: true,
    coordinatesRevealed: true, reverseTraceElapsedMs: 275900 } as StaffTeamStateWithOptionalObservation);
  const snapshot = createMockSnapshot({ participatingTeamIds: ["A"], teams: [team] });
  assert.equal(resolveNovaTeamAchievements({ snapshot, sessionId: "test-session" }).teams[0]?.clearTime, "4:35");
  assert.equal(resolveNovaTeamAchievements({ snapshot: { ...snapshot, teams: [{ ...team, coordinatesRevealed: false }] },
    sessionId: "test-session" }).teams[0]?.clearTime, null);
  assert.equal(toNovaTeamSnapshot({ ...team, teamId: "A", reverseTraceElapsedMs: -1 } as unknown as StaffTeamStateWithOptionalObservation).reverseTraceElapsedMs, null);
});

function createMockSnapshot(overrides?: Partial<NovaSnapshot>): NovaSnapshot {
  return {
    sessionId: "test-session",
    connectionEpoch: "epoch-1",
    receivedSeq: 1,
    stateVersion: 1,
    receivedAt: Date.now(),
    sessionStatus: "ACTIVE",
    phase: "FINISHED",
    teams: [],
    participatingTeamIds: null,
    stopWaveEffectStarted: true,
    stopWaveEffectStartedAt: null,
    stopWaveEffectEndsAt: null,
    gameClearedAt: null,
    ...overrides,
  };
}

test("isNovaEndingAchievementVisible accurately isolates the Q06 ending research record speech segment", () => {
  // Other cues or null must never show achievement
  assert.equal(isNovaEndingAchievementVisible({ cueId: null, playbackTimeSec: 20.0 }), false);
  assert.equal(isNovaEndingAchievementVisible({ cueId: "Q01_INTRO", playbackTimeSec: 20.0 }), false);
  assert.equal(isNovaEndingAchievementVisible({ cueId: "Q05_SUCCESS", playbackTimeSec: 20.0 }), false);

  // Q06_ENDING timing boundaries based on public/nova/scenes_manifest.json chunk 3 (16.684s - 25.505s)
  assert.equal(isNovaEndingAchievementVisible({ cueId: "Q06_ENDING", playbackTimeSec: 0 }), false);
  assert.equal(isNovaEndingAchievementVisible({ cueId: "Q06_ENDING", playbackTimeSec: 16.683 }), false);
  assert.equal(
    isNovaEndingAchievementVisible({ cueId: "Q06_ENDING", playbackTimeSec: NOVA_Q06_ACHIEVEMENT_START_SEC }),
    true
  );
  assert.equal(isNovaEndingAchievementVisible({ cueId: "Q06_ENDING", playbackTimeSec: 20.0 }), true);
  assert.equal(isNovaEndingAchievementVisible({ cueId: "Q06_ENDING", playbackTimeSec: 25.055 }), true);
  assert.equal(isNovaEndingAchievementVisible({ cueId: "Q06_ENDING", playbackTimeSec: 25.504 }), true);
  assert.equal(
    isNovaEndingAchievementVisible({ cueId: "Q06_ENDING", playbackTimeSec: NOVA_Q06_ACHIEVEMENT_END_SEC }),
    false
  );
  assert.equal(isNovaEndingAchievementVisible({ cueId: "Q06_ENDING", playbackTimeSec: 35.0 }), false);
});

test("mapObservationStatus maps CORRECT and INCORRECT both to submitted without revealing answers", () => {
  // observationStatus CORRECT or INCORRECT means input, UNSUBMITTED means not yet, UNKNOWN unknown
  const correct = mapObservationStatus("CORRECT");
  assert.equal(correct.state, "COMPLETED");
  assert.equal(correct.label, "入力完了");

  const incorrect = mapObservationStatus("INCORRECT");
  assert.equal(incorrect.state, "COMPLETED");
  assert.equal(incorrect.label, "入力完了");

  const unsubmitted = mapObservationStatus("UNSUBMITTED");
  assert.equal(unsubmitted.state, "UNCOMPLETED");
  assert.equal(unsubmitted.label, "未入力");

  const unknown = mapObservationStatus("UNKNOWN");
  assert.equal(unknown.state, "UNKNOWN");
  assert.equal(unknown.label, "不明");

  const nullVal = mapObservationStatus(null);
  assert.equal(nullVal.state, "UNKNOWN");
  assert.equal(nullVal.label, "不明");
});

test("mapBooleanAchievement distinctly differentiates true, false, and unknown states without false credit", () => {
  const completed = mapBooleanAchievement(true);
  assert.equal(completed.state, "COMPLETED");
  assert.equal(completed.label, "完了");

  const uncompleted = mapBooleanAchievement(false);
  assert.equal(uncompleted.state, "UNCOMPLETED");
  assert.equal(uncompleted.label, "未完了");

  const unknown = mapBooleanAchievement(null);
  assert.equal(unknown.state, "UNKNOWN");
  assert.equal(unknown.label, "不明");
});

test("resolveNovaTeamAchievements guards against null snapshot, session mismatch, or stale state", () => {
  const snapshot = createMockSnapshot({ sessionId: "session-alpha" });

  // null snapshot
  const nullSnap = resolveNovaTeamAchievements({ snapshot: null, sessionId: "session-alpha" });
  assert.equal(nullSnap.status, "UNAVAILABLE");
  assert.equal(nullSnap.teams.length, 0);

  // null sessionId
  const nullSession = resolveNovaTeamAchievements({ snapshot, sessionId: null });
  assert.equal(nullSession.status, "UNAVAILABLE");
  assert.equal(nullSession.teams.length, 0);

  // session mismatch (e.g. session switched while old snapshot lingered)
  const mismatch = resolveNovaTeamAchievements({ snapshot, sessionId: "session-beta" });
  assert.equal(mismatch.status, "UNAVAILABLE");
  assert.equal(mismatch.teams.length, 0);
});

test("resolveNovaTeamAchievements distinguishes unknown participants from empty []", () => {
  const teams: NovaTeamSnapshot[] = [
    {
      teamId: "A",
      observationStatus: "CORRECT",
      interferenceCleared: true,
      finalPuzzleUnlocked: true,
      coordinatesRevealed: true,
      ready: true,
    },
  ];

  // The team list also contains nonparticipants, so it cannot establish participation.
  const legacyFallback = resolveNovaTeamAchievements({
    snapshot: createMockSnapshot({ sessionId: "session-1", participatingTeamIds: null, teams }),
    sessionId: "session-1",
  });
  assert.equal(legacyFallback.status, "UNAVAILABLE");
  assert.equal(legacyFallback.teams.length, 0);

  // empty []: explicitly no teams joined (do not synthesize false achievements or false 0 score)
  const emptyJoined = resolveNovaTeamAchievements({
    snapshot: createMockSnapshot({ sessionId: "session-1", participatingTeamIds: [], teams }),
    sessionId: "session-1",
  });
  assert.equal(emptyJoined.status, "EMPTY");
  assert.equal(emptyJoined.teams.length, 0);
});

test("resolveNovaTeamAchievements deduplicates IDs and safely formats 1-4 teams in stable order", () => {
  const teamSnaps: NovaTeamSnapshot[] = [
    {
      teamId: "D",
      achievementFlagsKnown: true,
      observationStatus: "UNSUBMITTED",
      interferenceCleared: false,
      finalPuzzleUnlocked: false,
      coordinatesRevealed: false,
      ready: false,
    },
    {
      teamId: "B",
      achievementFlagsKnown: true,
      observationStatus: "INCORRECT",
      interferenceCleared: true,
      finalPuzzleUnlocked: true,
      coordinatesRevealed: false,
      ready: true,
    },
    {
      teamId: "A",
      achievementFlagsKnown: true,
      observationStatus: "CORRECT",
      interferenceCleared: true,
      finalPuzzleUnlocked: true,
      coordinatesRevealed: true,
      ready: true,
    },
    {
      teamId: "C",
      achievementFlagsKnown: true,
      observationStatus: "UNKNOWN",
      interferenceCleared: true,
      finalPuzzleUnlocked: false,
      coordinatesRevealed: false,
      ready: false,
    },
  ];

  // duplicate IDs: "B", "A", "B", "D", "C", "A"
  const resolved = resolveNovaTeamAchievements({
    snapshot: createMockSnapshot({
      sessionId: "session-1",
      participatingTeamIds: ["B", "A", "B", "D", "C", "A"],
      teams: teamSnaps,
    }),
    sessionId: "session-1",
  });

  assert.equal(resolved.status, "READY");
  assert.equal(resolved.teams.length, 4);

  // Verify stable sorted order A -> B -> C -> D
  assert.deepEqual(
    resolved.teams.map((t) => t.teamId),
    ["A", "B", "C", "D"]
  );

  // Verify Team A achievements
  const teamA = resolved.teams[0]!;
  assert.equal(teamA.teamName, "チームA");
  assert.equal(teamA.observation.state, "COMPLETED");
  assert.equal(teamA.observation.label, "入力完了");
  assert.equal(teamA.interferenceRemoval.state, "COMPLETED");
  assert.equal(teamA.interferenceRemoval.label, "完了");
  assert.equal(teamA.reverseTracing.state, "COMPLETED");
  assert.equal(teamA.reverseTracing.label, "完了");

  // Verify Team B achievements (INCORRECT observation still maps to 入力完了)
  const teamB = resolved.teams[1]!;
  assert.equal(teamB.observation.state, "COMPLETED");
  assert.equal(teamB.observation.label, "入力完了");
  assert.equal(teamB.interferenceRemoval.state, "COMPLETED");
  assert.equal(teamB.reverseTracing.state, "UNCOMPLETED");
  assert.equal(teamB.reverseTracing.label, "未完了");

  // Verify Team D achievements
  const teamD = resolved.teams[3]!;
  assert.equal(teamD.observation.state, "UNCOMPLETED");
  assert.equal(teamD.observation.label, "未入力");
  assert.equal(teamD.interferenceRemoval.state, "UNCOMPLETED");
  assert.equal(teamD.reverseTracing.state, "UNCOMPLETED");

  // Ensure no false score or numeric 0 exists on team output
  for (const team of resolved.teams) {
    assert.equal("score" in team, false);
    assert.equal("points" in team, false);
  }
});

test("resolveNovaTeamAchievements handles missing teams gracefully as UNKNOWN without crashing", () => {
  // participatingTeamIds lists "A" and "B", but snapshot.teams only has "A"
  const teamSnaps: NovaTeamSnapshot[] = [
    {
      teamId: "A",
      observationStatus: "CORRECT",
      interferenceCleared: true,
      finalPuzzleUnlocked: true,
      coordinatesRevealed: true,
      ready: true,
    },
  ];

  const resolved = resolveNovaTeamAchievements({
    snapshot: createMockSnapshot({
      sessionId: "session-1",
      participatingTeamIds: ["A", "B"],
      teams: teamSnaps,
    }),
    sessionId: "session-1",
  });

  assert.equal(resolved.status, "READY");
  assert.equal(resolved.teams.length, 2);

  const teamB = resolved.teams.find((t) => t.teamId === "B")!;
  assert.ok(teamB);
  assert.equal(teamB.teamName, "チームB");
  assert.equal(teamB.observation.state, "UNKNOWN");
  assert.equal(teamB.observation.label, "不明");
  assert.equal(teamB.interferenceRemoval.state, "UNKNOWN");
  assert.equal(teamB.interferenceRemoval.label, "不明");
  assert.equal(teamB.reverseTracing.state, "UNKNOWN");
  assert.equal(teamB.reverseTracing.label, "不明");
});
