import type { TeamId } from "@machikane26/ts-contracts";
import type { NovaCueId, NovaObservationStatus, NovaSnapshot } from "./model.ts";

/**
 * Q06_ending の chunk 3（研究記録への登録報告・発話セグメント）の時間範囲（秒）。
 * public/nova/scenes_manifest.json の Q06_ending 定義に準拠:
 * - chunk 3 start: 16.684
 * - chunk 3 speech_onset: 16.739
 * - chunk 3 speech_end: 25.055
 * - chunk 3 end: 25.505
 */
export const NOVA_Q06_ACHIEVEMENT_START_SEC = 16.684;
export const NOVA_Q06_ACHIEVEMENT_END_SEC = 25.505;

/**
 * 実績オーバーレイの表示判定。
 * Q06_ENDING 再生中の実際の発話セグメント時間（16.684秒〜25.505秒）のみ表示する。
 */
export function isNovaEndingAchievementVisible(params: {
  cueId: NovaCueId | null;
  playbackTimeSec: number;
}): boolean {
  if (params.cueId !== "Q06_ENDING") return false;
  const t = params.playbackTimeSec;
  return t >= NOVA_Q06_ACHIEVEMENT_START_SEC && t < NOVA_Q06_ACHIEVEMENT_END_SEC;
}

export type AchievementState = "COMPLETED" | "UNCOMPLETED" | "UNKNOWN";

export type ObservationAchievement = {
  state: AchievementState;
  label: "入力完了" | "未入力" | "不明";
};

export type StandardAchievement = {
  state: AchievementState;
  label: "完了" | "未完了" | "不明";
};

export type TeamAchievement = {
  teamId: string;
  teamName: string;
  observation: ObservationAchievement;
  interferenceRemoval: StandardAchievement;
  reverseTracing: StandardAchievement;
  clearTime: string | null;
};

export type AchievementResolution = {
  status: "READY" | "EMPTY" | "UNAVAILABLE";
  reason?: string;
  teams: TeamAchievement[];
};

/** A clock-only republication is not a fresh game state after a disconnect. */
export function isFreshAchievementSnapshot(
  previous: Pick<NovaSnapshot, "sessionId" | "connectionEpoch" | "receivedSeq"> | null,
  incoming: Pick<NovaSnapshot, "sessionId" | "connectionEpoch" | "receivedSeq">,
): boolean {
  return !previous || previous.sessionId !== incoming.sessionId ||
    previous.connectionEpoch !== incoming.connectionEpoch || incoming.receivedSeq > previous.receivedSeq;
}

/**
 * 観測角度の入力状態マッピング。
 * - CORRECT または INCORRECT: 入力された（正解・不正解や角度そのものは開示しない） -> "入力完了"
 * - UNSUBMITTED: 未入力 -> "未入力"
 * - UNKNOWN: 不明 -> "不明"
 */
export function mapObservationStatus(status: NovaObservationStatus | undefined | null): ObservationAchievement {
  if (status === "CORRECT" || status === "INCORRECT") {
    return { state: "COMPLETED", label: "入力完了" };
  }
  if (status === "UNSUBMITTED") {
    return { state: "UNCOMPLETED", label: "未入力" };
  }
  return { state: "UNKNOWN", label: "不明" };
}

/**
 * 標準的な完了フラグのマッピング（干渉解除完了・逆探知完了）。
 * - true -> "完了"
 * - false -> "未完了"
 * - undefined / null -> "不明"
 */
export function mapBooleanAchievement(value: boolean | undefined | null): StandardAchievement {
  if (value === true) {
    return { state: "COMPLETED", label: "完了" };
  }
  if (value === false) {
    return { state: "UNCOMPLETED", label: "未完了" };
  }
  return { state: "UNKNOWN", label: "不明" };
}

/** Whole elapsed seconds; null means no verified record, including legacy sessions. */
export function formatReverseTraceTime(milliseconds: number | null | undefined): string | null {
  if (typeof milliseconds !== "number" || !Number.isSafeInteger(milliseconds) || milliseconds < 0) return null;
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const PREFERRED_TEAM_ORDER: TeamId[] = ["A", "B", "C", "D"];

/**
 * サーバーのスナップショットから、参加チームごとの実績サマリーを安全に解決する。
 *
 * 安全性の保証:
 * 1. スナップショット未受信またはセッション不一致（切り替え中・切断含む）は UNAVAILABLE として誤データを防ぐ。
 * 2. 参加チームIDが null の場合は不明。明示的空配列 [] の場合は EMPTY。
 * 3. 重複したチームIDは安全に排除。
 * 4. チームスナップショットが見つからない（missing teams）場合も UNKNOWN として扱い、false 0 や false achievement を防ぐ。
 * 5. 点数（スコア）や偽の0点は算出・表示しない。
 * 6. 角度や正解値は一切開示しない。
 */
export function resolveNovaTeamAchievements(params: {
  snapshot: NovaSnapshot | null | undefined;
  sessionId: string | null | undefined;
}): AchievementResolution {
  const { snapshot, sessionId } = params;

  if (!sessionId || !snapshot || snapshot.sessionId !== sessionId) {
    return {
      status: "UNAVAILABLE",
      reason: "セッションが未選択またはスナップショットが利用できません",
      teams: [],
    };
  }

  let rawTeamIds: string[];
  if (!Array.isArray(snapshot.participatingTeamIds)) {
    return {
      status: "UNAVAILABLE",
      reason: "参加チームを確認できません",
      teams: [],
    };
  } else if (snapshot.participatingTeamIds.length === 0) {
    // 参加チームが0（明示的な空配列）
    return {
      status: "EMPTY",
      reason: "参加登録されたチームがありません",
      teams: [],
    };
  } else {
    rawTeamIds = snapshot.participatingTeamIds;
  }

  // 重複排除
  const uniqueIds = Array.from(new Set(rawTeamIds));

  // A, B, C, D 優先で整列
  uniqueIds.sort((a, b) => {
    const idxA = PREFERRED_TEAM_ORDER.indexOf(a as TeamId);
    const idxB = PREFERRED_TEAM_ORDER.indexOf(b as TeamId);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });

  const teamSnapMap = new Map((snapshot.teams ?? []).map((t) => [t.teamId, t]));

  const teams: TeamAchievement[] = uniqueIds.map((teamId) => {
    const snap = teamSnapMap.get(teamId as TeamId);
    return {
      teamId,
      teamName: `チーム${teamId}`,
      observation: mapObservationStatus(snap?.observationStatus),
      interferenceRemoval: mapBooleanAchievement(snap?.achievementFlagsKnown === true ? snap.finalPuzzleUnlocked : undefined),
      reverseTracing: mapBooleanAchievement(snap?.achievementFlagsKnown === true ? snap.coordinatesRevealed : undefined),
      clearTime: snap?.achievementFlagsKnown === true && snap.coordinatesRevealed
        ? formatReverseTraceTime(snap.reverseTraceElapsedMs) : null,
    };
  });

  return {
    status: "READY",
    teams,
  };
}
