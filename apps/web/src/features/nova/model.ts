import type { Phase, SessionStatus, TeamId } from "@machikane26/ts-contracts";

export const NOVA_CHANNEL_NAME = "machikane:nova:v1";
export const NOVA_LOCAL_PROTOCOL_VERSION = 1 as const;

export const NOVA_CUE_IDS = [
  "Q01_INTRO",
  "Q01_FILTER",
  "Q01_POSITION",
  "Q01_REPORT",
  "Q02_ANALYSIS",
  "Q03_WARNING",
  "Q03_REPAIR",
  "Q04_TRACE",
  "TIME_LEFT_10",
  "TIME_LEFT_05",
  "TIME_LEFT_03",
  "TIME_LEFT_01",
  "Q05_SOURCE",
  "Q05_SEND_GUIDE",
  "Q05_COUNTDOWN",
  "Q05_EFFECT",
  "Q05_SUCCESS",
  "Q06_ENDING",
] as const;

export type NovaCueId = (typeof NOVA_CUE_IDS)[number];

/**
 * 18分タイマーの残り時間のお知らせ（残り10・5・3・1分）。
 * 決まった順に進む台詞ではなく、残り時間が来たときに台詞の合間へ挟む。次の候補（NEXT）にはしない。
 */
export const NOVA_TIME_LEFT_CUE_IDS = [
  "TIME_LEFT_10",
  "TIME_LEFT_05",
  "TIME_LEFT_03",
  "TIME_LEFT_01",
] as const;

export type NovaTimeLeftCueId = (typeof NOVA_TIME_LEFT_CUE_IDS)[number];

export function isTimeLeftCue(cueId: NovaCueId): cueId is NovaTimeLeftCueId {
  return (NOVA_TIME_LEFT_CUE_IDS as readonly string[]).includes(cueId);
}

export const NOVA_IDLE_IDS = [
  "IDLE_NORMAL",
  "IDLE_ALERT",
  "IDLE_POST_EFFECT",
  "IDLE_WAVE_END",
] as const;

export type NovaIdleId = (typeof NOVA_IDLE_IDS)[number];

export const NOVA_AUTO_CUE_IDS = [
  "Q02_ANALYSIS",
  "Q03_WARNING",
  "Q03_REPAIR",
  "Q04_TRACE",
  ...NOVA_TIME_LEFT_CUE_IDS,
  "Q05_SOURCE",
  "Q05_SEND_GUIDE",
  "Q05_SUCCESS",
  "Q06_ENDING",
] as const;

export type NovaAutoAllowedCueId = (typeof NOVA_AUTO_CUE_IDS)[number];

export function createDefaultCueAutoEnabled(): Record<NovaAutoAllowedCueId, boolean> {
  return NOVA_AUTO_CUE_IDS.reduce(
    (acc, id) => {
      acc[id] = true;
      return acc;
    },
    {} as Record<NovaAutoAllowedCueId, boolean>
  );
}

export type NovaObservationStatus = "UNKNOWN" | "UNSUBMITTED" | "INCORRECT" | "CORRECT";

export type NovaTeamSnapshot = {
  teamId: TeamId;
  observationStatus: NovaObservationStatus;
  /** Whether the source actually contained both achievement flags. */
  achievementFlagsKnown?: boolean;
  /** Server-measured time from interference start to reverse-trace acceptance. */
  reverseTraceElapsedMs?: number | null;
  interferenceCleared: boolean;
  finalPuzzleUnlocked: boolean;
  coordinatesRevealed: boolean;
  ready: boolean;
};

export type NovaSnapshot = {
  sessionId: string;
  connectionEpoch: string;
  receivedSeq: number;
  stateVersion: number;
  receivedAt: number;
  sessionStatus: SessionStatus;
  phase: Phase;
  teams: NovaTeamSnapshot[];
  /**
   * QRから入場したチーム。Server が送らない古い版では null。
   *
   * 参加していないチームの状態で自動進行が止まらないようにするために使う。
   * 空配列（誰も入場していない）と null（分からない）を区別する。
   */
  participatingTeamIds: TeamId[] | null;
  /** Serverが確定した最終送信への遷移理由。旧Serverは未送信。 */
  finalTransmissionReason?: "STAFF" | "TIMEOUT" | null;
  stopWaveEffectStarted: boolean;
  stopWaveEffectStartedAt: string | null;
  stopWaveEffectEndsAt: string | null;
  gameClearedAt: string | null;
  /**
   * 未知信号の警告からの制限時間（Serverの正本）。18分タイマーはこの締切とServer時刻から出す。
   * Staffの延長・短縮で終わりだけ動く。干渉開始前・旧Serverは null / 未送信。
   */
  interferenceStartedAt?: string | null;
  interferenceEndsAt?: string | null;
  /** Control's TIME_SYNC estimate, anchored to performance.timeOrigin + performance.now(). Local channel only. */
  serverClock?: { serverTimeMs: number; browserTimeMs: number };
};

export type NovaConditionValue = "TRUE" | "FALSE" | "UNKNOWN";

export type NovaCandidateStatus = "BLOCKED" | "ELIGIBLE" | "EXPIRED" | "CONSUMED";

export type NovaLocalGateKey =
  | "q03WarningOutputConfirmed"
  | "q05TimeLimitRescueConfirmed"
  | "q05SuccessDeviceStableConfirmed"
  | "q05ManualSuccessWithoutServerConfirmed";

export type NovaLocalGates = Record<NovaLocalGateKey, boolean>;

export type NovaCueEvaluation = {
  cueId: NovaCueId;
  condition: NovaConditionValue;
  candidateStatus: NovaCandidateStatus;
  reason: string;
  waitingDetail: string;
  requiresLocalGate: NovaLocalGateKey | null;
  localGateSatisfied: boolean;
  canAutoPlay: boolean;
};

export type NovaMediaState =
  | "SETUP"
  | "IDLE"
  | "PREPARING"
  | "PLAYING"
  | "PAUSED"
  | "BLOCKED"
  | "RECOVERY";

export type NovaAutoHoldReason =
  | "INITIAL_OR_RECONNECTED"
  | "DISCONNECTED"
  | "SYNC_TIMEOUT"
  | "AUTH_EXPIRED"
  | "CONTROLLER_MISSING"
  | "STORAGE_ERROR"
  | "SESSION_SWITCH_PENDING"
  | "MANIFEST_CHANGED";

export type NovaEntryStatus =
  | "RESERVED"
  | "STARTED"
  | "COMPLETED"
  | "SKIPPED"
  | "INTERRUPTED"
  | "FAILED";

export type NovaPlayCause = "MANUAL" | "AUTO" | "REPLAY";

export type NovaRunEntry = {
  cueId: NovaCueId;
  playbackId: string;
  status: NovaEntryStatus;
  cause: NovaPlayCause;
  startedAt: number | null;
  endedAt: number | null;
  lastPositionSec?: number;
  note?: string;
};

export type NovaRun = {
  formatVersion: 1;
  runId: string;
  sessionId: string;
  manifestVersion: string;
  revision: number;
  selectedCueId: NovaCueId | null;
  localShowStartedAt: number | null;
  entries: NovaRunEntry[];
};

export type NovaCueManifestItem = {
  cueId: NovaCueId;
  phaseLabel: string;
  title: string;
  shortSummary: string;
  scriptExcerpt: string;
  filename: string;
  expectedDurationSec: number;
  expectedByteSize?: number;
  sha256?: string;
  afterIdleId: NovaIdleId;
  validPhases: Phase[];
  prerequisiteCueId: NovaCueId | null;
  supportsAutoToggle: boolean;
  requiresStaffConfirmation: NovaLocalGateKey | null;
  sendMarkerMs?: number;
  optionalAsset?: boolean;
};

export type NovaIdleManifestItem = {
  idleId: NovaIdleId;
  title: string;
  filename: string;
  expectedDurationSec?: number;
  expectedByteSize?: number;
  sha256?: string;
};

export type NovaManifest = {
  manifestVersion: string;
  isProductionAsset: boolean;
  description: string;
  combinedQ03WarningAndRepair?: boolean;
  countdownSyncEnabled: boolean;
  cues: NovaCueManifestItem[];
  idles: NovaIdleManifestItem[];
};

export type NovaAssetInspectionItem = {
  key: string;
  filename: string;
  required: boolean;
  found: boolean;
  duplicate: boolean;
  byteSize: number | null;
  sizeMatched: boolean;
  durationSec: number | null;
  durationMatched: boolean;
  decodable: boolean;
  sha256?: string | null;
  shaMatched: boolean;
  error: string | null;
};

export type NovaAssetInspectionReport = {
  manifestVersion: string;
  isProductionAsset: boolean;
  ready: boolean;
  checkedAt: number;
  items: NovaAssetInspectionItem[];
  errors: string[];
};

export type NovaStopWaveSyncState = {
  reservationKey: string | null;
  startedAtMs: number | null;
  endsAtMs: number | null;
  phase: "NONE" | "WAITING" | "ACTIVE" | "ENDED";
  seekOffsetSec: number;
  countdownSuppressedReason: string | null;
};

export type NovaIntentPayload =
  | { kind: "PLAY"; cueId: NovaCueId; interruptCurrent?: boolean; manualWithoutServerConfirm?: boolean }
  | { kind: "PAUSE" }
  | { kind: "RESUME" }
  | { kind: "STOP_TO_IDLE" }
  | { kind: "EMERGENCY_ESC" }
  | { kind: "REPLAY"; cueId: NovaCueId }
  | { kind: "SKIP"; cueId: NovaCueId; reason?: string }
  | { kind: "SELECT_CUE"; cueId: NovaCueId }
  | { kind: "SET_CUE_AUTO"; cueId: NovaAutoAllowedCueId; enabled: boolean }
  | { kind: "SET_MASTER_AUTO"; armed: boolean }
  | { kind: "SET_LOCAL_GATE"; gate: NovaLocalGateKey; confirmed: boolean }
  | { kind: "RECOVER_DECISION"; cueId: NovaCueId; decision: "RESUME_POSITION" | "REPLAY_FROM_START" | "MARK_COMPLETED" }
  | { kind: "SWITCH_SESSION"; sessionId: string; mode: "NEW_RUN" | "RESTORE_EXISTING" }
  | { kind: "CLEAR_BLOCKED" }
  | { kind: "MARK_SHOW_STARTED"; startedAt: number }
  // 18分タイマーを映すか隠すかだけ。残り時間はServerの締切が正本で、延長・短縮はStaff操作でServerへ送る。
  | { kind: "TIMER_CONTROL"; action: "SHOW" | "HIDE" };

export type NovaShutdownTimerState = {
  /** 上映画面に映しているか */
  active: boolean;
  /** 数え進めているか（映していて、止めておらず、残りがある） */
  running: boolean;
  remainingSec: number;
  formatted: string;
  /** Serverの締切（interferenceEndsAt）で数えているか。false はServer未接続時の仮の18分 */
  serverSynced?: boolean;
};

export type NovaCommandEnvelope = {
  commandId: string;
  expectedRevision: number;
  intent: NovaIntentPayload;
};

export type NovaCommandResult = {
  commandId: string;
  accepted: boolean;
  revision: number;
  reason?: string;
  playbackId?: string | null;
};

export type NovaPlayerRuntimeSummary = {
  playerEpoch: string;
  mediaState: NovaMediaState;
  activeCueId: NovaCueId | null;
  activePlaybackId: string | null;
  activeIdleId: NovaIdleId;
  currentTimeSec: number;
  durationSec: number;
  audioUnlocked: boolean;
  assetsReady: boolean;
  blockedReason: string | null;
  recoveryCueId: NovaCueId | null;
  recoveryLastPositionSec: number;
  masterAutoArmed: boolean;
  cueAutoEnabled: Record<NovaAutoAllowedCueId, boolean>;
  autoHoldReasons: NovaAutoHoldReason[];
  localGates: NovaLocalGates;
  nextCandidateCueId: NovaCueId | null;
  evaluations: Record<NovaCueId, NovaCueEvaluation>;
  stopWaveSync: NovaStopWaveSyncState;
  run: NovaRun;
  snapshot: NovaSnapshot | null;
  localControlOverride: boolean;
  pendingRemoteAttachControllerId: string | null;
  shutdownTimer?: NovaShutdownTimerState;
  live3dReady?: boolean;
};
