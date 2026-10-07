// ============================================================
// ゲームのルール判定
//
// このファイルは外部に一切依存しない。React も fetch も WebSocket も
// 知らないので、サーバーとフロントの双方から import できる。
//
// フロントは「ボタンを有効にすべきか」、サーバーは「コマンドを受理
// すべきか」の判定に同じ関数を使う。これにより「ボタンは押せたのに
// サーバーに弾かれた」「押せないはずなのに通った」が起きなくなる。
// （アーキテクチャ設計 03）
// ============================================================

import {
  GameSession,
  TeamId,
  FloorHoleId,
  Team,
  Observation,
  ObservationPointConfig,
  TeamPuzzleConfig,
  FLOOR_HOLE_IDS,
} from "./types";

/** Analysis を実行してよいか（全4地点の観測が揃い、未実行で、探索フェーズ中） */
export function canStartAnalysis(s: GameSession): boolean {
  return (
    s.global.sharedObservations.length >= FLOOR_HOLE_IDS.length &&
    !s.global.analysisStarted &&
    s.global.phase === "exploring"
  );
}

/** 暴走を手動発火してよいか */
export function canTriggerRampage(s: GameSession): boolean {
  return s.global.phase === "exploring";
}

/** READY に達しているチーム */
export function readyTeamIds(s: GameSession): TeamId[] {
  return s.teams.filter((t) => t.stage === "ready").map((t) => t.teamId);
}

/** 停止信号を送ってよいか（READYが1チーム以上、かつ未送信） */
export function canTransmitStopSignal(s: GameSession): boolean {
  return readyTeamIds(s).length > 0 && s.global.phase !== "stopped";
}

/** 観測データの登録状況 */
export function observationProgress(s: GameSession): { done: number; total: number } {
  return { done: s.global.sharedObservations.length, total: FLOOR_HOLE_IDS.length };
}

/**
 * 観測孔IDからチームIDを取り出す。
 *
 * 1チーム1孔になったので今は同じ値だが、孔に別のラベルが付く可能性が残るため
 * 関数のまま置いている。呼び出し側はこの対応付けを自前で書かない。
 */
export function teamOfHole(holeId: FloorHoleId): TeamId {
  return holeId;
}

/** 4地点それぞれの登録状況。未登録は null */
export function observationByHole(
  s: GameSession
): Array<{ holeId: FloorHoleId; observation: Observation | null }> {
  return FLOOR_HOLE_IDS.map((holeId) => ({
    holeId,
    observation: s.global.sharedObservations.find((o) => o.holeId === holeId) ?? null,
  }));
}

/** チームごとの登録進捗（1チーム2地点） */
export function teamObservationProgress(
  s: GameSession,
  teamId: TeamId
): { done: number; total: number } {
  const holes = FLOOR_HOLE_IDS.filter((h) => teamOfHole(h) === teamId);
  const done = holes.filter((h) =>
    s.global.sharedObservations.some((o) => o.holeId === h)
  ).length;
  return { done, total: holes.length };
}

// ---------- 正解データの参照 ----------

/** 観測孔の正解（小謎）。1チームにつき1孔ぶん存在する */
export function pointConfig(
  s: GameSession,
  holeId: FloorHoleId
): ObservationPointConfig | null {
  return s.puzzle.points.find((p) => p.holeId === holeId) ?? null;
}

/** チームが担当する孔の正解 */
export function teamPointConfigs(s: GameSession, teamId: TeamId): ObservationPointConfig[] {
  return s.puzzle.points.filter((p) => teamOfHole(p.holeId) === teamId);
}

/** チームの謎設定（中謎の正解・大謎の正解） */
export function teamPuzzle(s: GameSession, teamId: TeamId): TeamPuzzleConfig | null {
  return s.puzzle.teams.find((t) => t.teamId === teamId) ?? null;
}

/**
 * 登録済みの観測が正解と一致しているか。
 *
 * スタッフが代理入力するとき、打ち間違いにその場で気づけるようにする。
 * 正解が未設定の孔は判定不能として null を返す。
 */
export function observationMatchesAnswer(
  s: GameSession,
  observation: Observation
): boolean | null {
  const config = pointConfig(s, observation.holeId);
  if (!config) return null;
  return observation.filter === config.correctFilter && observation.angle === config.correctAngle;
}

/**
 * 大謎で求められる正解の組数。
 * 難易度によって2組になることがあるので、画面側は固定1組を前提にしない。
 */
export function finalAnswerCount(s: GameSession, teamId: TeamId): number {
  return teamPuzzle(s, teamId)?.finalAnswers.length ?? 0;
}

// ---------- ゲーム終了後の扱い ----------

/**
 * 終了時、未クリアのチームをどう見せるか。
 *
 * 終了演出は全チーム共通で、全体フェーズ stopped によって駆動される
 * （2026-09-27 決定）。そのためチームごとに終了用の stage は持たせず、
 * 全体フェーズから導出する。stage はどこまで進んだかの記録として残す。
 */
export type TeamOutcome = "playing" | "cleared" | "unfinished";

export function teamOutcome(s: GameSession, team: Team): TeamOutcome {
  if (team.stage === "cleared") return "cleared";
  if (s.global.phase === "stopped") return "unfinished";
  return "playing";
}
