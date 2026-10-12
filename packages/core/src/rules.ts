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
  ObservationPointId,
  Team,
  TeamResult,
  Observation,
  ObservationPointConfig,
  TeamPuzzleConfig,
  OBSERVATION_POINT_IDS,
} from "./types";

/** Analysis を実行してよいか（全4地点の観測が揃い、未実行で、探索フェーズ中） */
export function canStartAnalysis(s: GameSession): boolean {
  return (
    s.global.sharedObservations.length >= OBSERVATION_POINT_IDS.length &&
    s.global.phase === "OBSERVATION"
  );
}

/** 未知信号を発生させてよいか。protocol の INTERFERENCE_START_REQUESTED にあたる */
export function canStartInterference(s: GameSession): boolean {
  return s.global.phase === "ANALYSIS";
}

/** READY に達しているチーム */
export function readyTeamIds(s: GameSession): TeamId[] {
  return s.teams.filter((t) => t.ready).map((t) => t.teamId);
}

/**
 * チームがどこまで進んだかの呼び名。
 *
 * 状態は4つのフラグで持つが、画面に出すときは1つの言葉がほしい。
 * 後ろのフラグほど先の段階なので、立っている一番先のものを名前にする。
 *
 * フラグは中謎から始まる。小謎にあたるフラグは無く、進み具合は観測データの
 * 登録で追う。だから何も立っていないときは全体フェーズを見て、小謎の最中か
 * 中謎の最中かを分ける。
 */
export type TeamProgress =
  | "observing"
  | "observation_done"
  | "interference"
  | "interference_cleared"
  | "signal_trace"
  | "coordinates_revealed"
  | "ready"
  | "cleared";

export function teamProgress(s: GameSession, team: Team): TeamProgress {
  if (team.result === "CLEARED") return "cleared";
  if (team.ready) return "ready";
  if (team.coordinatesRevealed) return "coordinates_revealed";
  if (team.finalPuzzleUnlocked) return "signal_trace";
  if (team.interferenceCleared) return "interference_cleared";

  // ここから下は中謎より前。フラグでは区別できないのでフェーズで分ける
  if (s.global.phase === "OBSERVATION" || s.global.phase === "ANALYSIS") {
    const { done, total } = teamObservationProgress(s, team.teamId);
    return done >= total ? "observation_done" : "observing";
  }
  return "interference";
}

/**
 * 参加者の画面を停止波ボタンへ切り替えてよいか。
 *
 * READYのチーム数は条件にしない。全チームの完了を待つと、1チームが詰まった
 * だけで先へ進めなくなるため。解いている途中のチームも画面が切り替わる。
 */
export function canRequestFinalTransmission(s: GameSession): boolean {
  return s.global.phase === "INTERFERENCE";
}

/**
 * 停止波の全体演出を始めてよいか。
 *
 * 参加者がボタンを押したかどうかは条件にしない。押下はサーバーへ届かず、
 * 参加者の画面の中だけの演出だから。スタッフが場を見て判断する。
 */
export function canStartStopWaveEffect(s: GameSession): boolean {
  return s.global.phase === "FINAL_TRANSMISSION";
}

/** 観測データの登録状況 */
export function observationProgress(s: GameSession): { done: number; total: number } {
  return { done: s.global.sharedObservations.length, total: OBSERVATION_POINT_IDS.length };
}

/**
 * 観測地点を担当するチーム。
 *
 * protocol の pointId はチームとの対応を持たない自由な文字列なので、
 * 設定（ObservationPointConfig）から引く。呼び出し側がIDの形に依存しない。
 */
export function teamOfPoint(s: GameSession, pointId: ObservationPointId): TeamId | null {
  return s.puzzle.points.find((p) => p.pointId === pointId)?.teamId ?? null;
}

/** 各地点の登録状況。未登録は null */
export function observationByPoint(
  s: GameSession
): Array<{ pointId: ObservationPointId; observation: Observation | null }> {
  return s.puzzle.points.map((p) => ({
    pointId: p.pointId,
    observation: s.global.sharedObservations.find((o) => o.pointId === p.pointId) ?? null,
  }));
}

/** チームごとの登録進捗（1チーム1地点） */
export function teamObservationProgress(
  s: GameSession,
  teamId: TeamId
): { done: number; total: number } {
  const points = s.puzzle.points.filter((p) => p.teamId === teamId).map((p) => p.pointId);
  const done = points.filter((id) =>
    s.global.sharedObservations.some((o) => o.pointId === id)
  ).length;
  return { done, total: points.length };
}

// ---------- 正解データの参照 ----------

/** 観測地点の正解（小謎）。1チームにつき1地点ぶん存在する */
export function pointConfig(
  s: GameSession,
  pointId: ObservationPointId
): ObservationPointConfig | null {
  return s.puzzle.points.find((p) => p.pointId === pointId) ?? null;
}

/** チームが担当する地点の正解 */
export function teamPointConfigs(s: GameSession, teamId: TeamId): ObservationPointConfig[] {
  return s.puzzle.points.filter((p) => p.teamId === teamId);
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
  const config = pointConfig(s, observation.pointId);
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
    (c) => c.clientType === "AR" && c.teamId === teamId && c.connected
  );
}

/**
 * 強制で指定できる段階。
 *
 * 小謎の2つ（observing / observation_done）は入らない。あれは観測データの
 * 登録から導くもので、チームのフラグでは表せないため。
 */
export type ForceableProgress =
  | "interference"
  | "interference_cleared"
  | "signal_trace"
  | "coordinates_revealed"
  | "ready"
  | "cleared";

export const FORCEABLE_PROGRESS: ForceableProgress[] = [
  "interference",
  "interference_cleared",
  "signal_trace",
  "coordinates_revealed",
  "ready",
  "cleared",
];

/**
 * 段階を指定したときに立てるフラグ。
 *
 * 後ろの段階は前の段階を通過しているので、そこまでを全部立てる。
 * 画面とサーバーで同じ変換を使えば、強制遷移の結果がずれない。
 */
export function flagsForProgress(target: ForceableProgress): {
  interferenceCleared: boolean;
  finalPuzzleUnlocked: boolean;
  coordinatesRevealed: boolean;
  ready: boolean;
  result: TeamResult;
} {
  const order: ForceableProgress[] = FORCEABLE_PROGRESS;
  const i = order.indexOf(target);
  return {
    interferenceCleared: i >= order.indexOf("interference_cleared"),
    finalPuzzleUnlocked: i >= order.indexOf("signal_trace"),
    coordinatesRevealed: i >= order.indexOf("coordinates_revealed"),
    ready: i >= order.indexOf("ready"),
    // クリアは停止波演出を通ったチームに付く。手前の段階へ戻すときは外す
    result: target === "cleared" ? "CLEARED" : null,
  };
}
