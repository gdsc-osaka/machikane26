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
// ============================================================

import { GameApi } from "./GameApi";
import {
  canStartAnalysis,
  canTransmitStopSignal,
  canTriggerRampage,
  readyTeamIds,
} from "@machikane/core";
import {
  GameSession,
  Team,
  TeamId,
  GlobalState,
  GameEvent,
  ConnectionStatus,
  Difficulty,
  TeamStage,
  FilterColor,
  EventType,
  Observation,
  FloorHoleId,
  PuzzleConfig,
  TEAM_IDS,
  FLOOR_HOLE_IDS,
} from "@machikane/core";

function nowIso() {
  return new Date().toISOString();
}
function uid() {
  return Math.random().toString(36).slice(2, 10);
}

// ---------- 初期モックデータ ----------

let globalState: GlobalState = {
  phase: "exploring",
  sessionId: uid(),
  analysisStarted: false,
  sharedObservations: mkInitialObservations(),
};

let teams: Record<TeamId, Team> = {
  A: mkTeam("A", "チームA", "EASY", "observing"),
  B: mkTeam("B", "チームB", "NORMAL", "recovering"),
  C: mkTeam("C", "チームC", "NORMAL", "star_pattern_observed"),
  D: mkTeam("D", "チームD", "HARD", "waiting"),
};

function mkTeam(id: TeamId, name: string, difficulty: Difficulty, stage: TeamStage): Team {
  return {
    teamId: id,
    teamName: name,
    difficulty,
    stage,
    wavelength: stage === "waiting" ? null : 430 + Math.random() * 20,
    sync: stage === "waiting" ? null : Math.round(Math.random() * 100),
    filter: null,
    directionResult: null,
    updatedAt: nowIso(),
  };
}

/**
 * Phase 2「観測データ集約」の暫定データ。8地点中6地点ぶん。
 * 本来は参加者Webからの登録（Phase 1.6）で積まれるもので、
 * その経路はGame Server側の実装待ち。ここはAnalysisの実行条件
 * （全8件揃うこと）を画面上で確認できるようにするための仮置き。
 */
function mkInitialObservations(): Observation[] {
  const seed: Array<[string, string, string, number, number, FilterColor]> = [
    ["A-1", "BLUE", "♡", 470, 1, "BLUE"],
    ["A-2", "RED", "△", 620, 2, "RED"],
    ["B-1", "GREEN", "○", 530, 1, "GREEN"],
    ["C-1", "BLUE", "☆", 470, 3, "BLUE"],
    ["C-2", "RED", "♡", 620, 4, "RED"],
    ["D-1", "GREEN", "△", 530, 2, "GREEN"],
  ];
  return seed.map(([holeId, color, pattern, wavelength, sync, filter]) => ({
    observationId: uid(),
    teamId: holeId.slice(0, 1) as TeamId,
    holeId: holeId as Observation["holeId"],
    color,
    pattern,
    wavelength,
    sync,
    filter,
    observedAt: nowIso(),
  }));
}

/**
 * 謎の正解データ。
 *
 * 本番ではサーバー側の設定ファイル（DB相当）から読む。ここに置いてあるのは
 * 謎が確定するまでの暫定値で、確定したら中身を差し替えるだけでよい。
 *
 * 観測孔の正解は孔に対して固定で、1チームにつき2孔ぶん存在する。
 * 大謎の正解は難易度によって組数が変わる（HARDのチームDは2組）。
 */
const puzzle: PuzzleConfig = {
  points: [
    { holeId: "A-1", materialColor: "BLUE", correctFilter: "BLUE", pattern: "♡" },
    { holeId: "A-2", materialColor: "RED", correctFilter: "RED", pattern: "△" },
    { holeId: "B-1", materialColor: "GREEN", correctFilter: "GREEN", pattern: "○" },
    { holeId: "B-2", materialColor: "BLUE", correctFilter: "BLUE", pattern: "○" },
    { holeId: "C-1", materialColor: "BLUE", correctFilter: "BLUE", pattern: "☆" },
    { holeId: "C-2", materialColor: "RED", correctFilter: "RED", pattern: "♡" },
    { holeId: "D-1", materialColor: "GREEN", correctFilter: "GREEN", pattern: "△" },
    { holeId: "D-2", materialColor: "RED", correctFilter: "RED", pattern: "☆" },
  ],
  teams: [
    {
      teamId: "A",
      reobservationPointId: "A-1",
      // 波長・同期タイミングの4択は未確定のため空にしてある
      correctWavelength: null,
      correctSync: null,
      finalAnswers: [{ sectionId: "C", filter: "RED" }],
      posterId: "poster-A",
    },
    {
      teamId: "B",
      reobservationPointId: "B-2",
      correctWavelength: null,
      correctSync: null,
      finalAnswers: [{ sectionId: "A", filter: "BLUE" }],
      posterId: "poster-B",
    },
    {
      teamId: "C",
      reobservationPointId: "C-1",
      correctWavelength: null,
      correctSync: null,
      finalAnswers: [{ sectionId: "D", filter: "GREEN" }],
      posterId: "poster-C",
    },
    {
      teamId: "D",
      reobservationPointId: "D-2",
      correctWavelength: null,
      correctSync: null,
      // HARD は2組を求める
      finalAnswers: [
        { sectionId: "B", filter: "RED" },
        { sectionId: "D", filter: "BLUE" },
      ],
      posterId: "poster-D",
    },
  ],
};

let connections: ConnectionStatus[] = [
  ...TEAM_IDS.map((t) => ({ clientType: "dummy-site" as const, teamId: t, connected: true, lastSeen: nowIso() })),
  ...TEAM_IDS.map((t) => ({ clientType: "ar" as const, teamId: t, connected: t !== "D", lastSeen: nowIso() })),
  ...TEAM_IDS.map((t) => ({ clientType: "esp32" as const, teamId: t, connected: true, lastSeen: nowIso() })),
  { clientType: "windows-pc" as const, teamId: null, connected: true, lastSeen: nowIso() },
  { clientType: "staff" as const, teamId: null, connected: true, lastSeen: nowIso() },
];

let events: GameEvent[] = [
  mkEvent("READY", "A", { client: "dummy-site" }),
  mkEvent("STAR_PATTERN_OBSERVED", "C", { holeId: "C-1" }),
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
    puzzle,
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

/** PATCH /staff/team/:id 相当 */
export async function setDifficulty(teamId: TeamId, difficulty: Difficulty): Promise<void> {
  teams[teamId] = { ...teams[teamId], difficulty, updatedAt: nowIso() };
  emitChange();
}

/**
 * POST /join 相当（フローPhase 0）。
 *
 * 参加者がQRを読んでページが開かれた時点で呼ばれる。スタッフ画面からも
 * 呼べるようにしてあるのは、QRが読めない・端末が壊れたときの復旧用。
 * 参加者Webができても、この関数の中身は変わらず呼ぶ人が増えるだけ。
 */
export async function joinTeam(teamId: TeamId): Promise<void> {
  if (teams[teamId].stage !== "waiting") return; // 2回目以降は何もしない
  teams[teamId] = { ...teams[teamId], stage: "observing", updatedAt: nowIso() };
  events.push(mkEvent("TEAM_JOINED", teamId, {}));
  emitChange();
}

/**
 * POST /staff/analysis 相当（フローPhase 3）。
 * 全8地点の観測データが揃ってはじめて実行できる。
 * 実行すると観測中のチームへ解析結果を表示する。
 */
export async function startAnalysis(): Promise<void> {
  if (!canStartAnalysis(snapshot())) {
    throw new Error("Analysisを実行できる状態ではありません");
  }
  globalState = { ...globalState, analysisStarted: true };
  TEAM_IDS.forEach((id) => {
    if (teams[id].stage === "observing") {
      teams[id] = { ...teams[id], stage: "analysis_revealed", updatedAt: nowIso() };
    }
  });
  events.push(mkEvent("ANALYSIS_STARTED", null, {}));
  emitChange();
}

/** POST /staff/phase/rampage 相当 */
export async function triggerRampage(): Promise<void> {
  if (!canTriggerRampage(snapshot())) {
    throw new Error("暴走を発火できる状態ではありません");
  }
  globalState = { ...globalState, phase: "rampage" };
  // 解析結果を見終えたチームがそのまま中謎へ入る。
  // まだ参加していないチームや、既に先へ進んでいるチームは巻き込まない。
  TEAM_IDS.forEach((id) => {
    if (teams[id].stage === "analysis_revealed") {
      teams[id] = { ...teams[id], stage: "recovering", updatedAt: nowIso() };
    }
  });
  events.push(mkEvent("UNKNOWN_SIGNAL_RECEIVED", null, {}));
  emitChange();
}

/**
 * POST /staff/transmit 相当（フローPhase 11-12「TRANSMIT STOP SIGNAL」）。
 *
 * 1チーム以上がREADYであればスタッフの判断で実行できる。
 * 全チームの完了を待たないのは、最後のチームが解けないことによる
 * 過度なプレッシャーを避けるため（フローPhase 11）。
 * READYに達していないチームはclearedにせず、その時点の状態のまま残す。
 */
export async function transmitStopSignal(): Promise<void> {
  const current = snapshot();
  if (!canTransmitStopSignal(current)) {
    throw new Error("停止信号を送れる状態ではありません");
  }
  const readyTeams = readyTeamIds(current);
  globalState = { ...globalState, phase: "stopped" };
  readyTeams.forEach((id) => {
    teams[id] = { ...teams[id], stage: "cleared", updatedAt: nowIso() };
  });
  events.push(mkEvent("STOP_SIGNAL_RECEIVED", null, { readyTeams, transmittedBy: "staff" }));
  // 本物のGame Serverでは、ここでESP32/Windows PCへ最終演出イベントを送信する
  emitChange();
}

/** POST /staff/session/reset 相当 */
export async function resetSession(): Promise<void> {
  globalState = {
    phase: "exploring",
    sessionId: uid(),
    analysisStarted: false,
    sharedObservations: [],
  };
  teams = {
    A: mkTeam("A", teams.A.teamName, teams.A.difficulty, "waiting"),
    B: mkTeam("B", teams.B.teamName, teams.B.difficulty, "waiting"),
    C: mkTeam("C", teams.C.teamName, teams.C.difficulty, "waiting"),
    D: mkTeam("D", teams.D.teamName, teams.D.difficulty, "waiting"),
  };
  events = [mkEvent("SESSION_RESET", null, {})];
  emitChange();
}

/** チーム個別リセット。これも通常経路ではないので記録する */
export async function resetTeam(teamId: TeamId): Promise<void> {
  const from = teams[teamId].stage;
  teams[teamId] = mkTeam(teamId, teams[teamId].teamName, teams[teamId].difficulty, "waiting");
  events.push(mkEvent("TEAM_RESET", teamId, { from, source: "staff-override" }));
  emitChange();
}

// ---------- エラーリカバリー系（今回の議論で追加した項目） ----------

/**
 * 応急処置：stageを直接書き換える（本来はAR判定代理送信を優先すべき）。
 *
 * 通常の遷移ルールを無視する操作なので、必ず source: "staff-override"
 * として記録する。後から「どこで人が介入したか」を追えるようにするため。
 */
export async function forceStage(teamId: TeamId, stage: TeamStage): Promise<void> {
  const from = teams[teamId].stage;
  teams[teamId] = { ...teams[teamId], stage, updatedAt: nowIso() };
  events.push(mkEvent("STAGE_FORCED", teamId, { from, to: stage, source: "staff-override" }));
  emitChange();
}

/**
 * 本命：AR端末が送るはずだったイベントをスタッフが代理送信する。
 * ハードウェアへの転送・GameEventログへの記録まで、本来の経路と同じ処理を通す。
 */
export async function sendArEventOnBehalf(
  teamId: TeamId,
  type: Extract<EventType, "STAR_PATTERN_OBSERVED" | "FINAL_SIGNAL_DECODED">
): Promise<void> {
  events.push(mkEvent(type, teamId, { source: "staff-manual-resend" }));

  if (type === "STAR_PATTERN_OBSERVED") {
    teams[teamId] = { ...teams[teamId], stage: "panel_analysis", updatedAt: nowIso() };
    // 本物のGame Serverでは、ここでESP32へ {teamId}区画正常色化イベントを転送する
  }
  if (type === "FINAL_SIGNAL_DECODED") {
    // 同期キーの廃止により、大謎に正解した時点で自動的にreadyまで進む。
    // ただしクリアにはならない。スタッフが最終送信を実行してはじめてcleared。
    //
    // NOTE: TEAM_READY の発火元が参加者Webからサーバーの自動遷移へ変わるのか、
    //       FINAL_SIGNAL_DECODED に統合されるのかはイベント仕様側で未確定。
    //       確定するまでは FINAL_SIGNAL_DECODED のみをログに残す。
    teams[teamId] = { ...teams[teamId], stage: "ready", updatedAt: nowIso() };
  }
  emitChange();
}

/** wavelength/sync/filterの手動書き換え（AR側にうまく反映されていない疑いがある時の応急処置） */
export async function updateSettings(
  teamId: TeamId,
  patch: Partial<Pick<Team, "wavelength" | "sync" | "filter">>
): Promise<void> {
  teams[teamId] = { ...teams[teamId], ...patch, updatedAt: nowIso() };
  events.push(mkEvent("SETTINGS_OVERRIDDEN", teamId, { ...patch, source: "staff-override" }));
  emitChange();
}

/** ハードウェアイベントの手動再送 */
export async function resendHardwareEvent(type: EventType, teamId: TeamId | null): Promise<void> {
  events.push(mkEvent(type, teamId, { source: "staff-manual-resend" }));
  emitChange();
}

/** FilterColorの選択肢（UI用） */
export const FILTER_COLORS: FilterColor[] = ["BLUE", "RED", "GREEN", null];

// ---------- 小謎（Phase 1-2）の復旧操作 ----------

/**
 * 観測結果の代理登録・訂正。
 *
 * 1チームでも登録できないと Phase 3 の Analysis に進めないため、
 * AR認識が通らないチームをスタッフが先へ進められるようにする。
 * 同じ観測孔への再登録は上書き（＝訂正）として扱う。
 */
export async function submitObservation(input: {
  holeId: FloorHoleId;
  color: string;
  pattern: string;
  filter: FilterColor;
}): Promise<void> {
  const teamId = input.holeId.slice(0, 1) as TeamId;
  const rest = globalState.sharedObservations.filter((o) => o.holeId !== input.holeId);
  const observation: Observation = {
    observationId: uid(),
    teamId,
    holeId: input.holeId,
    color: input.color,
    pattern: input.pattern,
    // 小謎の時点では波長・同期タイミングはまだ登場しない
    wavelength: null,
    sync: null,
    filter: input.filter,
    observedAt: nowIso(),
  };
  globalState = { ...globalState, sharedObservations: [...rest, observation] };
  events.push(
    mkEvent("OBSERVATION_SUBMITTED", teamId, {
      holeId: input.holeId,
      color: input.color,
      pattern: input.pattern,
      source: "staff-override",
    })
  );
  emitChange();
}

/** 誤登録の取り消し */
export async function clearObservation(holeId: FloorHoleId): Promise<void> {
  const teamId = holeId.slice(0, 1) as TeamId;
  globalState = {
    ...globalState,
    sharedObservations: globalState.sharedObservations.filter((o) => o.holeId !== holeId),
  };
  events.push(mkEvent("OBSERVATION_CLEARED", teamId, { holeId, source: "staff-override" }));
  emitChange();
}

/** AR側のフィルター認識が通らない場合の強制設定 */
export async function setFilter(teamId: TeamId, filter: FilterColor): Promise<void> {
  teams[teamId] = { ...teams[teamId], filter, updatedAt: nowIso() };
  events.push(mkEvent("FILTER_CHANGED", teamId, { filter, source: "staff-override" }));
  emitChange();
}

// ---------- ポートの実装 ----------

/**
 * 画面が使うのはこのオブジェクトだけ。
 * 本物の Game Server に繋ぐときは、同じ GameApi を満たす
 * HttpGameApi を作って lib/api.ts で差し替える。
 */
export const mockGameApi: GameApi = {
  getSnapshot: async () => snapshot(),
  subscribe,
  joinTeam,
  startAnalysis,
  triggerRampage,
  transmitStopSignal,
  setDifficulty,
  forceStage,
  sendArEventOnBehalf,
  updateSettings,
  resendHardwareEvent,
  resetTeam,
  resetSession,
  submitObservation,
  clearObservation,
  setFilter,
};
