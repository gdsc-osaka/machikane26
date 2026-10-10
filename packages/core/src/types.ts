// ============================================================
// データモデル（統合設計書8章 ＋ ミーティングでの見直しを反映）
//
// 見直しポイント：
// - Team.status は stage から導出できるため持たない
// - Team.observationData は Observation テーブルと役割が重複するため持たない
//   （必要な観測データは observations 配列から都度参照する）
// - Team.syncKey / syncKeyObtained は持たない。同期キー自体が廃止されたため
// - Observation に teamId を追加（元の8章の箇条書きに抜けていた）
// - teamId / phase / wavelength / sync / filter / floorHoleId は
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
 * チームの進み具合。
 *
 * protocol は独立したフラグ（interferenceCleared / finalPuzzleUnlocked /
 * coordinatesRevealed / ready）で持っているが、こちらは1本の段階で表す。
 * 大謎は2段階に分かれる。signal_trace はフィルターと角度を合わせて3Stepの
 * 逆探知を進めている期間、coordinates_revealed は3Step完了でARに座標が出て、
 * 参加者がそれをWebへ入力するのを待っている期間。入力が正解するとready。
 */
export type TeamStage =
  | "waiting"
  | "observing"
  | "analysis_revealed"
  | "recovering"
  | "star_pattern_observed"
  | "signal_trace"
  | "coordinates_revealed"
  | "ready"
  | "cleared";

/**
 * 全体フェーズ。
 *
 * 探索 → 暴走 → 停止波ボタン表示 → 停止。最後の2つはスタッフの別々の操作で
 * 進む。final_transmission は参加者の画面が停止波ボタンに切り替わった状態で、
 * この時点では音もLEDも鳴らない。stopped は停止波演出が始まった状態。
 */
export type GlobalPhase = "exploring" | "rampage" | "final_transmission" | "stopped";

/** フィルターカードの色（AR班の資料に準拠） */
/**
 * AR端末で使うフィルター。
 *
 * PURPLE は BLUE と RED を重ねた複合フィルターで、大謎の3段階目で使う。
 * null はフィルターを掛けていない状態。
 */
export type FilterColor = "BLUE" | "RED" | "PURPLE" | null;

/** 床観測孔ID。命名規則はAR班と共有の固定リスト（config参照） */
/**
 * 小謎で観測するときの角度。
 *
 * 2026-10-06 追加。小謎はフィルターと角度の2つを合わせて初めて星の並びが
 * 浮かび上がる。大謎でも同じ「フィルター＋角度」の組み合わせを3段階使うため、
 * ここで覚えたルールが最後まで効く。
 */
export type ObservationAngle = "SHALLOW" | "DIAGONAL" | "OVERHEAD";

/**
 * 床の観測孔。
 *
 * 2026-10-06 に1チーム1孔へ変更。孔とチームが1対1になったので、孔はチームIDで
 * そのまま指せる。孔に別の物理ラベル（床の番号など）が付くなら、ここを変える。
 */
export type FloorHoleId = TeamId;

export interface Team {
  teamId: TeamId;
  teamName: string;
  stage: TeamStage;
  /** 現在設定されている波長。AR端末へ同期される */
  wavelength: number | null;
  /** 現在設定されている同期タイミング。AR端末へ同期される */
  sync: number | null;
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
  phase: GlobalPhase;
  sessionId: string;
  /** Phase 3 のAnalysisをスタッフが実行済みか（二重実行の防止とボタン制御に使う） */
  analysisStarted: boolean;
  /** 「全チームの観測結果共有」用の集約データ（詳細ロジックは要確認事項） */
  sharedObservations: Observation[];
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
  holeId: FloorHoleId;
  /**
   * 小謎（Phase 1）の登録時点では波長・同期タイミングはまだ登場しないため null。
   * 中謎以降に記録された観測では値が入る。
   */
  wavelength: number | null;
  sync: number | null;
  filter: FilterColor;
  /** 観測した角度。未設定は null */
  angle: ObservationAngle | null;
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
  holeId: FloorHoleId;
  /**
   * 星の並びを浮かび上がらせる正しいフィルターと角度。
   *
   * 2026-10-05 の作り直しで模様は全孔共通の星の並び（ケンタウルス座）になり、
   * 孔ごとに違うのはこの2つだけになった。両方合って初めて正解。
   */
  correctFilter: FilterColor;
  correctAngle: ObservationAngle | null;
}

/** チームごとの謎の設定 */
export interface TeamPuzzleConfig {
  teamId: TeamId;
  /** 中謎の正解。4択の具体値が未確定のため暫定で null を許す */
  correctWavelength: number | null;
  correctSync: number | null;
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
export type ClientType = "dummy-site" | "ar" | "esp32" | "windows-pc" | "staff";

export interface ConnectionStatus {
  clientType: ClientType;
  teamId: TeamId | null; // dummy-site/ar/esp32/windows-pcはチーム別、staffはnull
  connected: boolean;
  lastSeen: string; // ISO timestamp
}

/** 床観測孔ID一覧（AR班と共有する固定の命名規則） */
export const FLOOR_HOLE_IDS: FloorHoleId[] = ["A", "B", "C", "D"];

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
