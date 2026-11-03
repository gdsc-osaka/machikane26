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

/** 観測装置が表示する水平角。度。 */
export type Yaw = number;

export type Coordinates = {
  /** 赤経。度単位の整数。 */
  ra: number;
  /** 赤緯。符号付きの度単位の整数。 */
  dec: number;
};

export type NullableCoordinates = Coordinates | null;

export type NullableTimestamp = Timestamp | null;

export type EmptyPayload = Record<string, never>;

// ---------- connection.schema.json ----------

export type ClientHelloPayload = {
  role: "AR";
  clientId: Id;
  clientVersion: string;
  deviceToken: string;
} | {
  role: "HARDWARE";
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

/** Serverの時計で測った、requestを受け取った時刻と返した時刻。端末は送った時刻と受け取った時刻を自分で記録し、NTPと同じ式でServerとの時計差と往復時間を求める。 */
export type TimeSyncResultPayload = {
  receivedAt: Timestamp;
  sentAt: Timestamp;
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
  /** 未知信号の警告からの制限時間が切れる時刻（Serverが干渉開始時に確定し、Staffの延長・短縮で動く）。干渉開始前はnull。 */
  interferenceEndsAt: NullableTimestamp;
  observation: LastObservation;
  coordinatesSubmission: LastCoordinatesSubmission;
  /** 未知信号の警告の開始時刻（制限時間の数え始め）。干渉開始前はnull。Staffが締切を延長・短縮しても動かないので、クリアタイムや残り時間の割合はこの時刻から数える。旧Serverとの互換性のため省略可能。 */
  interferenceStartedAt?: NullableTimestamp;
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
  /** QRから入場したチーム。完了判定や演出の条件を、参加していないチームに引きずられないようにする */
  participatingTeamIds: Array<TeamId>;
  /** 未知信号の警告の開始時刻（制限時間の数え始め）。干渉開始前はnull。Staffが締切を延長・短縮しても動かないので、クリアタイムや残り時間の割合はこの時刻から数える。旧Serverとの互換性のため省略可能。 */
  interferenceStartedAt?: NullableTimestamp;
  /** 未知信号の警告からの制限時間が切れる時刻。参加者のSTATE_SYNCと同じ値で、NOVAの残り時間表示もこれを使う。干渉開始前はnull。旧Serverとの互換性のため省略可能。 */
  interferenceEndsAt?: NullableTimestamp;
  /** 最終送信への遷移理由。STAFFはスタッフ・運営操作、TIMEOUTはServerの制限時間切れ、ALL_READYは参加チームが全て座標を入力し終えたことによるServerの自動遷移。未遷移・旧保存データはnull。再送で変更しない。NOVAはTIMEOUTのとき大謎の完了を待たずQ05へ進む。旧Serverとの互換性のため省略可能。 */
  finalTransmissionReason?: "STAFF" | "TIMEOUT" | "ALL_READY" | null;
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
  /** 現在の出力状態の完全なsnapshot。STOP_WAVEはServer共通のstartedAt/endsAtで予約・復元し、終了後は含めない。空配列は通常出力を意味する。一度限りの警告音・成功音は再生し直さない。 */
  activeEffects: Array<{
    effectType: "INTERFERENCE_WARNING_LIGHT" | "DIM_LIGHT";
  } | {
    effectType: "STOP_WAVE";
    startedAt: Timestamp;
    endsAt: Timestamp;
  }>;
};

/** 参加者が最後に入れた観測・座標も持つ。代理入力の前に何が入っているかを見るため。正解の値は含めない。 */
export type StaffTeamState = {
  teamId: TeamId;
  wavelength: WavelengthValue;
  sensitivity: SensitivityValue;
  interferenceCleared: boolean;
  finalPuzzleUnlocked: boolean;
  coordinatesRevealed: boolean;
  ready: boolean;
  result: TeamResult;
  observation: LastObservation;
  coordinatesSubmission: LastCoordinatesSubmission;
};

/** このteamが最後に送った小謎の観測と、その正誤。未送信はnull。他teamの観測は含めない。 */
export type LastObservation = {
  yaw: Yaw;
  correct: boolean;
} | null;

/** このteamが最後に送った座標と、RA・DECそれぞれの正誤。未送信はnull。正解の値は含めない。 */
export type LastCoordinatesSubmission = {
  coordinates: Coordinates;
  raCorrect: boolean;
  decCorrect: boolean;
} | null;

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

/** Staffが参加者の代わりに観測を登録する。対象teamはpayloadで指定し、Envelopeのteam idはnullにする。 */
export type ObservationOverridePayload = {
  teamId: TeamId;
  pointId: Id;
  yaw: Yaw;
};

/** 代理入力も参加者の入力と同じ基準で判定する。小謎の結果は他teamへ配信しない。 */
export type ObservationOverrideResultPayload = {
  ok: true;
  teamId: TeamId;
  observationId: Id;
  submittedAt: Timestamp;
  correct: boolean;
};

// ---------- interference.schema.json ----------

export type InterferenceStartResultPayload = {
  ok: true;
  phase: "INTERFERENCE";
};

/** effectAtはServerが決める少し未来の共通開始時刻。AR・Hardwareは受信時刻ではなくeffectAtでノイズ表示・警告点灯・警告音を始める。 */
export type InterferenceStartedPayload = {
  phase: "INTERFERENCE";
  effectAt: Timestamp;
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

/** session内の全team完了後、共有Hardwareの全体LEDを暗くする通知。effectAtはServerが決める共通開始時刻で、LEDは受信時刻ではなくeffectAtで減光する。 */
export type InterferenceAllTeamsCompletedPayload = {
  completed: true;
  effectType: "DIM_LIGHT";
  effectAt: Timestamp;
};

/** Staffが参加者の代わりにwavelength・sensitivityを入れる。指定した側だけ更新し、通常の入力と同じ判定を通す。値は通常の入力と同じ4択。 */
export type InterferenceSettingsOverridePayload = ({
  teamId: TeamId;
  wavelength?: 450 | 420 | 590 | 640;
  sensitivity?: "Low" | "Mid" | "High" | "Max";
}) & ({
  wavelength: unknown;
} | {
  sensitivity: unknown;
});

/** 対象teamだけを指定するStaff操作。Envelopeのteam idはnullにする。 */
export type InterferenceTeamOverridePayload = {
  teamId: TeamId;
};

export type InterferenceStaffOverrideResultPayload = {
  ok: true;
  teamId: TeamId;
};

/** Staffが未知信号の警告からの制限時間（interferenceEndsAt）を延長・短縮する。deltaSecは秒単位の増減で、正なら延長、負なら短縮。0は送らない。 */
export type InterferenceDeadlineAdjustPayload = {
  deltaSec: number;
};

/** 調整後の締切。短縮で現在時刻より前になる場合は現在時刻に丸め、直後に時間切れとして扱う。 */
export type InterferenceDeadlineAdjustResultPayload = {
  ok: true;
  interferenceStartedAt: Timestamp;
  interferenceEndsAt: Timestamp;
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

/** Staffが参加者の代わりに座標を入れる。対象teamはpayloadで指定し、Envelopeのteam idはnullにする。 */
export type CoordinatesOverridePayload = {
  teamId: TeamId;
  coordinates: Coordinates;
};

export type CoordinatesOverrideResultPayload = {
  ok: true;
  teamId: TeamId;
  correct: boolean;
};

/** 対象teamだけを指定するStaff操作。Envelopeのteam idはnullにする。 */
export type FinalPuzzleTeamOverridePayload = {
  teamId: TeamId;
};

export type FinalPuzzleStaffOverrideResultPayload = {
  ok: true;
  teamId: TeamId;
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

/** QRで新しく参加した参加者Webが初めてゲーム接続したこと。そのQRは使用済みなので、ARは表示中の参加用QRを消す。同じ参加者の再接続や、それより前の参加者の接続では送らない。 */
export type ParticipantJoinedPayload = Record<string, never>;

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

export type ArTeamClaimRequestPayload = {
  teamId: TeamId;
  takeover: boolean;
  expectedOccupantId: Id | null;
  expectedAssignmentVersion: number | null;
};

export type ArTeamClaimResultPayload = {
  status: "CLAIMED" | "TEAM_IN_USE" | "STALE";
  teamId: TeamId;
  sessionId: Id | null;
  occupantId: Id | null;
  assignmentVersion: number | null;
};

// ---------- session.schema.json ----------

export type GameStartPayload = Record<string, never>;

export type GameStartResultPayload = {
  ok: true;
  sessionStatus: "ACTIVE";
  phase: "OBSERVATION";
};

export type AnalysisStartPayload = Record<string, never>;

export type AnalysisStartResultPayload = {
  ok: true;
  phase: "ANALYSIS";
};

/** Staffの押し間違いを1段階だけ戻す。fromPhaseは今の段階で、Serverの段階がこれと一致するときだけ戻す（古い画面からの送信や二重送信で2段階戻らないように）。ANALYSISはOBSERVATIONへ戻す。FINAL_TRANSMISSIONはINTERFERENCEへ戻し、停止波の予約後とゲームクリア後は拒否する。未知信号（INTERFERENCE）は音・LED・ARがもう動いているので戻せない。Envelopeのteam idはnullにする。 */
export type PhaseRewindPayload = {
  fromPhase: "ANALYSIS" | "FINAL_TRANSMISSION";
};

/** 戻したあとの段階。受理したServerは、続けて同じsessionのParticipant Web・Staff Web・ARへSTATE_SYNCを送る。 */
export type PhaseRewindResultPayload = {
  ok: true;
  phase: "OBSERVATION" | "INTERFERENCE";
};

/** 対象teamの進捗（フラグ・観測）を消す。sessionのphaseは変えない。Envelopeのteam idはnullにする。 */
export type TeamResetPayload = {
  teamId: TeamId;
};

export type TeamResetResultPayload = {
  ok: true;
  teamId: TeamId;
};

/** Serverが保存を終えた後、対象teamのParticipant Web・割り当て済みAR・Staff Webへ送る。対象teamはEnvelopeのteam idで示す（宛先はいずれもそのteamに関係する接続なので、受け取る側はこれで判別できる）。受け取ったclientはそのteamの観測をローカルから破棄し、続けてSTATE_SYNC_REQUESTEDでフラグを取り直す。 */
export type TeamResetEventPayload = {
  reset: true;
};

// ---------- message type と payload の対応 ----------

export const PROTOCOL_VERSION = "0.1";

export const MESSAGE_TYPES = [
  "CLIENT_HELLO",
  "CLIENT_HELLO_RESULT",
  "ERROR",
  "STATE_SYNC_REQUESTED",
  "STATE_SYNC",
  "TIME_SYNC_REQUEST",
  "TIME_SYNC_RESULT",
  "OBSERVATION_SUBMITTED",
  "OBSERVATION_SUBMITTED_RESULT",
  "OBSERVATION_OVERRIDE_REQUESTED",
  "OBSERVATION_OVERRIDE_REQUESTED_RESULT",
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
  "INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED",
  "INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED_RESULT",
  "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED",
  "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED_RESULT",
  "INTERFERENCE_DEADLINE_ADJUST_REQUESTED",
  "INTERFERENCE_DEADLINE_ADJUST_REQUESTED_RESULT",
  "FINAL_PUZZLE_COMPLETED",
  "FINAL_PUZZLE_COMPLETED_RESULT",
  "FINAL_PUZZLE_COMPLETION_CONFIRMED",
  "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED",
  "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT",
  "FINAL_PUZZLE_STEP_SET",
  "COORDINATES_SUBMITTED",
  "COORDINATES_SUBMITTED_RESULT",
  "TEAM_READY",
  "COORDINATES_OVERRIDE_REQUESTED",
  "COORDINATES_OVERRIDE_REQUESTED_RESULT",
  "TEAM_READY_OVERRIDE_REQUESTED",
  "TEAM_READY_OVERRIDE_REQUESTED_RESULT",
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
  "PARTICIPANT_JOINED",
  "AR_SESSION_ASSIGNMENT_SET",
  "AR_SESSION_SWITCH_STATUS",
  "AR_SESSION_SWITCH_STATUS_RESULT",
  "AR_TEAM_CLAIM_REQUESTED",
  "AR_TEAM_CLAIM_RESULT",
  "GAME_START_REQUESTED",
  "GAME_START_REQUESTED_RESULT",
  "ANALYSIS_START_REQUESTED",
  "ANALYSIS_START_REQUESTED_RESULT",
  "PHASE_REWIND_REQUESTED",
  "PHASE_REWIND_REQUESTED_RESULT",
  "TEAM_RESET_REQUESTED",
  "TEAM_RESET_REQUESTED_RESULT",
  "TEAM_RESET",
] as const;

export type MessageType = (typeof MESSAGE_TYPES)[number];

export interface PayloadByType {
  CLIENT_HELLO: ClientHelloPayload;
  CLIENT_HELLO_RESULT: ClientHelloResultPayload;
  ERROR: ErrorPayload;
  STATE_SYNC_REQUESTED: EmptyPayload;
  STATE_SYNC: StateSyncPayload;
  TIME_SYNC_REQUEST: EmptyPayload;
  TIME_SYNC_RESULT: TimeSyncResultPayload;
  OBSERVATION_SUBMITTED: ObservationSubmittedPayload;
  OBSERVATION_SUBMITTED_RESULT: ObservationSubmittedResultPayload;
  OBSERVATION_OVERRIDE_REQUESTED: ObservationOverridePayload;
  OBSERVATION_OVERRIDE_REQUESTED_RESULT: ObservationOverrideResultPayload;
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
  INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED: InterferenceSettingsOverridePayload;
  INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED_RESULT: InterferenceStaffOverrideResultPayload;
  INTERFERENCE_CLEAR_OVERRIDE_REQUESTED: InterferenceTeamOverridePayload;
  INTERFERENCE_CLEAR_OVERRIDE_REQUESTED_RESULT: InterferenceStaffOverrideResultPayload;
  INTERFERENCE_DEADLINE_ADJUST_REQUESTED: InterferenceDeadlineAdjustPayload;
  INTERFERENCE_DEADLINE_ADJUST_REQUESTED_RESULT: InterferenceDeadlineAdjustResultPayload;
  FINAL_PUZZLE_COMPLETED: FinalPuzzleEmptyPayload;
  FINAL_PUZZLE_COMPLETED_RESULT: FinalPuzzleCompletedResultPayload;
  FINAL_PUZZLE_COMPLETION_CONFIRMED: FinalPuzzleCompletionConfirmedPayload;
  FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED: FinalPuzzleStepOverridePayload;
  FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT: FinalPuzzleStepOverrideResultPayload;
  FINAL_PUZZLE_STEP_SET: FinalPuzzleStepSetPayload;
  COORDINATES_SUBMITTED: CoordinatesSubmittedPayload;
  COORDINATES_SUBMITTED_RESULT: CoordinatesResultPayload;
  TEAM_READY: TeamReadyPayload;
  COORDINATES_OVERRIDE_REQUESTED: CoordinatesOverridePayload;
  COORDINATES_OVERRIDE_REQUESTED_RESULT: CoordinatesOverrideResultPayload;
  TEAM_READY_OVERRIDE_REQUESTED: FinalPuzzleTeamOverridePayload;
  TEAM_READY_OVERRIDE_REQUESTED_RESULT: FinalPuzzleStaffOverrideResultPayload;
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
  PARTICIPANT_JOINED: ParticipantJoinedPayload;
  AR_SESSION_ASSIGNMENT_SET: ArSessionAssignmentSetPayload;
  AR_SESSION_SWITCH_STATUS: ArSessionSwitchStatusPayload;
  AR_SESSION_SWITCH_STATUS_RESULT: ArSessionSwitchStatusResultPayload;
  AR_TEAM_CLAIM_REQUESTED: ArTeamClaimRequestPayload;
  AR_TEAM_CLAIM_RESULT: ArTeamClaimResultPayload;
  GAME_START_REQUESTED: GameStartPayload;
  GAME_START_REQUESTED_RESULT: GameStartResultPayload;
  ANALYSIS_START_REQUESTED: AnalysisStartPayload;
  ANALYSIS_START_REQUESTED_RESULT: AnalysisStartResultPayload;
  PHASE_REWIND_REQUESTED: PhaseRewindPayload;
  PHASE_REWIND_REQUESTED_RESULT: PhaseRewindResultPayload;
  TEAM_RESET_REQUESTED: TeamResetPayload;
  TEAM_RESET_REQUESTED_RESULT: TeamResetResultPayload;
  TEAM_RESET: TeamResetEventPayload;
}
