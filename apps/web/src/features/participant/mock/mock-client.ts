import {
  PROTOCOL_VERSION,
  isMessage,
  type Coordinates,
  type Message,
  type MessageType,
  type ObservationSubmittedPayload,
  type ParticipantStateSyncPayload,
  type PayloadByType,
  type TeamId,
} from "@machikane26/ts-contracts";
import { uuidV7 } from "@/lib/game-server";
import type { InterferenceValues, ParticipantGameClient } from "../client";
import { resolveStage, type Stage } from "../stage";
import {
  applyServerMessage,
  initialParticipantState,
  withCoordinatesResult,
  withObservationResult,
  type ParticipantGameState,
} from "../state";
import { mockPuzzle } from "./puzzle";

/**
 * 開発用の擬似 Game Server。
 *
 * 本物の Server ができるまで、画面の確認と通し動作に使う。Server が送るはずの message を
 * protocol の形のまま作り、本物と同じ applyServerMessage で状態へ反映する。作った message は
 * Schema で検証し、モックが仕様からずれたら console に出す。
 *
 * スタッフ操作や AR の完了は、画面右下の開発用パネル（dev-panel）から起こす。
 * 状態は sessionStorage に保存するので、再読み込みしても進行が残る。
 */

const SESSION_ID = "mock-session";
const LATENCY_MS = 250;
const STOP_WAVE_LEAD_MS = 3_000;
const STOP_WAVE_DURATION_MS = 15_000;
/** 未知信号の警告からの制限時間（Server の config/game.ts と同じ） */
const MISSION_DURATION_MS = 18 * 60 * 1000;
/** 「一つ前に戻る」で戻れる段階の数 */
const HISTORY_LIMIT = 20;

type Saved = {
  state: ParticipantGameState;
  stateVersion: number;
  /** 段階が変わる直前の状態。「一つ前に戻る」で取り出す */
  history?: ParticipantGameState[];
};

export type MockStep = {
  label: string;
  run: () => void;
};

function mockStorageKey(teamId: TeamId) {
  return `machikane26:mock-server:${teamId}`;
}

/**
 * モックに保存した進行を消す。参加登録をやり直したとき、前に遊んだ進行（クリア済み・停止波の途中など）
 * から再開して勝手に先の画面へ飛ばないようにする。本物の Server では進行は Server が持つので影響しない。
 */
export function clearMockProgress(teamId: TeamId) {
  try {
    sessionStorage.removeItem(mockStorageKey(teamId));
  } catch {
    // 保存できない環境では何もしない
  }
}

function isObservationYawCorrect(yaw: number, correctYaw: number): boolean {
  const diff = Math.abs(yaw - correctYaw) % 360;
  const shortest = diff > 180 ? 360 - diff : diff;
  return shortest <= 10;
}

export class MockParticipantClient implements ParticipantGameClient {
  readonly mode = "mock" as const;

  private state: ParticipantGameState = initialParticipantState;
  private stateVersion = 0;
  private readonly listeners = new Set<() => void>();
  private timers: ReturnType<typeof setTimeout>[] = [];
  private history: ParticipantGameState[] = [];
  private readonly storageKey: string;

  constructor(private readonly teamId: TeamId) {
    this.storageKey = mockStorageKey(teamId);
  }

  // ---------- ParticipantGameClient ----------

  start() {
    const saved = this.load();
    this.stateVersion = saved?.stateVersion ?? 0;
    this.history = saved?.history ?? [];
    const snapshot = saved?.state.snapshot ?? initialSnapshot(this.teamId);
    this.state = {
      ...(saved?.state ?? initialParticipantState),
      snapshot: null,
      connection: "connecting",
    };
    this.notify();
    // 接続すると Server が STATE_SYNC を返す
    this.later(() => {
      this.state = { ...this.state, connection: "open" };
      this.sendStateSync(snapshot);
      this.resumeTimeLimit();
      this.resumeStopWave();
    });
  }

  stop() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  /** モックは1画面だけなので、接続を置き換えられることはない */
  resume() {}

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState() {
    return this.state;
  }

  submitObservation(observation: ObservationSubmittedPayload) {
    return this.respond(() => {
      const observationId = uuidV7();
      const submittedAt = new Date().toISOString();
      const correct = isObservationYawCorrect(observation.yaw, mockPuzzle.observationYaw);
      this.state = withObservationResult(this.state, { yaw: observation.yaw, correct });
      this.save();
      this.notify();
      return { ok: true as const, observationId, submittedAt, correct };
    });
  }

  submitCoordinates(coordinates: Coordinates) {
    return this.respond(() => {
      const raCorrect = coordinates.ra === mockPuzzle.coordinates.ra;
      const decCorrect = coordinates.dec === mockPuzzle.coordinates.dec;
      const correct = raCorrect && decCorrect;
      this.state = withCoordinatesResult(this.state, { coordinates, raCorrect, decCorrect });
      if (correct) this.emit("TEAM_READY", { ready: true });
      else this.notify();
      return { correct, raCorrect, decCorrect };
    });
  }

  updateInterference(values: InterferenceValues) {
    return this.respond(() => {
      const snapshot = this.requireSnapshot();
      const solved =
        values.wavelength === mockPuzzle.wavelength &&
        values.sensitivity === mockPuzzle.sensitivity;
      // 本物の Server の INTERFERENCE_SETTINGS_SUBMITTED_RESULT と同じく、判定結果をすぐ状態に反映する
      this.sendStateSync({
        ...snapshot,
        wavelength: values.wavelength,
        sensitivity: values.sensitivity,
        interferenceCleared: snapshot.interferenceCleared || solved,
      });

      if (solved && !snapshot.interferenceCleared) {
        // Server が正解と判定 → AR がノイズ除去を表示 → 表示完了を受けて大謎を解放
        this.later(() => this.emit("FINAL_PUZZLE_UNLOCKED", { unlocked: true }), 2_500);
      }
    });
  }

  // ---------- 開発用パネルから使う操作 ----------

  /** いまの状態で、スタッフ（または AR）が次に行う操作 */
  nextStep(): MockStep | null {
    const snapshot = this.state.snapshot;
    if (!snapshot) return null;

    if (snapshot.sessionStatus === "WAITING") {
      return { label: "説明を始める（OBSERVATION）", run: () => this.sendStateSync({ ...snapshot, sessionStatus: "ACTIVE" }) };
    }
    switch (snapshot.phase) {
      case "OBSERVATION":
        // Analysis 開始の message は protocol で未決（open-decisions 2.2）。STATE_SYNC で代用する
        return { label: "解析を始める（ANALYSIS）", run: () => this.sendStateSync({ ...snapshot, phase: "ANALYSIS" }) };
      case "ANALYSIS":
        return {
          label: "未知信号を開始",
          run: () => {
            // 本物の Server は AR・LED・音の開始をそろえる時刻を 500ms 先に置く。参加者 Web は待たずに進む
            this.emit("INTERFERENCE_STARTED", { phase: "INTERFERENCE", effectAt: new Date(Date.now() + 500).toISOString() });
            // 本物の Server と同じく、干渉開始の時点で締切を確定して STATE_SYNC で渡す
            const started = this.requireSnapshot();
            const startedAt = Date.now();
            this.sendStateSync({
              ...started,
              interferenceStartedAt: new Date(startedAt).toISOString(),
              interferenceEndsAt: new Date(startedAt + MISSION_DURATION_MS).toISOString(),
            }, { record: false });
            this.resumeTimeLimit();
          },
        };
      case "INTERFERENCE":
        if (!snapshot.finalPuzzleUnlocked) {
          return { label: "中謎を突破させる（AR表示完了）", run: () => this.emit("FINAL_PUZZLE_UNLOCKED", { unlocked: true }) };
        }
        if (!snapshot.coordinatesRevealed) {
          return { label: "大謎を完了させる（AR）", run: () => this.emit("FINAL_PUZZLE_COMPLETION_CONFIRMED", { coordinatesRevealed: true }) };
        }
        return { label: "停止波ボタンを表示", run: () => this.emit("FINAL_TRANSMISSION_STARTED", { phase: "FINAL_TRANSMISSION" }) };
      case "FINAL_TRANSMISSION":
        if (!snapshot.stopWaveEffectStarted) {
          return { label: "停止波の全体演出を開始", run: () => this.startStopWave() };
        }
        return null;
      case "FINISHED":
        return null;
    }
  }

  /** 通信が切れて、再接続で STATE_SYNC から戻るところを試す */
  simulateDisconnect(durationMs = 4_000) {
    const snapshot = this.state.snapshot;
    this.state = { ...this.state, connection: "reconnecting" };
    this.notify();
    this.later(() => {
      this.state = { ...this.state, connection: "open" };
      if (snapshot) this.sendStateSync(this.state.snapshot ?? snapshot);
    }, durationMs);
  }

  reset() {
    this.stop();
    try {
      sessionStorage.removeItem(this.storageKey);
    } catch {
      // 保存できない環境では何もしない
    }
    this.stateVersion = 0;
    this.history = [];
    this.state = { ...initialParticipantState, connection: "open" };
    this.sendStateSync(initialSnapshot(this.teamId), { record: false });
  }

  /** 「一つ前に戻る」で戻る先の段階。戻れないときは null */
  previousStage(): Stage | null {
    const previous = this.history.at(-1);
    return previous ? resolveStage(previous.snapshot) : null;
  }

  /**
   * 一つ前の段階に戻す（開発用）。段階が変わる直前に記録した状態を STATE_SYNC で送り直す。
   * 予約中の処理（停止波の終了など）は取り消す。
   */
  previousStep() {
    const previous = this.history.pop();
    if (!previous?.snapshot) return;
    this.stop();
    // 停止波の演出中・終了後に戻ったときは「演出を開始する前」に戻し、▶ でもう一度流せるようにする
    const snapshot = previous.snapshot.stopWaveEffectStarted
      ? {
          ...previous.snapshot,
          stopWaveEffectStarted: false,
          stopWaveEffectStartedAt: null,
          stopWaveEffectEndsAt: null,
        }
      : previous.snapshot;
    this.state = { ...previous, connection: "open" };
    this.sendStateSync(snapshot, { record: false });
  }

  // ---------- 内部 ----------

  private startStopWave() {
    const now = Date.now();
    this.emit("STOP_WAVE_EFFECT_STARTED", {
      started: true,
      startedAt: new Date(now + STOP_WAVE_LEAD_MS).toISOString(),
      endsAt: new Date(now + STOP_WAVE_LEAD_MS + STOP_WAVE_DURATION_MS).toISOString(),
    });
    this.resumeStopWave();
  }

  /**
   * 制限時間の締切に、全チーム共通で FINAL_TRANSMISSION_STARTED を送る（Server の Durable Object Alarm の代わり）。
   * 大謎が解けていなくても停止波送信画面へ進む。届くまでに開発用パネルで先へ進めていたら何もしない。
   */
  private resumeTimeLimit() {
    const snapshot = this.state.snapshot;
    if (snapshot?.phase !== "INTERFERENCE" || !snapshot.interferenceEndsAt) return;
    const endsAt = snapshot.interferenceEndsAt;
    const wait = Math.max(Date.parse(endsAt) - Date.now(), 0);
    this.later(() => {
      const current = this.state.snapshot;
      if (current?.phase !== "INTERFERENCE" || current.interferenceEndsAt !== endsAt) return;
      this.emit("FINAL_TRANSMISSION_STARTED", { phase: "FINAL_TRANSMISSION" });
    }, wait);
  }

  /** 終了時刻に GAME_CLEARED を送る（Server の Durable Object Alarm の代わり） */
  private resumeStopWave() {
    const snapshot = this.state.snapshot;
    if (!snapshot?.stopWaveEffectEndsAt || snapshot.gameClearedAt) return;
    const endsAt = snapshot.stopWaveEffectEndsAt;
    const wait = Math.max(Date.parse(endsAt) - Date.now(), 0);
    this.later(() => this.emit("GAME_CLEARED", { clearedAt: endsAt }), wait);
  }

  private respond<T>(handle: () => T): Promise<T> {
    return new Promise((resolve, reject) => {
      this.later(() => {
        try {
          resolve(handle());
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  private requireSnapshot(): ParticipantStateSyncPayload {
    if (!this.state.snapshot) throw new Error("STATE_SYNC 前です");
    return this.state.snapshot;
  }

  private sendStateSync(snapshot: ParticipantStateSyncPayload, options?: { record?: boolean }) {
    this.emit("STATE_SYNC", snapshot, options);
  }

  private emit<T extends MessageType>(
    type: T,
    payload: PayloadByType[T],
    { record = true }: { record?: boolean } = {},
  ) {
    this.stateVersion += 1;
    const teamScoped = !["INTERFERENCE_STARTED", "FINAL_TRANSMISSION_STARTED", "STOP_WAVE_EFFECT_STARTED", "GAME_CLEARED"].includes(type);
    const message = {
      protocolVersion: PROTOCOL_VERSION,
      type,
      sessionId: SESSION_ID,
      teamId: teamScoped ? this.teamId : null,
      timestamp: new Date().toISOString(),
      stateVersion: this.stateVersion,
      payload,
    };
    if (!isMessage(message)) {
      console.error("[mock] Schema に合わない message を作りました。モックを直してください:", message);
      return;
    }
    const before = this.state;
    this.state = applyServerMessage(this.state, message as Message);
    // 段階が変わったら、変わる前の状態を「一つ前に戻る」用に残す
    if (record && before.snapshot && resolveStage(before.snapshot) !== resolveStage(this.state.snapshot)) {
      const entry: ParticipantGameState = { ...before, connection: "open" };
      this.history = [...this.history, entry].slice(-HISTORY_LIMIT);
    }
    this.save();
    this.notify();
  }

  private later(run: () => void, wait = LATENCY_MS) {
    const timer = setTimeout(() => {
      this.timers = this.timers.filter((item) => item !== timer);
      run();
    }, wait);
    this.timers.push(timer);
  }

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  private load(): Saved | null {
    try {
      const raw = sessionStorage.getItem(this.storageKey);
      return raw ? (JSON.parse(raw) as Saved) : null;
    } catch {
      return null;
    }
  }

  private save() {
    try {
      const saved: Saved = {
        state: this.state,
        stateVersion: this.stateVersion,
        history: this.history,
      };
      sessionStorage.setItem(this.storageKey, JSON.stringify(saved));
    } catch {
      // 保存できなくても進行は続ける
    }
  }
}

function initialSnapshot(teamId: TeamId): ParticipantStateSyncPayload {
  return {
    role: "PARTICIPANT_WEB",
    sessionStatus: "WAITING",
    phase: "OBSERVATION",
    teamId,
    wavelength: null,
    sensitivity: null,
    interferenceCleared: false,
    finalPuzzleUnlocked: false,
    coordinatesRevealed: false,
    ready: false,
    stopWaveEffectStarted: false,
    stopWaveEffectStartedAt: null,
    stopWaveEffectEndsAt: null,
    gameClearedAt: null,
    result: null,
    afterStoryAvailableUntil: "2027-01-01T00:00:00+09:00",
    interferenceStartedAt: null,
    interferenceEndsAt: null,
    observation: null,
    coordinatesSubmission: null,
  };
}
