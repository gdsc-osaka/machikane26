import type { StaffStateSyncPayload, StaffTeamState } from "@machikane26/ts-contracts";
import type { NovaSnapshot } from "./model.ts";
import {
  toNovaSnapshot,
  type StaffTeamStateWithOptionalObservation,
} from "./server-adapter.ts";

export type NovaFixturePresetId =
  | "OBSERVATION_INITIAL"
  | "OBSERVATION_UNKNOWN_MAIN"
  | "OBSERVATION_PARTIAL_2_OF_4"
  | "OBSERVATION_ALL_4_CORRECT"
  | "INTERFERENCE_STARTED"
  | "INTERFERENCE_Q04_1_TEAM_UNLOCKED"
  | "INTERFERENCE_Q05_ALL_4_REVEALED"
  | "FINAL_TRANSMISSION_READY"
  | "STOP_WAVE_ACTIVE_NOW"
  | "GAME_CLEARED_FINISHED";

export const NOVA_FIXTURE_PRESETS: Array<{
  id: NovaFixturePresetId;
  label: string;
  description: string;
}> = [
  {
    id: "OBSERVATION_INITIAL",
    label: "1. 初期状態 (OBSERVATION / 未入力 0/4)",
    description: "PR #61 形式の observation: null (未入力4チーム)",
  },
  {
    id: "OBSERVATION_UNKNOWN_MAIN",
    label: "2. 現行main互換 (observation未対応 -> UNKNOWN)",
    description: "StaffTeamState に observation プロパティが無い状態（0件と断定せずUNKNOWN）",
  },
  {
    id: "OBSERVATION_PARTIAL_2_OF_4",
    label: "3. 小謎 2/4 正解・1不正解・1未入力",
    description: "A,B正解 / C不正解 / D未入力（Q02不成立）",
  },
  {
    id: "OBSERVATION_ALL_4_CORRECT",
    label: "4. 小謎 4/4 全チーム正解 (Q02成立)",
    description: "A〜D全チームの最新 observation.correct = true",
  },
  {
    id: "INTERFERENCE_STARTED",
    label: "5. 未知信号発生 (phase=INTERFERENCE / Q03待ち)",
    description: "制限時間18分カウント開始・AR/Web/Hardware警告確認ゲート待ち",
  },
  {
    id: "INTERFERENCE_Q04_1_TEAM_UNLOCKED",
    label: "6. Prizm復旧 1チーム完了 (finalPuzzleUnlocked / Q04成立)",
    description: "Team A の finalPuzzleUnlocked = true（Q04_TRACE成立）",
  },
  {
    id: "INTERFERENCE_Q05_ALL_4_REVEALED",
    label: "7. 大謎 全4チーム完了 (coordinatesRevealed=4 / Q05_SOURCE成立)",
    description: "全4チームの coordinatesRevealed = true（READYは2/4でも区別して成立）",
  },
  {
    id: "FINAL_TRANSMISSION_READY",
    label: "8. 停止波ボタン表示 (FINAL_TRANSMISSION / Q05_SEND_GUIDE)",
    description: "phase=FINAL_TRANSMISSION・全チームREADY",
  },
  {
    id: "STOP_WAVE_ACTIVE_NOW",
    label: "9. 停止波演出進行中 (startedAt〜endsAt 15秒共通時刻)",
    description: "現在時刻の2秒前〜13秒後まで STOP_WAVE_EFFECT_STARTED が有効",
  },
  {
    id: "GAME_CLEARED_FINISHED",
    label: "10. クリア確定 (gameClearedAt設定 / Q05_SUCCESS)",
    description: "phase=FINISHED, gameClearedAt が確定済み",
  },
];

export function buildFixtureSnapshot(params: {
  presetId: NovaFixturePresetId;
  sessionId: string;
  connectionEpoch: string;
  receivedSeq: number;
  stateVersion: number;
  nowMs?: number;
}): NovaSnapshot {
  const nowMs = params.nowMs ?? Date.now();
  const baseTeamsPr61: StaffTeamStateWithOptionalObservation[] = [
    {
      teamId: "A",
      wavelength: null,
      sensitivity: null,
      interferenceCleared: false,
      finalPuzzleUnlocked: false,
      coordinatesRevealed: false,
      ready: false,
      result: null,
      observation: null,
    },
    {
      teamId: "B",
      wavelength: null,
      sensitivity: null,
      interferenceCleared: false,
      finalPuzzleUnlocked: false,
      coordinatesRevealed: false,
      ready: false,
      result: null,
      observation: null,
    },
    {
      teamId: "C",
      wavelength: null,
      sensitivity: null,
      interferenceCleared: false,
      finalPuzzleUnlocked: false,
      coordinatesRevealed: false,
      ready: false,
      result: null,
      observation: null,
    },
    {
      teamId: "D",
      wavelength: null,
      sensitivity: null,
      interferenceCleared: false,
      finalPuzzleUnlocked: false,
      coordinatesRevealed: false,
      ready: false,
      result: null,
      observation: null,
    },
  ];

  let teams: StaffTeamStateWithOptionalObservation[] = baseTeamsPr61;
  let sessionStatus: StaffStateSyncPayload["sessionStatus"] = "ACTIVE";
  let phase: StaffStateSyncPayload["phase"] = "OBSERVATION";
  let stopWaveEffectStarted = false;
  let stopWaveEffectStartedAt: string | null = null;
  let stopWaveEffectEndsAt: string | null = null;
  let gameClearedAt: string | null = null;

  switch (params.presetId) {
    case "OBSERVATION_INITIAL":
      break;

    case "OBSERVATION_UNKNOWN_MAIN": {
      // Strip `observation` key so `"observation" in team` is false (simulating current main)
      teams = baseTeamsPr61.map((t) => ({
        teamId: t.teamId,
        wavelength: t.wavelength,
        sensitivity: t.sensitivity,
        interferenceCleared: t.interferenceCleared,
        finalPuzzleUnlocked: t.finalPuzzleUnlocked,
        coordinatesRevealed: t.coordinatesRevealed,
        ready: t.ready,
        result: t.result,
      }));
      break;
    }

    case "OBSERVATION_PARTIAL_2_OF_4": {
      teams = [
        { ...baseTeamsPr61[0], observation: { yaw: 120, correct: true } },
        { ...baseTeamsPr61[1], observation: { yaw: 240, correct: true } },
        { ...baseTeamsPr61[2], observation: { yaw: 45, correct: false } },
        { ...baseTeamsPr61[3], observation: null },
      ];
      break;
    }

    case "OBSERVATION_ALL_4_CORRECT": {
      teams = baseTeamsPr61.map((t, idx) => ({
        ...t,
        observation: { yaw: 90 * (idx + 1), correct: true },
      }));
      break;
    }

    case "INTERFERENCE_STARTED": {
      phase = "INTERFERENCE";
      teams = baseTeamsPr61.map((t) => ({
        ...t,
        observation: { yaw: 180, correct: true },
      }));
      break;
    }

    case "INTERFERENCE_Q04_1_TEAM_UNLOCKED": {
      phase = "INTERFERENCE";
      teams = baseTeamsPr61.map((t, idx) => ({
        ...t,
        observation: { yaw: 180, correct: true },
        interferenceCleared: idx === 0,
        finalPuzzleUnlocked: idx === 0,
      }));
      break;
    }

    case "INTERFERENCE_Q05_ALL_4_REVEALED": {
      phase = "INTERFERENCE";
      teams = baseTeamsPr61.map((t, idx) => ({
        ...t,
        observation: { yaw: 180, correct: true },
        interferenceCleared: true,
        finalPuzzleUnlocked: true,
        coordinatesRevealed: true,
        ready: idx < 2,
      }));
      break;
    }

    case "FINAL_TRANSMISSION_READY": {
      phase = "FINAL_TRANSMISSION";
      teams = baseTeamsPr61.map((t) => ({
        ...t,
        observation: { yaw: 180, correct: true },
        interferenceCleared: true,
        finalPuzzleUnlocked: true,
        coordinatesRevealed: true,
        ready: true,
      }));
      break;
    }

    case "STOP_WAVE_ACTIVE_NOW": {
      const startedIso = new Date(nowMs - 2000).toISOString();
      const endsIso = new Date(nowMs + 13000).toISOString();
      phase = "FINAL_TRANSMISSION";
      teams = baseTeamsPr61.map((t) => ({
        ...t,
        observation: { yaw: 180, correct: true },
        interferenceCleared: true,
        finalPuzzleUnlocked: true,
        coordinatesRevealed: true,
        ready: true,
      }));
      stopWaveEffectStarted = true;
      stopWaveEffectStartedAt = startedIso;
      stopWaveEffectEndsAt = endsIso;
      break;
    }

    case "GAME_CLEARED_FINISHED": {
      const startedIso = new Date(nowMs - 20000).toISOString();
      const endsIso = new Date(nowMs - 5000).toISOString();
      const clearedIso = new Date(nowMs - 4500).toISOString();
      sessionStatus = "FINISHED";
      phase = "FINISHED";
      teams = baseTeamsPr61.map((t) => ({
        ...t,
        observation: { yaw: 180, correct: true },
        interferenceCleared: true,
        finalPuzzleUnlocked: true,
        coordinatesRevealed: true,
        ready: true,
        result: "CLEARED",
      }));
      stopWaveEffectStarted = true;
      stopWaveEffectStartedAt = startedIso;
      stopWaveEffectEndsAt = endsIso;
      gameClearedAt = clearedIso;
      break;
    }
  }

  const payload: StaffStateSyncPayload = {
    role: "STAFF_WEB",
    sessionStatus,
    phase,
    teams: teams as StaffTeamState[],
    // モックは4チーム前提の通し確認に使うので、全チームが参加している扱いにする
    participatingTeamIds: ["A", "B", "C", "D"],
    stopWaveEffectStarted,
    stopWaveEffectStartedAt,
    stopWaveEffectEndsAt,
    gameClearedAt,
  };

  return toNovaSnapshot({
    payload,
    sessionId: params.sessionId,
    connectionEpoch: params.connectionEpoch,
    receivedSeq: params.receivedSeq,
    stateVersion: params.stateVersion,
    receivedAt: nowMs,
  });
}
