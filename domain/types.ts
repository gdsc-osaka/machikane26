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

export type Difficulty = "EASY" | "NORMAL" | "HARD";

/**
 * チーム個別ステージ（4章参照）
 *
 * 同期キーの廃止により、大謎に正解した時点で自動的に ready まで進む。
 * 参加者がWebへキーを入力する手順が無くなったため、DECODED にあたる
 * 中間状態は持たない。
 * cleared は最終送信が実行された後の状態であり、チーム単独では到達しない。
 */
export type TeamStage =
  | "waiting"
  | "observing"
  | "analysis_revealed"
  | "recovering"
  | "star_pattern_observed"
  | "panel_analysis"
  | "ready"
  | "cleared";

/** 全体フェーズ（探索→暴走→停止） */
export type GlobalPhase = "exploring" | "rampage" | "stopped";

/** フィルターカードの色（AR班の資料に準拠） */
export type FilterColor = "BLUE" | "RED" | "GREEN" | null;

/** 床観測孔ID。命名規則はAR班と共有の固定リスト（config参照） */
export type FloorHoleId = `${TeamId}-1` | `${TeamId}-2`;

export interface Team {
  teamId: TeamId;
  teamName: string;
  difficulty: Difficulty;
  stage: TeamStage;
  /** 現在設定されている波長。AR端末へ同期される */
  wavelength: number | null;
  /** 現在設定されている同期タイミング。AR端末へ同期される */
  sync: number | null;
  /** AR端末がFILTER_CHANGEDで通知してきた現在のフィルター色 */
  filter: FilterColor;
  /** 星状パターンから特定した信号到来方向 */
  directionResult: string | null;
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
  | "READY"
  | "FILTER_CHANGED"
  | "ANALYSIS_STARTED"
  | "UNKNOWN_SIGNAL_RECEIVED"
  | "STAR_PATTERN_OBSERVED"
  | "FINAL_SIGNAL_DECODED"
  | "STOP_SIGNAL_RECEIVED"
  | "SESSION_RESET"
  // 以下はスタッフによる復旧操作。通常の遷移経路ではないことを型で示す
  | "OBSERVATION_SUBMITTED"
  | "OBSERVATION_CLEARED"
  | "STAGE_FORCED"
  | "TEAM_RESET"
  | "SETTINGS_OVERRIDDEN";

/** 観測データの記録（正） */
export interface Observation {
  observationId: string;
  teamId: TeamId;
  holeId: FloorHoleId;
  color: string;
  pattern: string;
  /**
   * 小謎（Phase 1）の登録時点では波長・同期タイミングはまだ登場しないため null。
   * 中謎以降に記録された観測では値が入る。
   */
  wavelength: number | null;
  sync: number | null;
  filter: FilterColor;
  observedAt: string; // ISO timestamp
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
export const FLOOR_HOLE_IDS: FloorHoleId[] = [
  "A-1",
  "A-2",
  "B-1",
  "B-2",
  "C-1",
  "C-2",
  "D-1",
  "D-2",
];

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
}
