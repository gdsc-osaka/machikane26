// ============================================================
// データモデル（統合設計書8章 ＋ ミーティングでの見直しを反映）
//
// 見直しポイント：
// - Team.status は stage から導出できるため持たない
// - Team.observationData は Observation テーブルと役割が重複するため持たない
//   （必要な観測データは observations 配列から都度参照する）
// - Observation に teamId を追加（元の8章の箇条書きに抜けていた）
// - teamId / phase / wavelength / sensitivity / filter / pointId は
//   AR班・ハードウェア班と共有する「外部固定語彙」なので名前を変えない
// ============================================================

/** チームID。AR端末・ハードウェア・QRコードすべてで共通のteamId */
export type TeamId = "A" | "B" | "C" | "D";

/**
 * チーム個別ステージ（4章参照）
 *
 * 同期キーの廃止により、大謎に正解した時点で自動的に ready まで進む。
 * 参加者がWebへキーを入力する手順が無くなったため、DECODED にあたる
 * 中間状態は持たない。
 * cleared は最終送信が実行された後の状態であり、チーム単独では到達しない。
 */
/**
 * チームの結果。protocol の team_states.result に合わせてある。
 *
 * 終わり方は全チーム共通にすると決めたので、画面では区別しない。
 * サーバーが記録として持つぶんだけ受ける。
 */
export type TeamResult = "CLEARED" | "NOT_CLEARED" | null;

/**
 * セッション全体のフェーズ。protocol の common.schema.json に合わせてある。
 *
 * OBSERVATION        小謎。観測データを集めている
 * ANALYSIS           解析結果を出した後
 * INTERFERENCE       未知信号が発生し、中謎・大謎を解いている
 * FINAL_TRANSMISSION 参加者の画面が停止波ボタンに切り替わった。まだ音は鳴らない
 * FINISHED           停止波演出が始まり、ゲームが終わった
 *
 * ANALYSIS が独立したフェーズなので、実行済みかどうかのフラグは持たない。
 */
export type GlobalPhase =
  | "OBSERVATION"
  | "ANALYSIS"
  | "INTERFERENCE"
  | "FINAL_TRANSMISSION"
  | "FINISHED";

/**
 * AR端末で使うフィルター。
 *
 * 物理のフィルターカードは赤・青・緑・黄の4種類。紫はカードが無く、赤と青を
 * 重ねて作る（大謎のStep 3で使う）。null はフィルターを掛けていない状態。
 */
export type FilterColor = "BLUE" | "RED" | "GREEN" | "YELLOW" | "PURPLE" | null;

/** 物理カードとして存在する色。紫はこれに含まれない */
export const PHYSICAL_FILTERS: FilterColor[] = ["RED", "BLUE", "GREEN", "YELLOW"];

/** 床観測孔ID。命名規則はAR班と共有の固定リスト（config参照） */
/*
 * 小謎で参加者が入力するのは水平角（Yaw）。0〜360の整数。
 *
 * 2026-10-24 に確定した。以前は3択（浅い角度・斜め・真上）だったが、観測装置が
 * 表示する実測値をそのまま入れる形になった。
 *
 * 正解の値はここに置かない。D1 の正解設定（database-design 4.4）にだけ置き、
 * Serverが判定する。テーブル名は全チーム共通のテーブルへ移す途中なので書かない。
 * クライアント定数に書くと公開JSへ焼き込まれ、参加者が開発者ツールで読めて
 * しまう。画面に出す分は TeamPuzzleConfig.correctObservationYaw として
 * Serverから受け取る。
 */

/**
 * 中謎で選ぶ波長（nm）。2026-10-16 に4択で確定。
 */
export type Wavelength = 450 | 420 | 590 | 640;

export const WAVELENGTHS: Wavelength[] = [450, 420, 590, 640];

/**
 * 中謎で選ぶ感度。2026-10-16 に同期タイミングから差し替わった。
 *
 * 値は protocol の sensitivityValue と同じ綴りにする。画面に出す文字列でもあるので
 * 表示用の対応表は持たない。大文字だけの綴りで送ると Schema 検証で弾かれる。
 */
export type Sensitivity = "Low" | "Mid" | "High" | "Max";

export const SENSITIVITIES: Sensitivity[] = ["Low", "Mid", "High", "Max"];

/**
 * 観測地点のID。protocol の pointId と同じ扱い。
 *
 * 向こうは `^[A-Za-z0-9_-]+$` の自由な文字列で、チームとの対応は持たない。
 * こちらも値を決め打ちにせず、どのチームの地点かは ObservationPointConfig の
 * teamId から引く。地点に物理的なラベル（床の番号など）が付いても、型を
 * 変えずに済む。
 */
export type ObservationPointId = string;

export interface Team {
  teamId: TeamId;
  teamName: string;
  /**
   * 進み具合。protocol の STATE_SYNC が返す4つのフラグをそのまま持つ。
   *
   * 1本の段階で持つと、中謎をクリアしてからARがノイズ除去を出し終えるまでの
   * ような「片方だけ立っている」状態を表せない。protocol がフラグで持つので
   * こちらも合わせる。表示用の呼び名は rules.ts の teamProgress で導く。
   */
  interferenceCleared: boolean;
  finalPuzzleUnlocked: boolean;
  coordinatesRevealed: boolean;
  ready: boolean;
  result: TeamResult;
  /** 中謎で選んだ波長。AR端末へ同期される */
  wavelength: Wavelength | null;
  /** 中謎で選んだ感度。AR端末へ同期される */
  sensitivity: Sensitivity | null;
  /**
   * 大謎で参加者が入力する座標。停止波の送信先になる。
   *
   * ARが逆探知の完了時に表示した赤経・赤緯を参加者がWebへ入れる。
   * protocol の COORDINATES_SUBMITTED と同じ名前にしてある。未入力は null。
   */
  ra: number | null;
  dec: number | null;
  updatedAt: string; // ISO timestamp
}

export interface GlobalState {
  /** Serverが管理するこのsession全体の開始・終了状態 */
  sessionStatus: "WAITING" | "ACTIVE" | "FINISHED";
  phase: GlobalPhase;
  sessionId: string;
  /**
   * 「全チームの観測結果共有」用の集約データ。
   *
   * 分からないときは null。空配列は「0件だと分かっている」の意味で、別物。
   * Staff向けの STATE_SYNC がチームごとの最後の観測を持つようになったので、
   * 本物に繋いだときもここは埋まる。まだ誰も入力していなければ空配列になり、
   * これは「分からない」ではなく「0件」として正しい。
   */
  sharedObservations: Observation[] | null;
  /**
   * 未知信号の警告からの制限時間。数え始めと、切れる時刻（ISO）。
   *
   * 正本は Server の interferenceEndsAt。参加者の残り時間・NOVAの18分タイマー・
   * Server の時間切れがすべてこれを読む。スタッフの延長・短縮で終わりだけ動き、
   * 数え始めは動かない。干渉開始前や、旧Serverで分からないときは null。
   */
  interferenceStartedAt: string | null;
  interferenceEndsAt: string | null;
  /**
   * 停止波の開始時刻（ISO）。予約した時点で決まる。予約前や、旧Serverで分からないときは null。
   * 予約したあとは最終送信を干渉中へ戻せない（音・LED・ARの演出が決まっているため）。
   */
  stopWaveEffectStartedAt: string | null;
}

/** 何が起きたかを全部記録する追記専用ログ */
export interface GameEvent {
  eventId: string;
  sessionId: string;
  teamId: TeamId | null; // 全体イベント（UNKNOWN_SIGNAL_RECEIVED等）はnull
  type: EventType;
  payload: Record<string, unknown>;
  timestamp: string; // ISO timestamp
}

export type EventType =
  | "TEAM_JOINED"
  | "READY"
  | "ANALYSIS_STARTED"
  | "UNKNOWN_SIGNAL_RECEIVED"
  | "STAR_PATTERN_OBSERVED"
  | "FINAL_SIGNAL_DECODED"
  | "FINAL_PUZZLE_STEP_SET"
  | "FINAL_PUZZLE_COMPLETION_CONFIRMED"
  | "FINAL_TRANSMISSION_STARTED"
  | "STOP_SIGNAL_RECEIVED"
  | "SESSION_RESET"
  // 以下はスタッフによる復旧操作。通常の遷移経路ではないことを型で示す
  | "OBSERVATION_SUBMITTED"
  | "STAGE_FORCED"
  | "TEAM_RESET"
  | "SETTINGS_OVERRIDDEN";

/** 観測データの記録（正） */
export interface Observation {
  observationId: string;
  teamId: TeamId;
  pointId: ObservationPointId;
  /**
   * 小謎の登録時点では波長・感度はまだ登場しないため null。
   * 中謎以降に記録された観測では値が入る。
   */
  wavelength: Wavelength | null;
  sensitivity: Sensitivity | null;
  filter: FilterColor;
  /** 参加者が入力した水平角（0〜360）。未入力は null */
  yaw: number | null;
  /**
   * Serverの判定結果。分からないときは null。
   *
   * 保存されたことと正解したことは別。不正解でも観測は保存される。
   */
  correct: boolean | null;
  observedAt: string; // ISO timestamp
}

// ============================================================
// 正解データ
//
// 謎の答えはセッションをまたいで変わらないので、GameSession とは別に
// 設定として持つ。スタッフ画面はこれを参照して、詰まったチームへの
// ヒント出しや代理入力の正誤判断を行う。
// ============================================================

/**
 * 観測孔ごとの正解（小謎）。
 *
 * 孔に対して固定。1チーム1孔なので、1チームにつき1件が対応する。
 */
export interface ObservationPointConfig {
  pointId: ObservationPointId;
  /** この地点を担当するチーム。protocol の pointId は対応を持たないのでここで持つ */
  teamId: TeamId;
  /**
   * 反応色に対応するフィルター。AR端末の表示切り替えに使う。
   *
   * 色の認識はAR端末の中で完結し、サーバーへは送られない。
   *
   * 小謎の正誤はServerが水平角（yaw）で判定する（2026-10-25 に判定する方針へ変更）。
   * なのでこれは「正解」ではなく、ARが何を見せるかの設定。DB設計の
   * observation_point_configs にも「ゲーム進行の最終正誤判定の正本ではない」
   * と書かれている。判定の正本は team_puzzle_configs.correct_observation_yaw。
   */
  correctFilter: FilterColor;
}

/*
 * 大謎の3Stepの条件（filter・水平角・仰角）はここに置かない。
 *
 * 正本はARアプリの FinalPuzzleConfig.defaultSteps で、D1・DO Storageにも
 * 保存しない設計（database-design 6.3）。Webのクライアント定数に書くと公開JSへ
 * 焼き込まれ、参加者が開発者ツールで読めてしまう。スタッフへは当日紙で渡す。
 *
 * 以前ここに持っていた値はARの値とずれていた（Web: 青90°/45°・赤135°/45°・
 * 紫210°/45°、AR: 青0°/35°・赤60°/40°・紫-60°/50°）。二重に持つとこうなるので
 * 増やさない。
 */

/** チームごとの謎の設定 */
export interface TeamPuzzleConfig {
  teamId: TeamId;
  /** 中謎の正解。値はServerだけが持つ（database-design 4.4）。クライアントにはダミーを置く */
  correctWavelength: Wavelength;
  correctSensitivity: Sensitivity;
  /**
   * 小謎の正解の水平角（0〜360）。全チーム共通だが、値はServerだけが持つ。
   * STATE_SYNC で届くまでは null。
   */
  correctObservationYaw: number | null;
  /** 大謎で入力させる赤経・赤緯の正解。具体値が未確定のため null を許す */
  correctRa: number | null;
  correctDec: number | null;
}

/** 謎の正解一式 */
export interface PuzzleConfig {
  points: ObservationPointConfig[];
  teams: TeamPuzzleConfig[];
}

/** クライアントの接続状態（監視系画面用） */
/**
 * 接続してくるクライアントの種類。protocol の role に合わせてある。
 *
 * hardware は音とLEDをまとめた共通の演出端末で、チームへは割り当てない。
 * 「Hardwareはsession非依存の共通演出端末として扱う」（protocol-design）。
 * チームごとの演出も、この1接続が回数ぶん鳴らす形になる。
 */
export type ClientType = "PARTICIPANT_WEB" | "STAFF_WEB" | "AR" | "HARDWARE";

export interface ConnectionStatus {
  clientType: ClientType;
  teamId: TeamId | null; // PARTICIPANT_WEB と AR はチーム別。STAFF_WEB と HARDWARE は null
  /**
   * STAFF_WEB のときだけ、どちらの画面か。
   *
   * 当日は進行担当と復旧担当が別の端末を持つので、一覧で見分けられないと
   * 「片方が落ちている」ことに気づけない。protocol の role は STAFF_WEB の
   * 1つきりでこの区別を持たないため、Web側から知らせる必要がある。
   * どう知らせるかは未決。
   */
  staffScreen?: "progress" | "recovery";
  connected: boolean;
  lastSeen: string; // ISO timestamp
}

/** 床観測孔ID一覧（AR班と共有する固定の命名規則） */
/**
 * 観測地点の一覧。
 *
 * 1チーム1地点なので4つ。値はチームIDと同じにしてあるが、型は文字列なので
 * 物理ラベルに変えたくなったらここと設定を差し替えるだけでよい。
 */
export const OBSERVATION_POINT_IDS: ObservationPointId[] = ["A", "B", "C", "D"];

export const TEAM_IDS: TeamId[] = ["A", "B", "C", "D"];

/**
 * クライアントへ丸ごと配信されるセッション状態のスナップショット。
 *
 * サーバーは状態が変わるたびにこれを全体配信し、クライアントは
 * 差分を組み立てず丸ごと描き替える（アーキテクチャ設計 02）。
 */
export interface GameSession {
  global: GlobalState;
  teams: Team[];
  events: GameEvent[];
  connections: ConnectionStatus[];
  /** 正解データ。スタッフのヒント出しと代理入力の正誤判断に使う */
  puzzle: PuzzleConfig;
}
