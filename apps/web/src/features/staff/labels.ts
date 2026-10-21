import {
  TeamProgress,
  GlobalPhase,
  ClientType,
  ObservationAngle,
  FilterColor,
  Sensitivity,
} from "@machikane/core";

/**
 * 接続中のクライアントの表示名。
 *
 * 識別子は protocol の clientRole（PARTICIPANT_WEB など）と同じ値を使う。画面に出す名前だけを
 * ここで与える。
 */
export const CLIENT_LABEL: Record<ClientType, string> = {
  PARTICIPANT_WEB: "参加者端末",
  STAFF_WEB: "スタッフ画面",
  AR: "AR端末",
  HARDWARE: "ハードウェア（音・LED）",
};

/** フィルターの表示名。紫は赤と青を重ねて作る */
export const FILTER_LABEL: Record<Exclude<FilterColor, null>, string> = {
  BLUE: "青",
  RED: "赤",
  GREEN: "緑",
  YELLOW: "黄",
  PURPLE: "紫",
};

/** チームの進み具合の表示名 */
export const PROGRESS_LABEL: Record<TeamProgress, string> = {
  observing: "小謎を観測中",
  observation_done: "小謎の入力済み",
  interference: "中謎を解いている",
  interference_cleared: "中謎クリア",
  signal_trace: "逆探知中",
  coordinates_revealed: "座標入力待ち",
  ready: "READY",
  cleared: "クリア",
};

export const PROGRESS_TONE: Record<TeamProgress, "dim" | "cyan" | "amber" | "red" | "green"> = {
  observing: "amber",
  observation_done: "cyan",
  interference: "cyan",
  interference_cleared: "cyan",
  signal_trace: "cyan",
  coordinates_revealed: "cyan",
  ready: "green",
  cleared: "green",
};

/** STAFF_WEB のときだけ付く、どちらの画面かの表示名 */
export const STAFF_SCREEN_LABEL: Record<"progress" | "recovery", string> = {
  progress: "進行",
  recovery: "バグ対応",
};

export const ANGLE_LABEL: Record<ObservationAngle, string> = {
  SHALLOW: "浅い角度",
  DIAGONAL: "斜め",
  OVERHEAD: "真上",
};

/** 中謎で選ぶ感度の表示名 */
export const SENSITIVITY_LABEL: Record<Sensitivity, string> = {
  LOW: "Low",
  MID: "Mid",
  HIGH: "High",
  MAX: "Max",
};

export const ANGLE_OPTIONS: ObservationAngle[] = ["SHALLOW", "DIAGONAL", "OVERHEAD"];

export const PHASE_LABEL: Record<GlobalPhase, string> = {
  OBSERVATION: "観測",
  ANALYSIS: "解析結果表示",
  INTERFERENCE: "未知信号",
  FINAL_TRANSMISSION: "停止波ボタン表示中",
  FINISHED: "終了",
};

export const PHASE_TONE: Record<GlobalPhase, "dim" | "cyan" | "amber" | "red" | "green"> = {
  OBSERVATION: "cyan",
  ANALYSIS: "cyan",
  INTERFERENCE: "red",
  FINAL_TRANSMISSION: "amber",
  FINISHED: "green",
};

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
