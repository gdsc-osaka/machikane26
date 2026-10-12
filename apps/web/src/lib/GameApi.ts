// ============================================================
// ポート：スタッフ画面から外の世界への唯一の出口
//
// 画面はこの interface しか知らない。裏がモックなのか本物の
// Game Server なのかを画面側は意識しない。（アーキテクチャ設計 03）
// ============================================================

import {
  ForceableProgress,
  GameSession,
  TeamId,
  EventType,
  Team,
  ObservationPointId,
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
  startInterference(): Promise<void>;
  /**
   * 参加者の画面を停止波ボタンへ切り替える。
   *
   * 音もLEDもまだ鳴らない。切り替えるだけ。参加者がそのボタンを押しても
   * サーバーへは届かず、参加者の画面の中だけの演出になる。
   */
  requestFinalTransmission(): Promise<void>;
  /**
   * 停止波の全体演出を始める。
   *
   * チームごとではなくセッション全体で1回。開始と終了の時刻をサーバーが決めて
   * 全端末へ配り、各端末がそれを基準に同期する。終了時刻にサーバーがクリアを
   * 確定するので、スタッフが「終了」を押す操作は無い。
   */
  startStopWaveEffect(): Promise<void>;

  // ---- 復旧操作（スタッフのみ。source: "staff-override" として記録される） ----
  /**
   * 進み具合のフラグを直接立て下げする。最後の手段。
   *
   * 本来は謎を解くかAR判定の代理送信で進む。ここは上のどれでも直らない時だけ。
   */
  setTeamProgress(teamId: TeamId, progress: ForceableProgress): Promise<void>;
  /** 中謎の突破をスタッフが代理で成立させる */
  sendArEventOnBehalf(
    teamId: TeamId,
    type: Extract<EventType, "STAR_PATTERN_OBSERVED">
  ): Promise<void>;
  /**
   * 大謎の進捗を、完了済みStep数で指定してARへ戻す。
   *
   * 途中Stepはサーバーではなく AR のメモリにあるので、これは状態の書き換えでは
   * なく AR への指示。1=35%、2=65%、3=100%（座標表示）。3を指定したときだけ
   * サーバー側も大謎完了を確定する。ARが未接続なら受け付けない。
   */
  setFinalPuzzleStep(teamId: TeamId, step: 1 | 2 | 3): Promise<void>;
  /** ARに出た座標を参加者が正しく入力したことにして、READYまで進める */
  acceptCoordinates(teamId: TeamId): Promise<void>;
  updateSettings(
    teamId: TeamId,
    patch: Partial<Pick<Team, "wavelength" | "sync" | "ra" | "dec">>
  ): Promise<void>;
  resetTeam(teamId: TeamId): Promise<void>;
  resetSession(): Promise<void>;

  // ---- 小謎（Phase 1-2）の復旧 ----
  /** 観測結果をスタッフが代理登録・訂正する。同じ観測孔は上書きになる */
  submitObservation(input: {
    pointId: ObservationPointId;
    filter: FilterColor;
    angle: ObservationAngle | null;
  }): Promise<void>;
}
