// ============================================================
// モックAPI層
//
// Aチームが Game Server（本物のWebSocket/REST API）を作るまでの間、
// このファイルの中身だけを差し替えれば動くように、関数のシグネチャを
// 実際のAPI設計（統合設計書9章）に合わせてあります。
//
// - 各関数は Promise を返す（将来 fetch() に置き換えても呼び出し側は無修正でOK）
// - subscribe() で状態変化を購読できる（将来はWebSocketのイベント受信で
//   同じ subscribe の仕組みに乗せる想定）
// - 拒否は ProtocolRejection で返す。本物と形を揃えておかないと、拒否の
//   出し分け（もう一度試す／このまま押しても通らない）をモックで確かめられない。
//   ここで投げるのはどれも「いまその状態ではない」なので retryable は false
// ============================================================

import { GameApi, ProtocolRejection } from "./GameApi";
import {
  canStartAnalysis,
  canRequestFinalTransmission,
  teamProgress,
  canStartStopWaveEffect,
  canStartInterference,
  canRewindAnalysis,
  canRewindFinalTransmission,
  readyTeamIds,
} from "@machikane/core";
import {
  GameSession,
  Team,
  TeamId,
  GlobalState,
  GameEvent,
  ConnectionStatus,
  FilterColor,
  EventType,
  Observation,
  Wavelength,
  Sensitivity,
  ObservationPointId,
  PuzzleConfig,
  TEAM_IDS,
} from "@machikane/core";

function nowIso() {
  return new Date().toISOString();
}
function uid() {
  return Math.random().toString(36).slice(2, 10);
}

// ---------- 初期モックデータ ----------

/** モックの小謎の正解。本番の値（210）はここに置かない */
const MOCK_CORRECT_OBSERVATION_YAW = 90;

function isCorrectObservationYaw(yaw: number): boolean {
  if (!Number.isFinite(yaw) || yaw < 0 || yaw > 360) return false;
  const difference = Math.abs(yaw - MOCK_CORRECT_OBSERVATION_YAW);
  return Math.min(difference, 360 - difference) <= 10;
}

/** Server の INTERFERENCE_DURATION_MS と同じ。未知信号の警告から18分 */
const MOCK_INTERFERENCE_DURATION_MS = 18 * 60 * 1000;

let globalState: GlobalState = {
  sessionStatus: "WAITING",
  phase: "OBSERVATION",
  sessionId: uid(),
  sharedObservations: mkInitialObservations(),
  interferenceStartedAt: null,
  interferenceEndsAt: null,
  stopWaveEffectStartedAt: null,
};

let teams: Record<TeamId, Team> = {
  A: mkTeam("A", "チームA"),
  B: mkTeam("B", "チームB", { interferenceCleared: true }),
  C: mkTeam("C", "チームC", { interferenceCleared: true, finalPuzzleUnlocked: true }),
  D: mkTeam("D", "チームD"),
};

function mkTeam(id: TeamId, name: string, progress: Partial<Team> = {}): Team {
  return {
    teamId: id,
    teamName: name,
    interferenceCleared: false,
    finalPuzzleUnlocked: false,
    coordinatesRevealed: false,
    ready: false,
    result: null,
    wavelength: null,
    sensitivity: null,
    ra: null,
    dec: null,
    updatedAt: nowIso(),
    ...progress,
  };
}

/**
 * Phase 2「観測データ集約」の暫定データ。4地点中3地点ぶん。
 * 本来は参加者Webからの登録（Phase 1.6）で積まれるもので、
 * その経路はGame Server側の実装待ち。ここはAnalysisの実行条件
 * （全4件揃うこと）を画面上で確認できるようにするための仮置き。
 */
function mkInitialObservations(): Observation[] {
  const seed: Array<[string, Wavelength, Sensitivity, FilterColor, number]> = [
    ["A", 450, "Low", "GREEN", MOCK_CORRECT_OBSERVATION_YAW],
    ["B", 450, "Low", "GREEN", MOCK_CORRECT_OBSERVATION_YAW],
    ["C", 450, "Low", "GREEN", MOCK_CORRECT_OBSERVATION_YAW],
    // 4地点そろった状態から始める。揃っていないと演出画面に押せる合図が
    // 1つも無く、画面を触るときに見た目を確認できない
    ["D", 450, "Low", "GREEN", MOCK_CORRECT_OBSERVATION_YAW],
  ];
  return seed.map(([pointId, wavelength, sensitivity, filter, yaw]) => ({
    observationId: uid(),
    teamId: pointId as TeamId,
    pointId: pointId as Observation["pointId"],
    correct: isCorrectObservationYaw(yaw),
    wavelength,
    sensitivity,
    filter,
    yaw,
    observedAt: nowIso(),
  }));
}

/**
 * 謎の正解データ。
 *
 * 本番ではサーバー側の設定ファイル（DB相当）から読む。ここに置いてあるのは
 * 謎が確定するまでの暫定値で、確定したら中身を差し替えるだけでよい。
 *
 * 観測孔の正解は孔に対して固定で、1チームにつき1孔ぶん存在する。
 */
/**
 * モックの謎の設定。
 *
 * ここに本番の正解を置かない。クライアントの定数は公開JSに焼き込まれるので、
 * 参加者がブラウザの開発者ツールで読める。本番の正解は D1 の
 * team_puzzle_configs にだけ置き、Serverだけが参照する（database-design 4.4）。
 *
 * 入っている値はモックを動かすためのダミー。`points` のチーム対応だけは正解では
 * なく画面の構造なので、本物に繋ぐときも使う。
 */
export const puzzleConfig: PuzzleConfig = {
  points: [
    { pointId: "A", teamId: "A", correctFilter: "GREEN" },
    { pointId: "B", teamId: "B", correctFilter: "GREEN" },
    { pointId: "C", teamId: "C", correctFilter: "GREEN" },
    { pointId: "D", teamId: "D", correctFilter: "GREEN" },
  ],
  teams: [
    {
      teamId: "A",
      correctWavelength: 450,
      correctSensitivity: "Low",
      correctObservationYaw: MOCK_CORRECT_OBSERVATION_YAW,
      // 赤経・赤緯の具体値は未確定
      correctRa: null,
      correctDec: null,
    },
    {
      teamId: "B",
      correctWavelength: 450,
      correctSensitivity: "Low",
      correctObservationYaw: MOCK_CORRECT_OBSERVATION_YAW,
      // 赤経・赤緯の具体値は未確定
      correctRa: null,
      correctDec: null,
    },
    {
      teamId: "C",
      correctWavelength: 450,
      correctSensitivity: "Low",
      correctObservationYaw: MOCK_CORRECT_OBSERVATION_YAW,
      // 赤経・赤緯の具体値は未確定
      correctRa: null,
      correctDec: null,
    },
    {
      teamId: "D",
      correctWavelength: 450,
      correctSensitivity: "Low",
      correctObservationYaw: MOCK_CORRECT_OBSERVATION_YAW,
      // HARD は2組を求める
      // 赤経・赤緯の具体値は未確定
      correctRa: null,
      correctDec: null,
    },
  ],
};

const connections: ConnectionStatus[] = [
  ...TEAM_IDS.map((t) => ({
    clientType: "PARTICIPANT_WEB" as const,
    teamId: t,
    connected: true,
    lastSeen: nowIso(),
  })),
  ...TEAM_IDS.map((t) => ({
    clientType: "AR" as const,
    teamId: t,
    connected: t !== "D",
    lastSeen: nowIso(),
  })),
  // 進行と復旧で2台。どちらもチームには紐づかない
  {
    clientType: "STAFF_WEB" as const,
    teamId: null,
    staffScreen: "progress" as const,
    connected: true,
    lastSeen: nowIso(),
  },
  {
    clientType: "STAFF_WEB" as const,
    teamId: null,
    staffScreen: "recovery" as const,
    connected: true,
    lastSeen: nowIso(),
  },
  // 音とLEDをまとめた共通端末。チームごとには置かない
  { clientType: "HARDWARE" as const, teamId: null, connected: true, lastSeen: nowIso() },
];

let events: GameEvent[] = [
  mkEvent("READY", "A", { client: "PARTICIPANT_WEB" }),
  mkEvent("STAR_PATTERN_OBSERVED", "C", { pointId: "C" }),
];

function mkEvent(type: EventType, teamId: TeamId | null, payload: Record<string, unknown>): GameEvent {
  return {
    eventId: uid(),
    sessionId: globalState.sessionId,
    teamId,
    type,
    payload,
    timestamp: nowIso(),
  };
}

// ---------- 購読の仕組み（将来のWebSocket pushの受け口） ----------

type Listener = () => void;
const listeners = new Set<Listener>();

function emitChange() {
  listeners.forEach((l) => l());
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  // 購読した直後に1回配る（GameApi の約束）
  listener();
  return () => listeners.delete(listener);
}

// ---------- 参照系（GET相当） ----------

/**
 * セッション状態を丸ごと返す。
 * サーバー版ではこれが STATE_SYNC で配信される中身そのものになる。
 */
function snapshot(): GameSession {
  return {
    global: globalState,
    teams: TEAM_IDS.map((id) => teams[id]),
    events: [...events].reverse().slice(0, 50),
    connections,
    puzzle: puzzleConfig,
  };
}

export async function getGlobalState(): Promise<GlobalState> {
  return globalState;
}

export async function getTeams(): Promise<Team[]> {
  return TEAM_IDS.map((id) => teams[id]);
}

export async function getConnections(): Promise<ConnectionStatus[]> {
  return connections;
}

export async function getEvents(limit = 50): Promise<GameEvent[]> {
  return [...events].reverse().slice(0, limit);
}

// ---------- 通常運用系の操作 ----------

/** ゲームを開始する。参加チーム数・READY数は開始条件にしない。 */
export async function startGame(): Promise<void> {
  if (globalState.sessionStatus !== "WAITING" || globalState.phase !== "OBSERVATION") {
    throw new ProtocolRejection("ゲームを開始できる状態ではありません", false);
  }
  globalState = { ...globalState, sessionStatus: "ACTIVE" };
  emitChange();
}

/** PATCH /staff/team/:id 相当 */
/**
 * POST /join 相当（フローPhase 0）。
 *
 * 参加者がQRを読んでページが開かれた時点で呼ばれる。スタッフ画面からも
 * 呼べるようにしてあるのは、QRが読めない・端末が壊れたときの復旧用。
 * 参加者Webができても、この関数の中身は変わらず呼ぶ人が増えるだけ。
 */
export async function joinTeam(teamId: TeamId): Promise<void> {
  // 参加はCookieの話で、進み具合のフラグは動かさない（protocol に joined は無い）
  events.push(mkEvent("TEAM_JOINED", teamId, {}));
  emitChange();
}

/**
 * POST /staff/analysis 相当（フローPhase 3）。
 * 全4地点の観測データが揃ってはじめて実行できる。
 * 実行すると観測中のチームへ解析結果を表示する。
 */
export async function startAnalysis(): Promise<void> {
  if (!canStartAnalysis(snapshot())) {
    throw new ProtocolRejection("Analysisを実行できる状態ではありません", false);
  }
  globalState = { ...globalState, phase: "ANALYSIS" };
  events.push(mkEvent("ANALYSIS_STARTED", null, {}));
  emitChange();
}

/** 未知信号を発生させる。フェーズが INTERFERENCE へ進む */
export async function startInterference(): Promise<void> {
  if (!canStartInterference(snapshot())) {
    throw new ProtocolRejection("未知信号を発生させられる状態ではありません", false);
  }
  // チームごとの状態は動かさない。中謎に入ったかどうかはフェーズが表す
  const startedAt = Date.now();
  globalState = {
    ...globalState,
    phase: "INTERFERENCE",
    interferenceStartedAt: new Date(startedAt).toISOString(),
    interferenceEndsAt: new Date(startedAt + MOCK_INTERFERENCE_DURATION_MS).toISOString(),
  };
  events.push(mkEvent("UNKNOWN_SIGNAL_RECEIVED", null, {}));
  emitChange();
}

/**
 * 制限時間を延長（正）・短縮（負）する。Server と同じく、干渉中で締切前のときだけ受け付け、
 * 現在より前にはしない。モックは時間切れで自動的に最終送信へは進めない。
 */
export async function adjustInterferenceDeadline(deltaSec: number): Promise<void> {
  const endsAt = globalState.interferenceEndsAt === null ? NaN : Date.parse(globalState.interferenceEndsAt);
  if (globalState.phase !== "INTERFERENCE" || !Number.isFinite(endsAt) || endsAt <= Date.now()) {
    throw new ProtocolRejection("制限時間を変更できる状態ではありません", false);
  }
  globalState = {
    ...globalState,
    interferenceEndsAt: new Date(Math.max(Date.now(), endsAt + deltaSec * 1000)).toISOString(),
  };
  emitChange();
}

/**
 * 参加者の画面を停止波ボタンへ切り替える。
 *
 * READYのチーム数は見ない。解いている途中のチームも切り替わる。音は鳴らない。
 */
export async function requestFinalTransmission(): Promise<void> {
  const current = snapshot();
  if (!canRequestFinalTransmission(current)) {
    throw new ProtocolRejection("停止波ボタンへ切り替えられる状態ではありません", false);
  }
  globalState = { ...globalState, phase: "FINAL_TRANSMISSION" };
  events.push(mkEvent("FINAL_TRANSMISSION_STARTED", null, { requestedBy: "staff" }));
  emitChange();
}

/**
 * 押し間違えた段階を1つ前へ戻す。Server と同じく、今の段階が fromPhase のときだけ戻る。
 * 最終送信から戻すときは、制限時間の残りを1分以上にする。モックは自動の最終送信を持たない。
 */
export async function rewindPhase(fromPhase: "ANALYSIS" | "FINAL_TRANSMISSION"): Promise<void> {
  const current = snapshot();
  if (fromPhase === "ANALYSIS" ? !canRewindAnalysis(current) : !canRewindFinalTransmission(current)) {
    throw new ProtocolRejection("この段階からは戻せません", false);
  }
  if (fromPhase === "ANALYSIS") {
    globalState = { ...globalState, phase: "OBSERVATION" };
  } else {
    const endsAt = globalState.interferenceEndsAt === null ? Date.now() : Date.parse(globalState.interferenceEndsAt);
    globalState = {
      ...globalState,
      phase: "INTERFERENCE",
      interferenceEndsAt: new Date(Math.max(endsAt, Date.now() + 60_000)).toISOString(),
    };
  }
  emitChange();
}

/**
 * 停止波の全体演出を始める。
 *
 * 本物のGame Serverでは開始と終了の時刻を決めて全端末へ配り、終了時刻に
 * GAME_CLEARED を送ってクリアを確定する。ここでは即座に確定させている。
 * READYに達していたチームだけ cleared にし、残りはその時点の状態で残す。
 */
export async function startStopWaveEffect(): Promise<void> {
  const current = snapshot();
  if (!canStartStopWaveEffect(current)) {
    throw new ProtocolRejection("停止波演出を始められる状態ではありません", false);
  }
  const readyTeams = readyTeamIds(current);
  globalState = { ...globalState, phase: "FINISHED" };
  readyTeams.forEach((id) => {
    teams[id] = { ...teams[id], result: "CLEARED", updatedAt: nowIso() };
  });
  events.push(mkEvent("STOP_SIGNAL_RECEIVED", null, { readyTeams, startedBy: "staff" }));
  emitChange();
}

/**
 * この回を最初からやり直す。
 *
 * 状態を参加前へ戻すだけ。protocol の session切り替え（旧参加者の端末を
 * 操作不可にし、新しいQRを発行し、ARを割り当て直す）とは別物。
 *
 * sessionId は変えない。参加者のCookieは session・team に紐づくので、
 * ここで作り直すと前の参加者の認証が宙に浮き、やり直すたびにQRの再発行が
 * 必要になってしまう。同じ人が続けて試せることが、この操作の目的。
 */
export async function resetSession(): Promise<void> {
  globalState = {
    sessionStatus: "WAITING",
    phase: "OBSERVATION",
    sessionId: globalState.sessionId,
    sharedObservations: [],
    interferenceStartedAt: null,
    interferenceEndsAt: null,
    stopWaveEffectStartedAt: null,
  };
  teams = {
    A: mkTeam("A", teams.A.teamName),
    B: mkTeam("B", teams.B.teamName),
    C: mkTeam("C", teams.C.teamName),
    D: mkTeam("D", teams.D.teamName),
  };
  events = [mkEvent("SESSION_RESET", null, {})];
  emitChange();
}

/**
 * チーム個別リセット。これも通常経路ではないので記録する。
 *
 * そのチームの観測データも消す。フラグだけ戻しても観測が残っていると、
 * 進み具合は参加前なのに「小謎の登録済み」と出て、小謎を飛ばした状態になる。
 */
export async function resetTeam(teamId: TeamId): Promise<void> {
  const from = teamProgress(snapshot(), teams[teamId]);
  const ownPoints = puzzleConfig.points.filter((p) => p.teamId === teamId).map((p) => p.pointId);
  globalState = {
    ...globalState,
    // モックは常に観測を持つので null にならない
    sharedObservations: (globalState.sharedObservations ?? []).filter(
      (o) => !ownPoints.includes(o.pointId)
    ),
  };
  teams[teamId] = mkTeam(teamId, teams[teamId].teamName);
  events.push(mkEvent("TEAM_RESET", teamId, { from, source: "staff-override" }));
  emitChange();
}

// ---------- エラーリカバリー系（今回の議論で追加した項目） ----------

/** Serverの中謎強制突破をモック内で再現する。ARイベントは代理送信しない。 */
export async function forceClearInterference(teamId: TeamId): Promise<void> {
  if (globalState.phase !== "INTERFERENCE") throw new ProtocolRejection("干渉中だけ中謎を強制突破できます。", false);
  if (teams[teamId].interferenceCleared && teams[teamId].finalPuzzleUnlocked) return;
  events.push(mkEvent("STAR_PATTERN_OBSERVED", teamId, { source: "staff-override" }));
  teams[teamId] = {
    ...teams[teamId],
    interferenceCleared: true,
    finalPuzzleUnlocked: true,
    updatedAt: nowIso(),
  };
  emitChange();
}

/**
 * 大謎の進捗をStep単位で戻す。
 *
 * 途中Step（1・2）はARのメモリにしか無いので、サーバー側の状態は動かさず
 * 指示を記録するだけ。Step 3 のときだけ大謎完了を確定し、ARに座標が出た
 * 状態（coordinates_revealed）へ進める。READYにはしない。座標を参加者が
 * 入力して正解してはじめてREADYになる。
 */
export async function setFinalPuzzleStep(teamId: TeamId, step: 1 | 2 | 3): Promise<void> {
  events.push(mkEvent("FINAL_PUZZLE_STEP_SET", teamId, { step, source: "staff-override" }));

  if (step === 3) {
    // Step 3 は大謎完了そのもの。手前のフラグも立てないと、解放されていない
    // のに座標が出ている、という順番の矛盾した状態になる。
    teams[teamId] = {
      ...teams[teamId],
      interferenceCleared: true,
      finalPuzzleUnlocked: true,
      coordinatesRevealed: true,
      updatedAt: nowIso(),
    };
    // 「通常完了と同じ通知」を送る決まり（protocol の 5.4）。参加者Webから
    // 見て、強制だったか自力だったかが分からないようにする。
    events.push(mkEvent("FINAL_PUZZLE_COMPLETION_CONFIRMED", teamId, {}));
  }
  emitChange();
}

/** 解答値は変更せず、座標表示済みのteamをREADYへ進める */
export async function markTeamReady(teamId: TeamId): Promise<void> {
  if (globalState.phase === "FINISHED" || !teams[teamId].coordinatesRevealed) throw new ProtocolRejection("座標表示の解禁後、ゲーム終了前にREADYを指定してください。", false);
  if (teams[teamId].ready) return;
  events.push(mkEvent("FINAL_SIGNAL_DECODED", teamId, { source: "staff-override" }));
  // READYになっても cleared ではない。停止波の演出まで行ってはじめて cleared。
  teams[teamId] = { ...teams[teamId], ready: true, updatedAt: nowIso() };
  emitChange();
}

/** wavelength/感度/座標の手動書き換え（AR側にうまく反映されていない疑いがある時の応急処置） */
export async function updateSettings(
  teamId: TeamId,
  patch: Partial<Pick<Team, "wavelength" | "sensitivity" | "ra" | "dec">>
): Promise<void> {
  teams[teamId] = { ...teams[teamId], ...patch, updatedAt: nowIso() };
  events.push(mkEvent("SETTINGS_OVERRIDDEN", teamId, { ...patch, source: "staff-override" }));
  emitChange();
}

/** FilterColorの選択肢（UI用） */
export const FILTER_COLORS: FilterColor[] = ["BLUE", "RED", "PURPLE", null];

// ---------- 小謎（Phase 1-2）の復旧操作 ----------

/**
 * 観測結果の代理登録・訂正。
 *
 * 1チームでも登録できないと Phase 3 の Analysis に進めないため、
 * AR認識が通らないチームをスタッフが先へ進められるようにする。
 * 同じ観測孔への再登録は上書き（＝訂正）として扱う。
 */
export async function submitObservation(input: {
  pointId: ObservationPointId;
  yaw: number;
}): Promise<void> {
  const teamId = input.pointId.slice(0, 1) as TeamId;
  const recorded = globalState.sharedObservations ?? [];
  const rest = recorded.filter((o) => o.pointId !== input.pointId);
  const previous = recorded.find((o) => o.pointId === input.pointId);
  const observation: Observation = {
    observationId: uid(),
    teamId,
    pointId: input.pointId,
    // 本物と同じで、正誤はサーバー側が決める。モックはここで判定する
    correct: isCorrectObservationYaw(input.yaw),
    // 小謎の時点では波長・感度はまだ登場しない
    wavelength: null,
    sensitivity: null,
    // 反応色はAR端末が持つ。代理入力では触らず、記録済みの値をそのまま残す
    filter: previous?.filter ?? null,
    yaw: input.yaw,
    observedAt: nowIso(),
  };
  globalState = { ...globalState, sharedObservations: [...rest, observation] };
  events.push(
    mkEvent("OBSERVATION_SUBMITTED", teamId, {
      pointId: input.pointId,
      yaw: input.yaw,
      source: "staff-override",
    })
  );
  emitChange();
}

/** 誤登録の取り消し */
// ---------- ポートの実装 ----------

/**
 * 画面が使うのはこのオブジェクトだけ。
 * 本物の Game Server に繋ぐときは、同じ GameApi を満たす
 * HttpGameApi を作って lib/api.ts で差し替える。
 */
export const mockGameApi: GameApi = {
  startGame,
  getSnapshot: async () => snapshot(),
  subscribe,
  joinTeam,
  startAnalysis,
  startInterference,
  adjustInterferenceDeadline,
  requestFinalTransmission,
  startStopWaveEffect,
  rewindPhase,
  forceClearInterference,
  setFinalPuzzleStep,
  markTeamReady,
  updateSettings,
  resetTeam,
  resetSession,
  submitObservation,
};
