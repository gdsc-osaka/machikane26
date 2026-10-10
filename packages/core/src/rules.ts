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

/**
 * 参加者の画面を停止波ボタンへ切り替えてよいか。
 *
 * READYのチーム数は条件にしない。全チームの完了を待つと、1チームが詰まった
 * だけで先へ進めなくなるため。解いている途中のチームも画面が切り替わる。
 */
export function canRequestFinalTransmission(s: GameSession): boolean {
  return s.global.phase === "rampage";
}

/**
 * 停止波の全体演出を始めてよいか。
 *
 * 参加者がボタンを押したかどうかは条件にしない。押下はサーバーへ届かず、
 * 参加者の画面の中だけの演出だから。スタッフが場を見て判断する。
 */
export function canStartStopWaveEffect(s: GameSession): boolean {
  return s.global.phase === "final_transmission";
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
 * そのチームのAR端末が接続中か。
 *
 * 大謎のStep指定だけは、サーバーの状態ではなく接続中のARへ送る一度限りの
 * 指示で、届かなくても再接続時に自動で適用されない。だから送る前にここで
 * 確かめる。他の復旧操作はサーバーの状態を書くので、ARが落ちていても
 * STATE_SYNC で後から届く。むしろARが死んだチームを先へ進めるための操作
 * なので、接続を条件にしてはいけない。
 */
export function isArConnected(s: GameSession, teamId: TeamId): boolean {
  return s.connections.some(
    (c) => c.clientType === "ar" && c.teamId === teamId && c.connected
  );
}
