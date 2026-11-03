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

/**
 * Analysis を実行してよいか（未実行で、探索フェーズ中）。
 *
 * 観測の件数では止めない。正解数を条件にすると、1チームが解けないまま詰まった
 * ときに誰も先へ進めなくなる。押すかどうかは会場を見ているStaffが決め、取り違えは
 * ボタン側の2度押し確認で防ぐ。進み具合は correctObservationProgress で画面に出す。
 */
export function canStartAnalysis(s: GameSession): boolean {
  return s.global.phase === "OBSERVATION";
}

/** 正解した観測の数。観測が分からないときは null */
export function correctObservationProgress(
  s: GameSession
): { done: number; total: number } | null {
  const observations = s.global.sharedObservations;
  if (observations === null) return null;
  return {
    done: observations.filter((o) => o.correct === true).length,
    total: OBSERVATION_POINT_IDS.length,
  };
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
    // 観測が分からないときは入力済みだと言い切れないので、観測中として扱う
    const progress = teamObservationProgress(s, team.teamId);
    if (progress === null) return "observing";
    return progress.done >= progress.total ? "observation_done" : "observing";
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

/**
 * 押し間違えた段階を1つ前へ戻せるか。Server の PHASE_REWIND_REQUESTED と同じ条件。
 *
 * - 解析 → 観測：まだ音もLEDも鳴っていない
 * - 最終送信 → 干渉中：停止波を予約する前だけ。予約後は音・LED・ARの演出が決まっている
 *
 * 未知信号（干渉中）は戻せない。警告音・LED・ARがもう動いているので、セッションのやり直しで扱う。
 */
export function canRewindAnalysis(s: GameSession): boolean {
  return s.global.sessionStatus === "ACTIVE" && s.global.phase === "ANALYSIS";
}

export function canRewindFinalTransmission(s: GameSession): boolean {
  return s.global.sessionStatus === "ACTIVE" && s.global.phase === "FINAL_TRANSMISSION"
    && s.global.stopWaveEffectStartedAt === null;
}

/** 観測データの登録状況。観測が分からないときは null */
export function observationProgress(
  s: GameSession
): { done: number; total: number } | null {
  const observations = s.global.sharedObservations;
  if (observations === null) return null;
  return { done: observations.length, total: OBSERVATION_POINT_IDS.length };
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

/**
 * 各地点の登録状況。未登録は null。
 *
 * 観測そのものが分からないときも null になる。呼び出し側は「未入力」と断定せず、
 * s.global.sharedObservations が null かどうかで区別する。
 */
export function observationByPoint(
  s: GameSession
): Array<{ pointId: ObservationPointId; observation: Observation | null }> {
  const observations = s.global.sharedObservations;
  return s.puzzle.points.map((p) => ({
    pointId: p.pointId,
    observation: observations?.find((o) => o.pointId === p.pointId) ?? null,
  }));
}

/** チームごとの登録進捗（1チーム1地点）。観測が分からないときは null */
export function teamObservationProgress(
  s: GameSession,
  teamId: TeamId
): { done: number; total: number } | null {
  const observations = s.global.sharedObservations;
  if (observations === null) return null;
  const points = s.puzzle.points.filter((p) => p.teamId === teamId).map((p) => p.pointId);
  const done = points.filter((id) => observations.some((o) => o.pointId === id)).length;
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
 * そのチームのAR端末が接続中か。
 *
 * 大謎のStep指定だけは、サーバーの状態ではなく接続中のARへ送る一度限りの
 * 指示で、届かなくても再接続時に自動で適用されない。だから送る前にここで
 * 確かめる。他の復旧操作はサーバーの状態を書くので、ARが落ちていても
 * STATE_SYNC で後から届く。むしろARが死んだチームを先へ進めるための操作
 * なので、接続を条件にしてはいけない。
 *
 * 分からないときは null を返す。「切断している」と「情報が無い」は別で、
 * 混ぜると情報が無いだけで操作を止めてしまう。STATE_SYNC に接続一覧が
 * 無い間と、そのチームのAR端末がまだ登録されていない間が null になる。
 *
 * ここは押す前の親切さのための判定で、未接続の検証の正本はサーバー
 * （database-design 6.3。未接続なら INVALID_STATE を返す）。描画した後に
 * ARが切れることもあるので、画面側だけでは確実に判定できない。
 */
export function isArConnected(s: GameSession, teamId: TeamId): boolean | null {
  const entry = s.connections.find(
    (c) => c.clientType === "AR" && c.teamId === teamId
  );
  return entry?.connected ?? null;
}

/**
 * 強制で指定できる段階。
 *
 * 小謎の2つ（observing / observation_done）は入らない。あれは観測データの
 * 登録から導くもので、チームのフラグでは表せないため。
 */
