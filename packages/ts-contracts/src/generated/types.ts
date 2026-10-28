// このファイルは自動生成。直接編集しない。
// 元: packages/protocol/schemas/*.schema.json
// 再生成: npm run generate --workspace @machikane26/ts-contracts

/* eslint-disable */

// ---------- common.schema.json ----------

export type RequestId = string;

export type Id = string;

export type TeamId = "A" | "B" | "C" | "D";

export type Timestamp = string;

export type Phase = "OBSERVATION" | "ANALYSIS" | "INTERFERENCE" | "FINAL_TRANSMISSION" | "FINISHED";

export type SessionStatus = "WAITING" | "ACTIVE" | "FINISHED";

export type TeamResult = "CLEARED" | "NOT_CLEARED" | null;

export type ClientRole = "PARTICIPANT_WEB" | "STAFF_WEB" | "AR" | "HARDWARE";

export type DeviceRole = "AR" | "HARDWARE";

/** 中謎の波長。単位はnm。未選択時はnull。 */
export type WavelengthValue = 450 | 420 | 590 | 640 | null;

/** 中謎の感度。未選択時はnull。 */
export type SensitivityValue = "Low" | "Mid" | "High" | "Max" | null;

export type Coordinates = {
  /** 赤経。度単位の整数。 */
  ra: number;
  /** 赤緯。符号付きの度単位の整数。 */
  dec: number;
};

/** 観測装置が表示する水平角。度。 */
export type Yaw = number;

export type NullableCoordinates = Coordinates | null;

export type NullableTimestamp = Timestamp | null;

export type EmptyPayload = Record<string, never>;

// ---------- connection.schema.json ----------

export type ClientHelloPayload = {
  role: DeviceRole;
  clientId: Id;
  clientVersion: string;
  deviceToken: string;
};

export type ClientHelloResultPayload = {
  accepted: true;
  role: DeviceRole;
  clientId: Id;
  assignedSessionId: Id | null;
  assignedTeamId: TeamId | null;
};

export type ErrorPayload = {
  code: "INVALID_JSON" | "INVALID_MESSAGE" | "UNSUPPORTED_VERSION" | "UNKNOWN_TYPE" | "UNAUTHENTICATED" | "FORBIDDEN" | "SESSION_NOT_FOUND" | "TEAM_NOT_FOUND" | "INVALID_STATE" | "CONFLICT" | "INTERNAL_ERROR";
  message: string;
  retryable: boolean;
  details?: {
    field?: string;
    retryAfterMs?: number;
  };
};

export type StateSyncPayload = ParticipantStateSyncPayload | StaffStateSyncPayload | AssignedArStateSyncPayload | UnassignedArStateSyncPayload | HardwareStateSyncPayload;

export type ParticipantStateSyncPayload = {
  role: "PARTICIPANT_WEB";
  sessionStatus: SessionStatus;
  phase: Phase;
  teamId: TeamId;
  wavelength: WavelengthValue;
  sensitivity: SensitivityValue;
  interferenceCleared: boolean;
  finalPuzzleUnlocked: boolean;
  coordinatesRevealed: boolean;
  ready: boolean;
  stopWaveEffectStarted: boolean;
  stopWaveEffectStartedAt: NullableTimestamp;
  stopWaveEffectEndsAt: NullableTimestamp;
  gameClearedAt: NullableTimestamp;
  result: TeamResult;
  afterStoryAvailableUntil: Timestamp;
  /** 未知信号の警告からの制限時間が切れる時刻（Serverが干渉開始時に確定）。干渉開始前はnull。 */
  interferenceEndsAt: NullableTimestamp;
  /** このteamが最後に送った小謎の観測と、その正誤。未送信はnull。他teamの観測は含めない。 */
  observation: {
    yaw: Yaw;
    correct: boolean;
  } | null;
  /** このteamが最後に送った座標と、RA・DECそれぞれの正誤。未送信はnull。正解の値は含めない。 */
  coordinatesSubmission: {
    coordinates: Coordinates;
    raCorrect: boolean;
    decCorrect: boolean;
  } | null;
};

export type StaffStateSyncPayload = {
  role: "STAFF_WEB";
  sessionStatus: SessionStatus;
  phase: Phase;
  teams: Array<StaffTeamState>;
  stopWaveEffectStarted: boolean;
  stopWaveEffectStartedAt: NullableTimestamp;
  stopWaveEffectEndsAt: NullableTimestamp;
  gameClearedAt: NullableTimestamp;
};

export type AssignedArStateSyncPayload = {
  role: "AR";
  assigned: true;
  phase: Phase;
  interferenceCleared: boolean;
  finalPuzzleUnlocked: boolean;
  coordinatesRevealed: boolean;
  stopWaveEffectStarted: boolean;
  stopWaveEffectStartedAt: NullableTimestamp;
  stopWaveEffectEndsAt: NullableTimestamp;
  gameClearedAt: NullableTimestamp;
};

export type UnassignedArStateSyncPayload = {
  role: "AR";
  assigned: false;
  phase: null;
  interferenceCleared: null;
  finalPuzzleUnlocked: null;
  coordinatesRevealed: null;
  stopWaveEffectStarted: null;
  stopWaveEffectStartedAt: null;
  stopWaveEffectEndsAt: null;
  gameClearedAt: null;
};

export type HardwareStateSyncPayload = {
  role: "HARDWARE";
  /** 継続中の演出だけを含む。具体的なeffect schemaは未決。 */
  activeEffects: Array<Record<string, unknown>>;
};

export type StaffTeamState = {
  teamId: TeamId;
  wavelength: WavelengthValue;
  sensitivity: SensitivityValue;
  interferenceCleared: boolean;
  finalPuzzleUnlocked: boolean;
  coordinatesRevealed: boolean;
  ready: boolean;
  result: TeamResult;
};

// ---------- observation.schema.json ----------

/** 参加者が観測結果を確定したときに送る。入力するのは水平角だけで、反応色はAR端末が扱う。 */
export type ObservationSubmittedPayload = {
  pointId: Id;
  yaw: Yaw;
};

/** correct は小謎の正解の角度と一致したか。正解の値そのものは返さない。 */
export type ObservationSubmittedResultPayload = {
  ok: true;
  observationId: Id;
  submittedAt: Timestamp;
  correct: boolean;
};

// ---------- interference.schema.json ----------

export type InterferenceStartResultPayload = {
  ok: true;
  phase: "INTERFERENCE";
};

export type InterferenceStartedPayload = {
  phase: "INTERFERENCE";
};

/** Participant Webで選んだ中謎のwavelength・sensitivity（感度）。両方そろったときだけ送る。 */
export type InterferenceSettingsSubmittedPayload = {
  wavelength: 450 | 420 | 590 | 640;
  sensitivity: "Low" | "Mid" | "High" | "Max";
};

/** 保存した値と、両方正解して干渉を解除したか。正解の値そのものは返さない。 */
export type InterferenceSettingsSubmittedResultPayload = {
  ok: true;
  wavelength: 450 | 420 | 590 | 640;
  sensitivity: "Low" | "Mid" | "High" | "Max";
  interferenceCleared: boolean;
};

export type InterferenceClearedPayload = {
  cleared: true;
};

export type InterferenceRemovalPresentedResultPayload = {
  ok: true;
  finalPuzzleUnlocked: true;
};

export type FinalPuzzleUnlockedPayload = {
  unlocked: true;
};

/** session内の共有Hardwareで、完了したteamの成功音を1回鳴らす通知。 */
export type InterferenceCompletedPayload = {
  completed: true;
  effectType: "SUCCESS_SOUND";
};

/** session内の全team完了後、共有Hardwareの全体LEDを暗くする通知。 */
export type InterferenceAllTeamsCompletedPayload = {
  completed: true;
  effectType: "DIM_LIGHT";
};

// ---------- final-puzzle.schema.json ----------

export type FinalPuzzleEmptyPayload = Record<string, never>;

export type FinalPuzzleCompletedResultPayload = {
  accepted: true;
};

export type FinalPuzzleCompletionConfirmedPayload = {
  coordinatesRevealed: true;
};

/** targetStepは完了済みStep数。1＝35%、2＝65%、3＝100%。接続中の対象ARへ一度だけ適用する。 */
export type FinalPuzzleStepOverridePayload = {
  teamId: TeamId;
  targetStep: number;
};

export type FinalPuzzleStepOverrideResultPayload = {
  ok: true;
  teamId: TeamId;
  targetStep: number;
};

/** stepは完了済みStep数。overrideRequestIdは元Staff requestのIDで、ARは同じ指示を一度だけ適用する。 */
export type FinalPuzzleStepSetPayload = {
  overrideRequestId: RequestId;
  step: number;
} | {
  overrideRequestId: RequestId;
  step: 3;
};

export type CoordinatesSubmittedPayload = {
  coordinates: Coordinates;
};

export type CoordinatesResultPayload = {
  /** RA・DECの両方が正解のときtrue。 */
  correct: boolean;
  /** 送られたRAが正解か。合っている側をParticipant Webで確定表示するために返す。 */
  raCorrect: boolean;
  /** 送られたDECが正解か。合っている側をParticipant Webで確定表示するために返す。 */
  decCorrect: boolean;
};

export type TeamReadyPayload = {
  ready: true;
};

// ---------- final-transmission.schema.json ----------

export type FinalTransmissionResultPayload = {
  ok: true;
  phase: "FINAL_TRANSMISSION";
};

/** FINAL_TRANSMISSION開始通知payload。同じsessionの全Participant Web、Staff Web、および割り当て済みの全ARへ配信される（Hardwareには配信しない）。Participant Webは停止波送信ボタンを表示し、ARはphaseを反映して停止波演出の待機・準備へ移行する。この時点では停止波演出は開始せず、実際の同時再生は後続のSTOP_WAVE_EFFECT_STARTEDのstartedAt/endsAtに従う。 */
export type FinalTransmissionStartedPayload = {
  phase: "FINAL_TRANSMISSION";
};

export type StopWaveEffectPayload = {
  started: true;
  startedAt: Timestamp;
  endsAt: Timestamp;
};

export type StopWaveEffectResultPayload = {
  ok: true;
  started: true;
  startedAt: Timestamp;
  endsAt: Timestamp;
};

export type GameClearedPayload = {
  clearedAt: Timestamp;
};

// ---------- participant-join.schema.json ----------

/** QRを発行するteam。Envelopeの teamId はStaff発のためnull。 */
export type ParticipantJoinQrRequestedPayload = {
  teamId: TeamId;
};

/** Serverがjoin codeを発行し、対象ARへ配信したこと。ARの表示完了は保証しない。join code・参加URLはStaffへ返さない。 */
export type ParticipantJoinQrRequestedResultPayload = {
  ok: true;
  teamId: TeamId;
  expiresAt: Timestamp;
};

/** ARがQRコードにして表示する参加URL。joinUrlは1回だけ使え、expiresAtで失効する。issueRequestIdは元Staff requestのIDで、ARは新しい指示を受けたら前のQRを置き換える。 */
export type ParticipantJoinQrSetPayload = {
  issueRequestId: RequestId;
  /** Participant Webの参加登録URL（例: https://machi26.gdgoc-osaka.jp/join?code=...）。中身を解釈せず、そのままQRコードにする。 */
  joinUrl: string;
  expiresAt: Timestamp;
};

// ---------- device-control.schema.json ----------

/** 端末ごとの割当世代。新しい割当だけで増加し、同じ操作の再送では変えない。 */
export type AssignmentVersion = number;

export type ArSessionAssignmentSetPayload = {
  switchId: Id;
  assignmentVersion: AssignmentVersion;
  sessionId: Id;
  teamId: TeamId;
};

export type ArSessionSwitchStatusPayload = ArSessionSwitchConnectedPayload | ArSessionSwitchReadyPayload | ArSessionSwitchFailedPayload;

export type ArSessionSwitchConnectedPayload = {
  switchId: Id;
  assignmentVersion: AssignmentVersion;
  status: "CONNECTED";
  issueRequestId: null;
};

export type ArSessionSwitchReadyPayload = {
  switchId: Id;
  assignmentVersion: AssignmentVersion;
  status: "READY";
  issueRequestId: RequestId;
};

export type ArSessionSwitchFailedPayload = ArSessionSwitchConnectionFailedPayload | ArSessionSwitchQrFailedPayload | ArSessionSwitchQrUnavailablePayload;

export type ArSessionSwitchConnectionFailedPayload = {
  switchId: Id;
  assignmentVersion: AssignmentVersion;
  status: "FAILED";
  issueRequestId: null;
  errorCode: "GAME_CONNECTION_FAILED" | "GAME_AUTHENTICATION_FAILED" | "ASSIGNMENT_MISMATCH" | "STATE_SYNC_TIMEOUT";
  retryable: boolean;
};

export type ArSessionSwitchQrFailedPayload = {
  switchId: Id;
  assignmentVersion: AssignmentVersion;
  status: "FAILED";
  issueRequestId: RequestId;
  errorCode: "QR_RENDER_FAILED" | "QR_EXPIRED";
  retryable: boolean;
};

export type ArSessionSwitchQrUnavailablePayload = {
  switchId: Id;
  assignmentVersion: AssignmentVersion;
  status: "FAILED";
  issueRequestId: RequestId | null;
  errorCode: "QR_UNAVAILABLE";
  retryable: boolean;
};

export type ArSessionSwitchStatusResultPayload = {
  ok: true;
  switchId: Id;
  assignmentVersion: AssignmentVersion;
};

// ---------- message type と payload の対応 ----------

export const PROTOCOL_VERSION = "0.1";

export const MESSAGE_TYPES = [
  "CLIENT_HELLO",
  "CLIENT_HELLO_RESULT",
  "ERROR",
  "STATE_SYNC_REQUESTED",
  "STATE_SYNC",
  "OBSERVATION_SUBMITTED",
  "OBSERVATION_SUBMITTED_RESULT",
  "INTERFERENCE_START_REQUESTED",
  "INTERFERENCE_START_REQUESTED_RESULT",
  "INTERFERENCE_STARTED",
  "INTERFERENCE_SETTINGS_SUBMITTED",
  "INTERFERENCE_SETTINGS_SUBMITTED_RESULT",
  "INTERFERENCE_CLEARED",
  "INTERFERENCE_REMOVAL_PRESENTED",
  "INTERFERENCE_REMOVAL_PRESENTED_RESULT",
  "INTERFERENCE_COMPLETED",
  "INTERFERENCE_ALL_TEAMS_COMPLETED",
  "FINAL_PUZZLE_UNLOCKED",
  "FINAL_PUZZLE_COMPLETED",
  "FINAL_PUZZLE_COMPLETED_RESULT",
  "FINAL_PUZZLE_COMPLETION_CONFIRMED",
  "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED",
  "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT",
  "FINAL_PUZZLE_STEP_SET",
  "COORDINATES_SUBMITTED",
  "COORDINATES_SUBMITTED_RESULT",
  "TEAM_READY",
  "FINAL_TRANSMISSION_REQUESTED",
  "FINAL_TRANSMISSION_REQUESTED_RESULT",
  "FINAL_TRANSMISSION_STARTED",
  "STOP_WAVE_EFFECT_REQUESTED",
  "STOP_WAVE_EFFECT_REQUESTED_RESULT",
  "STOP_WAVE_EFFECT_STARTED",
  "GAME_CLEARED",
  "PARTICIPANT_JOIN_QR_REQUESTED",
  "PARTICIPANT_JOIN_QR_REQUESTED_RESULT",
  "PARTICIPANT_JOIN_QR_SET",
  "AR_SESSION_ASSIGNMENT_SET",
  "AR_SESSION_SWITCH_STATUS",
  "AR_SESSION_SWITCH_STATUS_RESULT",
] as const;

export type MessageType = (typeof MESSAGE_TYPES)[number];

export interface PayloadByType {
  CLIENT_HELLO: ClientHelloPayload;
  CLIENT_HELLO_RESULT: ClientHelloResultPayload;
  ERROR: ErrorPayload;
  STATE_SYNC_REQUESTED: EmptyPayload;
  STATE_SYNC: StateSyncPayload;
  OBSERVATION_SUBMITTED: ObservationSubmittedPayload;
  OBSERVATION_SUBMITTED_RESULT: ObservationSubmittedResultPayload;
  INTERFERENCE_START_REQUESTED: EmptyPayload;
  INTERFERENCE_START_REQUESTED_RESULT: InterferenceStartResultPayload;
  INTERFERENCE_STARTED: InterferenceStartedPayload;
  INTERFERENCE_SETTINGS_SUBMITTED: InterferenceSettingsSubmittedPayload;
  INTERFERENCE_SETTINGS_SUBMITTED_RESULT: InterferenceSettingsSubmittedResultPayload;
  INTERFERENCE_CLEARED: InterferenceClearedPayload;
  INTERFERENCE_REMOVAL_PRESENTED: EmptyPayload;
  INTERFERENCE_REMOVAL_PRESENTED_RESULT: InterferenceRemovalPresentedResultPayload;
  INTERFERENCE_COMPLETED: InterferenceCompletedPayload;
  INTERFERENCE_ALL_TEAMS_COMPLETED: InterferenceAllTeamsCompletedPayload;
  FINAL_PUZZLE_UNLOCKED: FinalPuzzleUnlockedPayload;
  FINAL_PUZZLE_COMPLETED: FinalPuzzleEmptyPayload;
  FINAL_PUZZLE_COMPLETED_RESULT: FinalPuzzleCompletedResultPayload;
  FINAL_PUZZLE_COMPLETION_CONFIRMED: FinalPuzzleCompletionConfirmedPayload;
  FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED: FinalPuzzleStepOverridePayload;
  FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT: FinalPuzzleStepOverrideResultPayload;
  FINAL_PUZZLE_STEP_SET: FinalPuzzleStepSetPayload;
  COORDINATES_SUBMITTED: CoordinatesSubmittedPayload;
  COORDINATES_SUBMITTED_RESULT: CoordinatesResultPayload;
  TEAM_READY: TeamReadyPayload;
  FINAL_TRANSMISSION_REQUESTED: EmptyPayload;
  FINAL_TRANSMISSION_REQUESTED_RESULT: FinalTransmissionResultPayload;
  FINAL_TRANSMISSION_STARTED: FinalTransmissionStartedPayload;
  STOP_WAVE_EFFECT_REQUESTED: EmptyPayload;
  STOP_WAVE_EFFECT_REQUESTED_RESULT: StopWaveEffectResultPayload;
  STOP_WAVE_EFFECT_STARTED: StopWaveEffectPayload;
  GAME_CLEARED: GameClearedPayload;
  PARTICIPANT_JOIN_QR_REQUESTED: ParticipantJoinQrRequestedPayload;
  PARTICIPANT_JOIN_QR_REQUESTED_RESULT: ParticipantJoinQrRequestedResultPayload;
  PARTICIPANT_JOIN_QR_SET: ParticipantJoinQrSetPayload;
  AR_SESSION_ASSIGNMENT_SET: ArSessionAssignmentSetPayload;
  AR_SESSION_SWITCH_STATUS: ArSessionSwitchStatusPayload;
  AR_SESSION_SWITCH_STATUS_RESULT: ArSessionSwitchStatusResultPayload;
}
