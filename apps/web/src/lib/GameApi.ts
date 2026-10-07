// ============================================================
// ポート：スタッフ画面から外の世界への唯一の出口
//
// 画面はこの interface しか知らない。裏がモックなのか本物の
// Game Server なのかを画面側は意識しない。（アーキテクチャ設計 03）
// ============================================================

import {
  GameSession,
  TeamId,
  TeamStage,
  Difficulty,
  EventType,
  Team,
  FloorHoleId,
  FilterColor,
  ObservationAngle,
} from "@machikane/core";

export interface GameApi {
  /** セッション状態を丸ごと取得する。差分は扱わない（設計 02） */
  getSnapshot(): Promise<GameSession>;

  /** 状態が変わったら呼ばれる。戻り値で購読を解除する */
  subscribe(listener: () => void): () => void;

  // ---- 通常運用 ----
  /**
   * チームが参加した。
   *
   * 参加者WebがQRから開かれた「その瞬間」に呼ぶ。開始ボタンなどは挟まない
   * （2026-09-27 決定）。案内より先にQRを読まれると説明中に観測中へ変わるが、
   * Analysis は4地点揃うまで実行できないため実害はない。
   *
   * QRコードは作業スペースに固定で貼るため teamId しか持てない。
   * どのセッションかはサーバーが現在のものを当てるので、引数は teamId だけでよい。
   * 同じチームで何度呼ばれても2回目以降は何も起きないので、再読み込みや
   * 複数端末で開かれても問題ない。
   */
  joinTeam(teamId: TeamId): Promise<void>;
  startAnalysis(): Promise<void>;
  triggerRampage(): Promise<void>;
  transmitStopSignal(): Promise<void>;
  setDifficulty(teamId: TeamId, difficulty: Difficulty): Promise<void>;

  // ---- 復旧操作（スタッフのみ。source: "staff-override" として記録される） ----
  forceStage(teamId: TeamId, stage: TeamStage): Promise<void>;
  sendArEventOnBehalf(
    teamId: TeamId,
    type: Extract<EventType, "STAR_PATTERN_OBSERVED" | "FINAL_SIGNAL_DECODED">
  ): Promise<void>;
  updateSettings(
    teamId: TeamId,
    patch: Partial<Pick<Team, "wavelength" | "sync" | "filter">>
  ): Promise<void>;
  resendHardwareEvent(type: EventType, teamId: TeamId | null): Promise<void>;
  resetTeam(teamId: TeamId): Promise<void>;
  resetSession(): Promise<void>;

  // ---- 小謎（Phase 1-2）の復旧 ----
  /** 観測結果をスタッフが代理登録・訂正する。同じ観測孔は上書きになる */
  submitObservation(input: {
    holeId: FloorHoleId;
    filter: FilterColor;
    angle: ObservationAngle | null;
  }): Promise<void>;
  /** 誤登録を取り消す */
  clearObservation(holeId: FloorHoleId): Promise<void>;
  /** AR側のフィルター認識が通らない場合に、現在のフィルターを直接設定する */
  setFilter(teamId: TeamId, filter: FilterColor): Promise<void>;
}
