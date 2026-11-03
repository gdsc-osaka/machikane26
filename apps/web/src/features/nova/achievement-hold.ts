import type { NovaCueId } from "./model.ts";
import type { StorageLike } from "./run-storage.ts";
import {
  NOVA_Q06_ACHIEVEMENT_START_SEC,
  type AchievementResolution,
  type AchievementState,
  type TeamAchievement,
} from "./achievement-results.ts";

// One active record: switching sessions invalidates the old one rather than reviving it later.
export const NOVA_ACHIEVEMENT_LATCH_STORAGE_PREFIX = "machikane26:nova:achievement-latch:v1";

export type SanitizedObservationAchievement = {
  state: AchievementState;
  label: "入力完了" | "未入力" | "不明";
};

export type SanitizedStandardAchievement = {
  state: AchievementState;
  label: "完了" | "未完了" | "不明";
};

export type SanitizedTeamAchievement = {
  teamId: string;
  teamName: string;
  observation: SanitizedObservationAchievement;
  interferenceRemoval: SanitizedStandardAchievement;
  reverseTracing: SanitizedStandardAchievement;
  clearTime: string | null;
};

export type SanitizedAchievementPresentation = {
  status: "READY" | "EMPTY" | "UNAVAILABLE";
  reason?: string;
  teams: SanitizedTeamAchievement[];
};

export type AchievementLatchStorageData = {
  formatVersion: 1;
  sessionId: string;
  latched: boolean;
  latchedAt: number;
  presentation: SanitizedAchievementPresentation;
};

/**
 * 生スナップショット、観測角、正誤判定値、トークン等の機密・内部情報を一切含めない、
 * 公開表示専用の安全なサニタイズ済みチーム実績を生成する。
 */
export function sanitizeTeamAchievement(team: TeamAchievement): SanitizedTeamAchievement {
  return {
    teamId: String(team.teamId),
    teamName: String(team.teamName),
    observation: {
      state: team.observation.state,
      label: team.observation.label,
    },
    interferenceRemoval: {
      state: team.interferenceRemoval.state,
      label: team.interferenceRemoval.label,
    },
    reverseTracing: {
      state: team.reverseTracing.state,
      label: team.reverseTracing.label,
    },
    clearTime: typeof team.clearTime === "string" ? team.clearTime : null,
  };
}

/**
 * AchievementResolution から表示用プレゼンテーションをホワイトリスト方式でサニタイズする。
 */
export function sanitizeAchievementResolution(
  resolution: AchievementResolution
): SanitizedAchievementPresentation {
  return {
    status: resolution.status,
    ...(typeof resolution.reason === "string" ? { reason: resolution.reason } : {}),
    teams: Array.isArray(resolution.teams)
      ? resolution.teams.map(sanitizeTeamAchievement)
      : [],
  };
}

const VALID_OBSERVATION_LABELS = new Set(["入力完了", "未入力", "不明"]);
const VALID_STANDARD_LABELS = new Set(["完了", "未完了", "不明"]);
const VALID_STATES = new Set(["COMPLETED", "UNCOMPLETED", "UNKNOWN"]);
const VALID_STATUSES = new Set(["READY", "EMPTY", "UNAVAILABLE"]);

/**
 * 永続化ストレージまたは外部から読み込んだプレゼンテーションを検証・サニタイズする。
 * 不正・改ざん・未許可フィールドが存在する場合は null を返す。
 */
export function validateSanitizedPresentation(
  raw: unknown
): SanitizedAchievementPresentation | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  if (typeof obj.status !== "string" || !VALID_STATUSES.has(obj.status)) return null;
  const status = obj.status as SanitizedAchievementPresentation["status"];

  let reason: string | undefined;
  if (obj.reason !== undefined) {
    if (typeof obj.reason !== "string") return null;
    reason = obj.reason;
  }

  if (!Array.isArray(obj.teams)) return null;
  if (obj.teams.length > 4 || (status === "READY" ? obj.teams.length === 0 : obj.teams.length !== 0)) return null;

  const teams: SanitizedTeamAchievement[] = [];
  for (const item of obj.teams) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const t = item as Record<string, unknown>;

    if (typeof t.teamId !== "string" || !["A", "B", "C", "D"].includes(t.teamId) || teams.some(x => x.teamId === t.teamId)) return null;
    if (t.teamName !== `チーム${t.teamId}`) return null;

    // observation
    if (!t.observation || typeof t.observation !== "object" || Array.isArray(t.observation)) return null;
    const obs = t.observation as Record<string, unknown>;
    if (typeof obs.state !== "string" || !VALID_STATES.has(obs.state)) return null;
    if (typeof obs.label !== "string" || !VALID_OBSERVATION_LABELS.has(obs.label)) return null;
    if (({ COMPLETED: "入力完了", UNCOMPLETED: "未入力", UNKNOWN: "不明" } as Record<string, string>)[obs.state] !== obs.label) return null;

    // interferenceRemoval
    if (!t.interferenceRemoval || typeof t.interferenceRemoval !== "object" || Array.isArray(t.interferenceRemoval)) return null;
    const ir = t.interferenceRemoval as Record<string, unknown>;
    if (typeof ir.state !== "string" || !VALID_STATES.has(ir.state)) return null;
    if (typeof ir.label !== "string" || !VALID_STANDARD_LABELS.has(ir.label)) return null;
    if (({ COMPLETED: "完了", UNCOMPLETED: "未完了", UNKNOWN: "不明" } as Record<string, string>)[ir.state] !== ir.label) return null;

    // reverseTracing
    if (!t.reverseTracing || typeof t.reverseTracing !== "object" || Array.isArray(t.reverseTracing)) return null;
    const rt = t.reverseTracing as Record<string, unknown>;
    if (typeof rt.state !== "string" || !VALID_STATES.has(rt.state)) return null;
    if (typeof rt.label !== "string" || !VALID_STANDARD_LABELS.has(rt.label)) return null;
    if (({ COMPLETED: "完了", UNCOMPLETED: "未完了", UNKNOWN: "不明" } as Record<string, string>)[rt.state] !== rt.label) return null;

    // clearTime
    let clearTime: string | null = null;
    if (t.clearTime !== null && t.clearTime !== undefined) {
      if (typeof t.clearTime !== "string" || !/^\d{1,13}:[0-5]\d$/.test(t.clearTime) || rt.state !== "COMPLETED") return null;
      clearTime = t.clearTime;
    }

    teams.push({
      teamId: t.teamId,
      teamName: t.teamName,
      observation: {
        state: obs.state as AchievementState,
        label: obs.label as SanitizedObservationAchievement["label"],
      },
      interferenceRemoval: {
        state: ir.state as AchievementState,
        label: ir.label as SanitizedStandardAchievement["label"],
      },
      reverseTracing: {
        state: rt.state as AchievementState,
        label: rt.label as SanitizedStandardAchievement["label"],
      },
      clearTime,
    });
  }

  return {
    status,
    ...(reason !== undefined ? { reason } : {}),
    teams,
  };
}

/**
 * 永続化されたラッチデータの全フィールドを厳格に検証し、
 * 指定されたセッションIDに厳密にスコープされているか確認する。
 */
export function validateAchievementLatchData(
  raw: unknown,
  expectedSessionId: string
): AchievementLatchStorageData | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  if (obj.formatVersion !== 1) return null;
  if (typeof obj.sessionId !== "string" || obj.sessionId !== expectedSessionId) return null;
  if (obj.latched !== true) return null;
  if (typeof obj.latchedAt !== "number" || !Number.isSafeInteger(obj.latchedAt) || obj.latchedAt <= 0) {
    return null;
  }

  const presentation = validateSanitizedPresentation(obj.presentation);
  if (!presentation) return null;

  return {
    formatVersion: 1,
    sessionId: obj.sessionId,
    latched: true,
    latchedAt: obj.latchedAt,
    presentation,
  };
}

function getBrowserStorage(customStorage?: StorageLike): StorageLike | null {
  if (customStorage) return customStorage;
  try { if (typeof window !== "undefined") return window.localStorage; } catch { return null; }
  return null;
}

/**
 * 実績表示ラッチのトリガー判定。
 * 条件:
 * - 実際の3D VRM ライブモードであること（MP4フォールバックや未対応モードは除外）
 * - 現在の cueId が Q06_ENDING であること
 * - 実際の再生時間が 16.684秒（研究記録登録の発話開始点）に達していること
 * ※手動スキップ、手動完了、古いコールバック、他キューからの呼び出しは一切トリガーしない。
 */
export function checkShouldLatchAchievement(params: {
  cueId: NovaCueId | null;
  playbackTimeSec: number;
  isLive3d: boolean;
}): boolean {
  if (!params.isLive3d) return false;
  if (params.cueId !== "Q06_ENDING") return false;
  if (typeof params.playbackTimeSec !== "number" || !Number.isFinite(params.playbackTimeSec)) return false;
  return params.playbackTimeSec >= NOVA_Q06_ACHIEVEMENT_START_SEC;
}

/**
 * サニタイズされた表示スナップショットとラッチ状態をセッションスコープで永続化する。
 * storageが利用できない場合は安全にエラーを返しクラッシュを防ぐ。
 */
export function saveAchievementLatch(
  sessionId: string,
  presentation: SanitizedAchievementPresentation,
  customStorage?: StorageLike,
  nowMs: number = Date.now()
): { ok: boolean; error?: string } {
  const storage = getBrowserStorage(customStorage);
  if (!storage) {
    return { ok: false, error: "ストレージが利用できません（インメモリ動作中）" };
  }
  try {
    const data: AchievementLatchStorageData = {
      formatVersion: 1,
      sessionId,
      latched: true,
      latchedAt: nowMs,
      presentation,
    };
    storage.setItem(
      NOVA_ACHIEVEMENT_LATCH_STORAGE_PREFIX,
      JSON.stringify(data)
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "ストレージへの保存に失敗しました",
    };
  }
}

/**
 * 指定セッションの永続化ラッチを読み込み、厳密にバリデーションする。
 * セッション不一致や破損データは null を返す。
 */
export function loadAchievementLatch(
  sessionId: string,
  customStorage?: StorageLike
): AchievementLatchStorageData | null {
  const storage = getBrowserStorage(customStorage);
  if (!storage) return null;
  try {
    const raw = storage.getItem(NOVA_ACHIEVEMENT_LATCH_STORAGE_PREFIX);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return validateAchievementLatchData(parsed, sessionId);
  } catch {
    return null;
  }
}

/**
 * セッション変更時・無効化時に、永続化されたラッチを即座に削除する。
 * これにより再切り替え時に古いデータが復活することを完全に防止する。
 */
export function clearAchievementLatch(
  sessionId: string,
  customStorage?: StorageLike
): { ok: boolean; error?: string } {
  const storage = getBrowserStorage(customStorage);
  if (!storage) return { ok: false, error: "ストレージが利用できません" };
  try {
    const raw = storage.getItem(NOVA_ACHIEVEMENT_LATCH_STORAGE_PREFIX);
    if (!raw) return { ok: true };
    const record = JSON.parse(raw) as { sessionId?: unknown };
    if (record.sessionId !== sessionId) return { ok: true };
    if (typeof storage.removeItem === "function") storage.removeItem(NOVA_ACHIEVEMENT_LATCH_STORAGE_PREFIX);
    else storage.setItem(NOVA_ACHIEVEMENT_LATCH_STORAGE_PREFIX, "");
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "ストレージからの削除に失敗しました",
    };
  }
}

/** Discard a prior session before loading results for a newly selected session. */
export function clearOtherAchievementSession(sessionId: string, customStorage?: StorageLike): { ok: boolean } {
  const storage = getBrowserStorage(customStorage);
  if (!storage) return { ok: false };
  try {
    const raw = storage.getItem(NOVA_ACHIEVEMENT_LATCH_STORAGE_PREFIX);
    if (!raw) return { ok: true };
    const value = JSON.parse(raw) as { sessionId?: unknown };
    if (value.sessionId === sessionId) return { ok: true };
    if (storage.removeItem) storage.removeItem(NOVA_ACHIEVEMENT_LATCH_STORAGE_PREFIX);
    else storage.setItem(NOVA_ACHIEVEMENT_LATCH_STORAGE_PREFIX, "");
    return { ok: true };
  } catch { return { ok: false }; }
}
