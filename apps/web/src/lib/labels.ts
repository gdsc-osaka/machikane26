import { TeamStage, GlobalPhase, EventType } from "@machikane/core";

export const STAGE_LABEL: Record<TeamStage, string> = {
  waiting: "参加前",
  observing: "観測中",
  analysis_revealed: "解析結果表示",
  recovering: "復旧作業中",
  star_pattern_observed: "中謎クリア",
  panel_analysis: "パネル解析中",
  ready: "READY",
  cleared: "クリア",
};

export const STAGE_TONE: Record<TeamStage, "dim" | "cyan" | "amber" | "red" | "green"> = {
  waiting: "dim",
  observing: "cyan",
  analysis_revealed: "cyan",
  recovering: "amber",
  star_pattern_observed: "cyan",
  panel_analysis: "cyan",
  ready: "green",
  cleared: "green",
};

export const PHASE_LABEL: Record<GlobalPhase, string> = {
  exploring: "探索",
  rampage: "暴走",
  stopped: "停止",
};

export const PHASE_TONE: Record<GlobalPhase, "dim" | "cyan" | "amber" | "red" | "green"> = {
  exploring: "cyan",
  rampage: "red",
  stopped: "green",
};

export const EVENT_TONE: Record<EventType, "dim" | "cyan" | "amber" | "red" | "green"> = {
  TEAM_JOINED: "cyan",
  READY: "dim",
  FILTER_CHANGED: "cyan",
  ANALYSIS_STARTED: "cyan",
  UNKNOWN_SIGNAL_RECEIVED: "red",
  STAR_PATTERN_OBSERVED: "cyan",
  FINAL_SIGNAL_DECODED: "green",
  STOP_SIGNAL_RECEIVED: "green",
  SESSION_RESET: "amber",
  OBSERVATION_SUBMITTED: "cyan",
  OBSERVATION_CLEARED: "amber",
  STAGE_FORCED: "amber",
  TEAM_RESET: "amber",
  SETTINGS_OVERRIDDEN: "amber",
};

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
