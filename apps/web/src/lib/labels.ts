import { TeamStage, GlobalPhase, ClientType, ObservationAngle } from "@machikane/core";

export const STAGE_LABEL: Record<TeamStage, string> = {
  waiting: "参加前",
  observing: "観測中",
  analysis_revealed: "解析結果表示",
  recovering: "復旧作業中",
  star_pattern_observed: "中謎クリア",
  signal_trace: "逆探知中",
  coordinates_revealed: "座標入力待ち",
  ready: "READY",
  cleared: "クリア",
};

export const STAGE_TONE: Record<TeamStage, "dim" | "cyan" | "amber" | "red" | "green"> = {
  waiting: "dim",
  observing: "cyan",
  analysis_revealed: "cyan",
  recovering: "amber",
  star_pattern_observed: "cyan",
  signal_trace: "cyan",
  coordinates_revealed: "cyan",
  ready: "green",
  cleared: "green",
};

/**
 * 接続中のクライアントの表示名。
 *
 * 型の側は protocol で決まった識別子をそのまま使う。画面に出す名前だけを
 * ここで与える。dummy-site は参加者が QR から開く Web のこと。
 */
export const CLIENT_LABEL: Record<ClientType, string> = {
  "dummy-site": "参加者端末",
  ar: "AR端末",
  esp32: "ESP32(LED)",
  "windows-pc": "Windows PC(Speaker)",
  staff: "スタッフ管理サイト",
};

/** 小謎で観測する角度の表示名 */
export const ANGLE_LABEL: Record<ObservationAngle, string> = {
  SHALLOW: "浅い角度",
  DIAGONAL: "斜め",
  OVERHEAD: "真上",
};

export const ANGLE_OPTIONS: ObservationAngle[] = ["SHALLOW", "DIAGONAL", "OVERHEAD"];

export const PHASE_LABEL: Record<GlobalPhase, string> = {
  exploring: "探索",
  rampage: "暴走",
  final_transmission: "停止波ボタン表示中",
  stopped: "停止",
};

export const PHASE_TONE: Record<GlobalPhase, "dim" | "cyan" | "amber" | "red" | "green"> = {
  exploring: "cyan",
  rampage: "red",
  final_transmission: "amber",
  stopped: "green",
};

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
