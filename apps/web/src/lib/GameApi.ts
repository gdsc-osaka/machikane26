// ============================================================
// ポート：スタッフ画面から外の世界への唯一の出口
//
// 画面はこの interface しか知らない。裏がモックなのか本物の
// Game Server なのかを画面側は意識しない。（アーキテクチャ設計 03）
// ============================================================

import {
  GameSession,
  TeamId,
  Team,
  ObservationPointId,
} from "@machikane/core";

/**
 * 操作がサーバーに拒否されたことを表す例外。
 *
 * ポートの一部としてここに置く。画面は GameApi しか知らないので、拒否の種類も
 * 裏側（WebSocket かモックか）に紐づけない。
 */
export class ProtocolRejection extends Error {
  /**
   * もう一度送れば通る見込みがあるか。
   *
   * null は「サーバーが返さなかったので分からない」。protocol では必須だが、
   * 欠けていても false には倒さない。分からないのに「このまま押しても
   * 通りません」と断言しないため。
   */
  readonly retryable: boolean | null;

  constructor(message: string, retryable: boolean | null) {
    super(message);
    this.name = "ProtocolRejection";
    this.retryable = retryable;
  }
}

export interface GameApi {
  /** セッション状態を丸ごと取得する。差分は扱わない（設計 02） */
  getSnapshot(): Promise<GameSession>;

  /**
   * 状態が変わったら呼ばれる。戻り値で購読を解除する。
   *
   * 購読した直後に必ず1回呼ぶ。画面側が初回の取得だけ別扱いにしなくて済む
   * （React の effect の中で直接 setState しないため）。
   */
  subscribe(listener: () => void): () => void;

  // ---- 通常運用 ----
  /** HardwareHubの配信元を設定してから、待機中のsessionを開始する */
  startGame(): Promise<void>;
  /**
   * チームが参加した。
   *
   * QRは回ごと・チームごとに発行する。参加者が読むと HTTP で join code を
   * 参加者セッションへ交換し、そこで認証が済む（protocol の
   * participant_join_codes）。発行から25分で失効し、使い回しはできない。
   * 1つの回・チームにつき有効なセッションは1つだけ。
   *
   * この操作が残っているのはモックのためで、本物の経路では join code の
   * 交換がその役目を果たす。繋ぐときに整理する。
   */
  joinTeam(teamId: TeamId): Promise<void>;
  startAnalysis(): Promise<void>;
  startInterference(): Promise<void>;
  /**
   * 未知信号の警告からの制限時間を、秒単位で延長（正）・短縮（負）する。
   *
   * 締切は Server が1つだけ持つ。参加者の残り時間、NOVAの18分タイマー、Server の
   * 時間切れが同時に動く。一時停止は無い。干渉中で締切前のときだけ受け付け、短縮で
   * 今より前になると、その場で時間切れとして最終送信へ進む。
   */
  adjustInterferenceDeadline(deltaSec: number): Promise<void>;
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
  /**
   * 押し間違えた段階を1つ前へ戻す。fromPhase は画面で見ている段階で、Server の段階が
   * これと一致するときだけ戻る（二重に押しても2段階戻らない）。
   *
   * 解析 → 観測と、停止波を予約する前の最終送信 → 干渉中だけ。最終送信から戻すと、
   * 制限時間の残りが1分を切っていれば1分に延び、そのあとは全チームREADYでも自動では
   * 停止波ボタンへ切り替わらない。チームの進捗は変わらない。
   */
  rewindPhase(fromPhase: "ANALYSIS" | "FINAL_TRANSMISSION"): Promise<void>;

  // ---- 復旧操作（スタッフのみ。source: "staff-override" として記録される） ----
  /** ARの応答を待たず、Serverで中謎解除と大謎解放を確定する */
  forceClearInterference(teamId: TeamId): Promise<void>;
  /**
   * 大謎の進捗を、完了済みStep数で指定してARへ戻す。
   *
   * 途中Stepはサーバーではなく AR のメモリにあるので、これは状態の書き換えでは
   * なく AR への指示。1=35%、2=65%、3=100%（座標表示）。3を指定したときだけ
   * サーバー側も大謎完了を確定する。ARが未接続なら受け付けない。
   */
  setFinalPuzzleStep(teamId: TeamId, step: 1 | 2 | 3): Promise<void>;
  /** 座標表示済みのteamを、解答値の代理入力なしでREADYにする */
  markTeamReady(teamId: TeamId): Promise<void>;
  updateSettings(
    teamId: TeamId,
    patch: Partial<Pick<Team, "wavelength" | "sensitivity" | "ra" | "dec">>
  ): Promise<void>;
  resetTeam(teamId: TeamId): Promise<void>;
  resetSession(): Promise<void>;

  // ---- 小謎（Phase 1-2）の復旧 ----
  /**
   * 観測結果をスタッフが代理登録・訂正する。同じ観測孔は上書きになる。
   *
   * 送るのは水平角だけ。反応色はAR端末が持っていて、こちらは値を知らない。
   *
   * TODO: 判定結果を返す。小謎はServerが正誤を判定し、不正解だと共有されない
   * （#29 で OBSERVATION_OVERRIDE_REQUESTED_RESULT に correct を足した）。いまは
   * void なので、スタッフには入ったように見えてしまう。#29 がマージされたら
   * 戻り値を判定結果に変え、TeamCard に「不正解でした」を出す。
   */
  submitObservation(input: { pointId: ObservationPointId; yaw: number }): Promise<void>;
}
