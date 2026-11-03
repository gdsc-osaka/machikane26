import {
  isMessage,
  PROTOCOL_VERSION,
  type Envelope,
  type StaffStateSyncPayload,
  type StaffTeamState,
  type TeamId,
} from "@machikane26/ts-contracts";
import type {
  NovaObservationStatus,
  NovaSnapshot,
  NovaTeamSnapshot,
} from "./model.ts";
import { staffSocketUrl } from "../../lib/staff-connection.ts";
import { ClockSync, serverClock } from "../../lib/game-server/server-clock.ts";

const CANONICAL_TEAM_IDS: readonly TeamId[] = ["A", "B", "C", "D"];

/** 正規のチームIDだけを返す。配列でない・1件も正規でない場合は「分からない」として null。 */
function toParticipatingTeamIds(value: unknown): TeamId[] | null {
  if (!Array.isArray(value)) return null;
  const ids = value.filter((id): id is TeamId => CANONICAL_TEAM_IDS.includes(id as TeamId));
  if (ids.length === 0) return value.length === 0 ? [] : null;
  return [...new Set(ids)];
}

function buildStaffSocketUrl(url: string, sessionId: string): string {
  return staffSocketUrl(url, sessionId);
}

function buildStateSyncRequestedEnvelope(sessionId: string): Envelope<"STATE_SYNC_REQUESTED"> {
  return {
    protocolVersion: PROTOCOL_VERSION,
    type: "STATE_SYNC_REQUESTED",
    requestId: crypto.randomUUID(),
    sessionId,
    teamId: null,
    timestamp: new Date().toISOString(),
    payload: {},
  };
}

export type StaffTeamStateWithOptionalObservation = Omit<StaffTeamState, "observation" | "coordinatesSubmission"> &
  Partial<Pick<StaffTeamState, "observation" | "coordinatesSubmission">>;

/**
 * StaffTeamState から NovaTeamSnapshot へ変換する。
 *
 * - PR #61 適用後（observation プロパティが存在する）場合:
 *   - observation === null -> "UNSUBMITTED"
 *   - observation.correct === true -> "CORRECT"
 *   - observation.correct === false -> "INCORRECT"
 * - 現在の main（observation プロパティ自体が無い）場合:
 *   - "UNKNOWN" とし、0チーム正解と誤断定しない（T01, T02）。
 */
export function toNovaTeamSnapshot(team: StaffTeamStateWithOptionalObservation): NovaTeamSnapshot {
  let observationStatus: NovaObservationStatus = "UNKNOWN";

  if ("observation" in team) {
    const obs = team.observation;
    if (obs === null) {
      observationStatus = "UNSUBMITTED";
    } else if (obs && typeof obs === "object" && typeof obs.correct === "boolean") {
      observationStatus = obs.correct ? "CORRECT" : "INCORRECT";
    }
  }

  return {
    teamId: team.teamId,
    observationStatus,
    achievementFlagsKnown: typeof team.finalPuzzleUnlocked === "boolean" && typeof team.coordinatesRevealed === "boolean",
    reverseTraceElapsedMs: Number.isSafeInteger(team.reverseTraceElapsedMs) && (team.reverseTraceElapsedMs ?? -1) >= 0
      ? team.reverseTraceElapsedMs : null,
    interferenceCleared: Boolean(team.interferenceCleared),
    finalPuzzleUnlocked: Boolean(team.finalPuzzleUnlocked),
    coordinatesRevealed: Boolean(team.coordinatesRevealed),
    ready: Boolean(team.ready),
  };
}

/**
 * StaffStateSyncPayload から NovaSnapshot を構築する。
 * toGameSession で落ちる stopWaveEffectStartedAt / endsAt / gameClearedAt / sessionStatus を保持する。
 */
export function toNovaSnapshot(params: {
  payload: StaffStateSyncPayload;
  sessionId: string;
  connectionEpoch: string;
  receivedSeq: number;
  stateVersion: number;
  receivedAt?: number;
}): NovaSnapshot {
  const { payload, sessionId, connectionEpoch, receivedSeq, stateVersion } = params;
  const receivedAt = params.receivedAt ?? Date.now();

  return {
    sessionId,
    connectionEpoch,
    receivedSeq,
    stateVersion,
    receivedAt,
    sessionStatus: payload.sessionStatus,
    phase: payload.phase,
    teams: Array.isArray(payload.teams)
      ? payload.teams.map((t) => toNovaTeamSnapshot(t as StaffTeamStateWithOptionalObservation))
      : [],
    // 構造チェックだけで受け取る経路があるので、ここで正規のIDへ絞る。
    // 壊れた値をそのまま通すと、判定対象が空になって「全員正解」と誤解される。
    participatingTeamIds: toParticipatingTeamIds(payload.participatingTeamIds),
    finalTransmissionReason:
      payload.finalTransmissionReason === "STAFF" || payload.finalTransmissionReason === "TIMEOUT"
        ? payload.finalTransmissionReason
        : null,
    stopWaveEffectStarted: Boolean(payload.stopWaveEffectStarted),
    stopWaveEffectStartedAt: payload.stopWaveEffectStartedAt ?? null,
    stopWaveEffectEndsAt: payload.stopWaveEffectEndsAt ?? null,
    gameClearedAt: payload.gameClearedAt ?? null,
    interferenceStartedAt: payload.interferenceStartedAt ?? null,
    interferenceEndsAt: payload.interferenceEndsAt ?? null,
  };
}

export type VersionTrackerState = {
  activeSessionId: string;
  connectionEpoch: string;
  lastStateVersion: number;
  receivedSeq: number;
};

export function createVersionTracker(
  sessionId: string,
  connectionEpoch = `conn-${Date.now()}`
): VersionTrackerState {
  return {
    activeSessionId: sessionId,
    connectionEpoch,
    lastStateVersion: -1,
    receivedSeq: 0,
  };
}

/**
 * STATE_SYNC の順序・世代チェック（T04, T13, T20）。
 * - 異なる connectionEpoch または 異なる sessionId（意図しない混入）は拒否（ただし別session検知用フラグを返す）。
 * - 同じ connectionEpoch 内で stateVersion < lastStateVersion は巻き戻りとして破棄する。
 * - stateVersion === lastStateVersion は小謎回答更新の可能性があるため受理し、receivedSeq を進める（T04）。
 */
export function evaluateIncomingStateSync(
  tracker: VersionTrackerState,
  incoming: {
    sessionId: string;
    connectionEpoch: string;
    stateVersion: number;
    payload: StaffStateSyncPayload;
    receivedAt?: number;
  }
):
  | {
      accepted: true;
      tracker: VersionTrackerState;
      snapshot: NovaSnapshot;
    }
  | {
      accepted: false;
      reason: "STALE_EPOCH" | "STALE_VERSION" | "INVALID_ROLE";
      detail: string;
    } {
  if (incoming.connectionEpoch !== tracker.connectionEpoch) {
    return {
      accepted: false,
      reason: "STALE_EPOCH",
      detail: `古い接続世代 (${incoming.connectionEpoch} !== ${tracker.connectionEpoch}) のため破棄`,
    };
  }

  if (incoming.payload.role !== "STAFF_WEB") {
    return {
      accepted: false,
      reason: "INVALID_ROLE",
      detail: `STAFF_WEB 以外の STATE_SYNC (${String(incoming.payload.role)}) のため破棄`,
    };
  }

  if (incoming.stateVersion < tracker.lastStateVersion) {
    return {
      accepted: false,
      reason: "STALE_VERSION",
      detail: `古い stateVersion (${incoming.stateVersion} < ${tracker.lastStateVersion}) のため破棄`,
    };
  }

  const nextSeq = tracker.receivedSeq + 1;
  const nextTracker: VersionTrackerState = {
    ...tracker,
    lastStateVersion: incoming.stateVersion,
    receivedSeq: nextSeq,
  };

  const snapshot = toNovaSnapshot({
    payload: incoming.payload,
    sessionId: incoming.sessionId,
    connectionEpoch: incoming.connectionEpoch,
    receivedSeq: nextSeq,
    stateVersion: incoming.stateVersion,
    receivedAt: incoming.receivedAt,
  });

  return {
    accepted: true,
    tracker: nextTracker,
    snapshot,
  };
}

/**
 * Q04_TRACE 待ちの間だけ限定的な STATE_SYNC_REQUESTED ポーリングを行うべきか判定する（Argon #4, T09）。
 * - phase === "INTERFERENCE"
 * - Q04_TRACE が未再生
 * - プレイヤーが IDLE 待機中
 * - 接続が OPEN
 */
export function shouldPollForQ04Unlock(params: {
  socketOpen: boolean;
  phase: string | null;
  q04Consumed: boolean;
  mediaState: string;
}): boolean {
  return (
    params.socketOpen &&
    params.phase === "INTERFERENCE" &&
    !params.q04Consumed &&
    params.mediaState === "IDLE"
  );
}

/**
 * 受信したWebSocketテキストフレームを検証・分類する。
 * PR #61 で追加予定の team.observation フィールドが現在の main の schema で
 * additionalProperties により弾かれる可能性にも配慮し、正規 validateMessage と
 * 安全な構造検証の両方で STAFF_WEB STATE_SYNC を受け取れるようにする。
 */
export function parseIncomingStaffFrame(raw: string):
  | {
      kind: "STATE_SYNC";
      sessionId: string | null;
      stateVersion: number;
      payload: StaffStateSyncPayload;
    }
  | {
      kind: "AUTH_ERROR";
      code: string;
      message: string;
    }
  | {
      kind: "BROADCAST_EVENT";
      type: string;
    }
  | {
      kind: "IGNORE";
      reason: string;
    } {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    return { kind: "IGNORE", reason: "不正なJSON" };
  }

  if (!parsedJson || typeof parsedJson !== "object") {
    return { kind: "IGNORE", reason: "オブジェクトではありません" };
  }

  const env = parsedJson as Record<string, unknown>;
  const msgType = typeof env.type === "string" ? env.type : "";

  if (msgType === "ERROR") {
    const errPayload = (env.payload ?? {}) as Record<string, unknown>;
    const code = typeof errPayload.code === "string" ? errPayload.code : "UNKNOWN";
    const message = typeof errPayload.message === "string" ? errPayload.message : "通信エラー";
    if (code === "UNAUTHENTICATED" || code === "FORBIDDEN") {
      return { kind: "AUTH_ERROR", code, message };
    }
    return { kind: "IGNORE", reason: `ERROR: ${code}` };
  }

  if (msgType === "STATE_SYNC") {
    // First check generated validator; if PR #61 observation property causes additionalProperties failure on unregenerated schema, validate structure safely
    const validByGenerated = isMessage(parsedJson);
    const payload = env.payload as Record<string, unknown> | undefined;
    if (
      payload &&
      payload.role === "STAFF_WEB" &&
      typeof payload.sessionStatus === "string" &&
      typeof payload.phase === "string" &&
      Array.isArray(payload.teams)
    ) {
      const stateVersion = typeof env.stateVersion === "number" ? env.stateVersion : 0;
      const sessionId = typeof env.sessionId === "string" ? env.sessionId : null;
      return {
        kind: "STATE_SYNC",
        sessionId,
        stateVersion,
        payload: payload as unknown as StaffStateSyncPayload,
      };
    }
    if (!validByGenerated) {
      return { kind: "IGNORE", reason: "STATE_SYNC のスキーマ不一致" };
    }
  }

  if (!env.requestId && msgType && !msgType.endsWith("_RESULT")) {
    return { kind: "BROADCAST_EVENT", type: msgType };
  }

  return { kind: "IGNORE", reason: "対象外メッセージ" };
}

export type NovaStaffSocketStatus = "disconnected" | "connecting" | "open" | "auth_expired";

export interface NovaStaffSocketCallbacks {
  onSnapshot: (snapshot: NovaSnapshot) => void;
  onStatusChange: (status: NovaStaffSocketStatus, detail?: string) => void;
  onSyncTimeoutChange: (timedOut: boolean) => void;
}

/**
 * 接続を試みてから開くまでの上限。
 * 通信が途切れている間に始めた試行は、パケットが落ちると開きも閉じもしないまま残る
 * （Chromium は最大240秒待つ）。その間は通信が戻っても張り直さないので、上限を超えた試行は捨てる。
 */
export const NOVA_STAFF_CONNECT_TIMEOUT_MS = 5_000;
/** 張り直す間隔の上限。瞬断のあとに長く待たないよう短く抑える。 */
export const NOVA_STAFF_MAX_RETRY_MS = 5_000;
/** この間なにも受信しなければ状態を取り直し、接続が生きているかを確かめる。 */
export const NOVA_STAFF_IDLE_PROBE_MS = 20_000;

const AUTH_CLOSE_CODES = [4401, 4403, 1008];

/**
 * 操作画面（Control）が保持する Staff WebSocket アダプタ。
 * - 既存の staffSocketUrl と STATE_SYNC_REQUESTED のみを使用する（ゲーム進行の変更要求は一切送らない）。
 * - 再接続時は connectionEpoch を更新し、古い世代の受信を破棄する。
 * - 非重複の限定 STATE_SYNC_REQUESTED 要求と 5秒タイムアウト検知を提供する。
 * - 通信が途切れたら、認証切れでない限り最長 NOVA_STAFF_MAX_RETRY_MS 間隔で張り直し続ける。
 *   次の接続も切断とみなして捨て、張り直す。
 *   - 開くまでに NOVA_STAFF_CONNECT_TIMEOUT_MS を超えた試行
 *   - 状態の要求に syncTimeoutMs 以内に応答しない接続（切断に気づけていない接続）
 *   ブラウザが通信の復帰（online）や画面の再表示を知らせたら、待たずにすぐ張り直す。
 */
export function createNovaStaffSocketAdapter(params: {
  url: string;
  sessionId: string;
  callbacks: NovaStaffSocketCallbacks;
  syncTimeoutMs?: number;
  connectTimeoutMs?: number;
  maxRetryMs?: number;
  idleProbeMs?: number;
}) {
  const syncTimeoutMs = params.syncTimeoutMs ?? 5000;
  const connectTimeoutMs = params.connectTimeoutMs ?? NOVA_STAFF_CONNECT_TIMEOUT_MS;
  const maxRetryMs = params.maxRetryMs ?? NOVA_STAFF_MAX_RETRY_MS;
  const idleProbeMs = params.idleProbeMs ?? NOVA_STAFF_IDLE_PROBE_MS;
  let currentSessionId = params.sessionId;
  let ws: WebSocket | null = null;
  let closedByUs = false;
  let authExpired = false;
  let retryMs = 1000;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let connectTimer: ReturnType<typeof setTimeout> | null = null;
  let idleTimer: ReturnType<typeof setInterval> | null = null;
  let lastReceivedAt = 0;
  let resyncDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let inFlightSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let inFlightSyncRequest = false;
  let syncTimedOut = false;
  let clockSync: ClockSync | null = null;
  let lastSnapshot: NovaSnapshot | null = null;

  function publishSnapshot(snapshot: NovaSnapshot) {
    lastSnapshot = snapshot;
    params.callbacks.onSnapshot({
      ...snapshot,
      serverClock: serverClock.estimate() ? {
        browserTimeMs: performance.timeOrigin + performance.now(),
        serverTimeMs: serverClock.now(),
      } : undefined,
    });
  }

  const onVisible = () => {
    if (document.hidden) return;
    if (ws?.readyState === WebSocket.OPEN) clockSync?.resync();
    else reconnectNow();
  };
  const onOnline = () => reconnectNow();
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisible);
  if (typeof window !== "undefined") window.addEventListener("online", onOnline);

  let tracker = createVersionTracker(
    currentSessionId,
    `conn-${currentSessionId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );

  function setSyncTimedOut(timedOut: boolean) {
    if (syncTimedOut === timedOut) return;
    syncTimedOut = timedOut;
    params.callbacks.onSyncTimeoutChange(timedOut);
  }

  function clearInFlightTimer() {
    if (inFlightSyncTimer !== null) {
      clearTimeout(inFlightSyncTimer);
      inFlightSyncTimer = null;
    }
    inFlightSyncRequest = false;
  }

  /** いまの接続に紐づくタイマーと時刻合わせを止める。 */
  function stopConnectionWork() {
    clockSync?.stop();
    clockSync = null;
    if (connectTimer !== null) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }
    if (idleTimer !== null) {
      clearInterval(idleTimer);
      idleTimer = null;
    }
    clearInFlightTimer();
  }

  /** 接続を手放す。手放した接続からの通知は受け取らない。 */
  function discardSocket(socket: WebSocket) {
    if (ws === socket) ws = null;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close();
    } catch {
      // Already closed.
    }
  }

  function scheduleReconnect() {
    if (closedByUs || authExpired) return;
    if (reconnectTimer !== null) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      openSocket();
    }, retryMs);
    retryMs = Math.min(retryMs * 2, maxRetryMs);
  }

  /** 接続を失った。認証切れでなければ切断として知らせ、間隔をおいて張り直す。 */
  function connectionLost(socket: WebSocket) {
    if (ws !== socket) return;
    discardSocket(socket);
    stopConnectionWork();
    // 認証切れは張り直しても戻らない。表示も auth_expired のまま変えない。
    if (authExpired) return;
    params.callbacks.onStatusChange("disconnected");
    scheduleReconnect();
  }

  /** 通信が戻ったとき・画面に戻ったとき。張り直しの待ちや応答のない試行を捨てて、すぐ張り直す。 */
  function reconnectNow() {
    if (closedByUs || authExpired) return;
    if (ws?.readyState === WebSocket.OPEN) {
      // 開いて見えても切れているかもしれない。応答がなければ syncTimeoutMs 後に張り直す。
      requestStateSyncNow();
      return;
    }
    if (ws) discardSocket(ws);
    stopConnectionWork();
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    retryMs = 1000;
    openSocket();
  }

  function requestStateSyncNow(): boolean {
    const socket = ws;
    if (!socket || authExpired || socket.readyState !== WebSocket.OPEN) return false;
    if (inFlightSyncRequest) return false; // Non-overlapping (Argon #4)

    const req = buildStateSyncRequestedEnvelope(currentSessionId);
    inFlightSyncRequest = true;
    inFlightSyncTimer = setTimeout(() => {
      inFlightSyncRequest = false;
      inFlightSyncTimer = null;
      setSyncTimedOut(true);
      // 応答のない接続は、ブラウザが切断に気づいていなくても張り直す。
      connectionLost(socket);
    }, syncTimeoutMs);

    socket.send(JSON.stringify(req));
    return true;
  }

  function scheduleResync() {
    if (resyncDebounceTimer !== null) return;
    resyncDebounceTimer = setTimeout(() => {
      resyncDebounceTimer = null;
      requestStateSyncNow();
    }, 150);
  }

  function openSocket() {
    if (closedByUs || authExpired) return;
    lastSnapshot = null;
    const epoch = `conn-${currentSessionId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    tracker = createVersionTracker(currentSessionId, epoch);
    params.callbacks.onStatusChange("connecting");

    const targetUrl = buildStaffSocketUrl(params.url, currentSessionId);
    let socket: WebSocket;
    try {
      socket = new WebSocket(targetUrl);
    } catch {
      params.callbacks.onStatusChange("disconnected");
      scheduleReconnect();
      return;
    }
    ws = socket;
    connectTimer = setTimeout(() => {
      connectTimer = null;
      if (socket.readyState !== WebSocket.OPEN) connectionLost(socket);
    }, connectTimeoutMs);

    socket.onopen = () => {
      if (ws !== socket || closedByUs) return;
      if (connectTimer !== null) {
        clearTimeout(connectTimer);
        connectTimer = null;
      }
      retryMs = 1000;
      lastReceivedAt = Date.now();
      idleTimer = setInterval(() => {
        if (ws === socket && Date.now() - lastReceivedAt >= idleProbeMs) requestStateSyncNow();
      }, idleProbeMs);
      clockSync?.stop();
      clockSync = new ClockSync(serverClock, envelope => {
        if (ws === socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(envelope));
      });
      clockSync.start();
      params.callbacks.onStatusChange("open");
    };

    socket.onmessage = (event) => {
      if (ws !== socket || closedByUs) return;
      lastReceivedAt = Date.now();
      let raw: unknown = null;
      try { raw = JSON.parse(String(event.data)); } catch { /* Existing parser below handles malformed frames. */ }
      if (isMessage(raw) && clockSync?.handle(raw, serverClock.monotonic())) {
        // Publish improved estimates even if no game state changed after the initial sync.
        if (raw.type === "TIME_SYNC_RESULT" && lastSnapshot) publishSnapshot(lastSnapshot);
        return;
      }
      const parsed = parseIncomingStaffFrame(String(event.data));

      if (parsed.kind === "AUTH_ERROR") {
        // 張り直しを止めるのは、Server が認証切れの close code で閉じたときだけ（onclose）。
        stopConnectionWork();
        params.callbacks.onStatusChange("auth_expired", `${parsed.code}: ${parsed.message}`);
        return;
      }

      if (parsed.kind === "STATE_SYNC") {
        clearInFlightTimer();
        setSyncTimedOut(false);
        const effectiveSessionId = parsed.sessionId ?? currentSessionId;
        const evalRes = evaluateIncomingStateSync(tracker, {
          sessionId: effectiveSessionId,
          connectionEpoch: epoch,
          stateVersion: parsed.stateVersion,
          payload: parsed.payload,
        });
        if (!evalRes.accepted) {
          return;
        }
        tracker = evalRes.tracker;
        publishSnapshot(evalRes.snapshot);
        return;
      }

      if (parsed.kind === "BROADCAST_EVENT") {
        scheduleResync();
      }
    };

    socket.onclose = (ev) => {
      if (ws !== socket) return;
      if (!authExpired && AUTH_CLOSE_CODES.includes(ev.code)) {
        authExpired = true;
        discardSocket(socket);
        stopConnectionWork();
        params.callbacks.onStatusChange(
          "auth_expired",
          `WebSocket 認証エラーまたはセッション無効 (code=${ev.code})`
        );
        return;
      }
      connectionLost(socket);
    };

    socket.onerror = () => {
      connectionLost(socket);
    };
  }

  openSocket();

  return {
    requestStateSync: requestStateSyncNow,
    switchSession(newSessionId: string) {
      lastSnapshot = null;
      currentSessionId = newSessionId;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (resyncDebounceTimer) {
        clearTimeout(resyncDebounceTimer);
        resyncDebounceTimer = null;
      }
      if (ws) discardSocket(ws);
      stopConnectionWork();
      setSyncTimedOut(false);
      authExpired = false;
      retryMs = 1000;
      openSocket();
    },
    close() {
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
      if (typeof window !== "undefined") window.removeEventListener("online", onOnline);
      closedByUs = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (resyncDebounceTimer) clearTimeout(resyncDebounceTimer);
      if (ws) discardSocket(ws);
      stopConnectionWork();
    },
  };
}
