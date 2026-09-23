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
  Observation,
  FLOOR_HOLE_IDS,
} from "./types";

/** Analysis を実行してよいか（全8地点の観測が揃い、未実行で、探索フェーズ中） */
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

/** 観測孔IDからチームIDを取り出す（命名規則 "A-1" に依存） */
export function teamOfHole(holeId: FloorHoleId): TeamId {
  return holeId.slice(0, 1) as TeamId;
}

/** 8地点それぞれの登録状況。未登録は null */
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
