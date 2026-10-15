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
import { applyServerMessage, initialParticipantState, type ParticipantGameState } from "../state";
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

type Saved = {
  state: ParticipantGameState;
  stateVersion: number;
};

export type MockStep = {
  label: string;
  run: () => void;
};

export class MockParticipantClient implements ParticipantGameClient {
  readonly mode = "mock" as const;

  private state: ParticipantGameState = initialParticipantState;
  private stateVersion = 0;
  private readonly listeners = new Set<() => void>();
  private timers: ReturnType<typeof setTimeout>[] = [];
  private readonly storageKey: string;

  constructor(private readonly teamId: TeamId) {
    this.storageKey = `machikane26:mock-server:${teamId}`;
  }

  // ---------- ParticipantGameClient ----------

  start() {
    const saved = this.load();
    this.stateVersion = saved?.stateVersion ?? 0;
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
      this.resumeStopWave();
    });
  }

  stop() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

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
      this.emit("OBSERVATION_RECORDED", {
        observationId: uuidV7(),
        teamId: this.teamId,
        ...observation,
        submittedAt: new Date().toISOString(),
      });
    });
  }

  submitCoordinates(coordinates: Coordinates) {
    return this.respond(() => {
      const correct =
        coordinates.ra === mockPuzzle.coordinates.ra &&
        coordinates.dec === mockPuzzle.coordinates.dec;
      this.state = { ...this.state, submittedCoordinates: coordinates };
      if (correct) this.emit("TEAM_READY", { ready: true });
      else this.notify();
      return { correct };
    });
  }

  updateInterference(values: InterferenceValues) {
    return this.respond(() => {
      const snapshot = this.requireSnapshot();
      this.sendStateSync({ ...snapshot, wavelength: values.wavelength, sync: values.sync });

      const solved =
        values.wavelength === mockPuzzle.wavelength && values.sync === mockPuzzle.sync;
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
        return { label: "未知信号を開始", run: () => this.emit("INTERFERENCE_STARTED", { phase: "INTERFERENCE" }) };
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
    this.state = { ...initialParticipantState, connection: "open" };
    this.sendStateSync(initialSnapshot(this.teamId));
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

  private sendStateSync(snapshot: ParticipantStateSyncPayload) {
    this.emit("STATE_SYNC", snapshot);
  }

  private emit<T extends MessageType>(type: T, payload: PayloadByType[T]) {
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
    this.state = applyServerMessage(this.state, message as Message);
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
      const saved: Saved = { state: this.state, stateVersion: this.stateVersion };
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
    sync: null,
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
  };
}
