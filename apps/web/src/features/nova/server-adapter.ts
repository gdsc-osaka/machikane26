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
import { novaStopWaveSessionEligible } from "./stop-wave.ts";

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
      isInitialInEpoch: boolean;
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

  const isInitialInEpoch = tracker.lastStateVersion === -1;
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
    isInitialInEpoch,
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
      sessionId?: string;
      stateVersion?: number;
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
    if (msgType === "STOP_WAVE_EFFECT_STARTED" && typeof env.sessionId === "string"
      && typeof env.stateVersion === "number" && Number.isSafeInteger(env.stateVersion) && env.stateVersion >= 0) {
      return { kind: "BROADCAST_EVENT", type: msgType, sessionId: env.sessionId, stateVersion: env.stateVersion };
    }
    return { kind: "BROADCAST_EVENT", type: msgType };
  }

  return { kind: "IGNORE", reason: "対象外メッセージ" };
}

export type NovaStaffSocketStatus = "disconnected" | "connecting" | "open" | "auth_expired";

export interface NovaStaffSocketCallbacks {
  onSnapshot: (snapshot: NovaSnapshot, isInitialOrReconnectedSync: boolean) => void;
  onStatusChange: (status: NovaStaffSocketStatus, detail?: string) => void;
  onSyncTimeoutChange: (timedOut: boolean) => void;
}

/**
 * 操作画面（Control）が保持する Staff WebSocket アダプタ。
 * - 既存の staffSocketUrl と STATE_SYNC_REQUESTED のみを使用する（ゲーム進行の変更要求は一切送らない）。
 * - 再接続時は connectionEpoch を更新し、古い世代の受信を破棄する。
 * - 非重複の限定 STATE_SYNC_REQUESTED 要求と 5秒タイムアウト検知を提供する。
 */
export function createNovaStaffSocketAdapter(params: {
  url: string;
  sessionId: string;
  callbacks: NovaStaffSocketCallbacks;
  syncTimeoutMs?: number;
}) {
  const syncTimeoutMs = params.syncTimeoutMs ?? 5000;
  let currentSessionId = params.sessionId;
  let ws: WebSocket | null = null;
  let closedByUs = false;
  let authFailed = false;
  let retryMs = 1000;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let resyncDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let inFlightSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let inFlightSyncRequest = false;
  // A broadcast received while a snapshot is in flight may postdate that snapshot.
  // Coalesce such broadcasts, then ask once more when the in-flight request completes.
  let resyncAfterInFlight = false;
  const maxStopWaveCatchups = 3;
  // STOP_WAVE has a 2 s lead time. Allow one immediate parallel snapshot when
  // a normal request is already in flight; responses have no requestId, so keep
  // watching the event's stateVersion until an adequate snapshot arrives.
  const urgentStopWaveTimeoutMs = Math.min(syncTimeoutMs, 1000);
  let lastStopWaveEventVersion: number | null = null;
  let stopWaveTargetVersion: number | null = null;
  let stopWaveCatchups = 0;
  let stopWaveEventActionUsed = false;
  let stopWaveCatchupFailed = false;
  let urgentStopWaveTimer: ReturnType<typeof setTimeout> | null = null;
  let clockSync: ClockSync | null = null;
  let lastSnapshot: NovaSnapshot | null = null;

  function publishSnapshot(snapshot: NovaSnapshot, initial: boolean) {
    lastSnapshot = snapshot;
    params.callbacks.onSnapshot({
      ...snapshot,
      serverClock: serverClock.estimate() ? {
        browserTimeMs: performance.timeOrigin + performance.now(),
        serverTimeMs: serverClock.now(),
      } : undefined,
    }, initial);
    // Applying any snapshot clears the engine's SYNC_TIMEOUT hold, including an
    // old snapshot or a clock-only re-publication. Preserve the warning until
    // the stop-wave target is actually present and eligible to play.
    if (stopWaveCatchupFailed && !snapshotCoversStopWave(snapshot)) {
      params.callbacks.onSyncTimeoutChange(true);
    }
  }

  const onVisible = () => { if (!document.hidden) clockSync?.resync(); };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisible);

  let tracker = createVersionTracker(
    currentSessionId,
    `conn-${currentSessionId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );

  function clearInFlightTimer() {
    if (inFlightSyncTimer !== null) {
      clearTimeout(inFlightSyncTimer);
      inFlightSyncTimer = null;
    }
    if (inFlightSyncRequest) {
      inFlightSyncRequest = false;
      if (!stopWaveCatchupFailed) params.callbacks.onSyncTimeoutChange(false);
    }
  }

  function clearQueuedResync() {
    if (resyncDebounceTimer !== null) clearTimeout(resyncDebounceTimer);
    resyncDebounceTimer = null;
    resyncAfterInFlight = false;
  }

  function clearStopWaveVersion() {
    clearUrgentStopWave();
    lastStopWaveEventVersion = null;
    stopWaveTargetVersion = null;
    stopWaveCatchups = 0;
    stopWaveEventActionUsed = false;
    if (stopWaveCatchupFailed) params.callbacks.onSyncTimeoutChange(false);
    stopWaveCatchupFailed = false;
  }

  function clearUrgentStopWave() {
    if (urgentStopWaveTimer !== null) clearTimeout(urgentStopWaveTimer);
    urgentStopWaveTimer = null;
  }

  function requestUrgentStopWaveSync(): boolean {
    if (!inFlightSyncRequest || urgentStopWaveTimer !== null || authFailed || closedByUs
      || !ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(buildStateSyncRequestedEnvelope(currentSessionId)));
    urgentStopWaveTimer = setTimeout(() => {
      urgentStopWaveTimer = null;
      flushQueuedResync();
      scheduleStopWaveCatchup();
    }, urgentStopWaveTimeoutMs);
    return true;
  }

  function snapshotCoversStopWave(snapshot: NovaSnapshot): boolean {
    if (stopWaveTargetVersion === null || !novaStopWaveSessionEligible(snapshot, currentSessionId)
      || snapshot.stateVersion < stopWaveTargetVersion || !snapshot.stopWaveEffectStarted
      || !snapshot.stopWaveEffectStartedAt || !snapshot.stopWaveEffectEndsAt) return false;
    const start = Date.parse(snapshot.stopWaveEffectStartedAt);
    const end = Date.parse(snapshot.stopWaveEffectEndsAt);
    return Number.isFinite(start) && Number.isFinite(end) && end > start;
  }

  function scheduleStopWaveCatchup() {
    if (stopWaveTargetVersion === null || resyncAfterInFlight || resyncDebounceTimer !== null
      || inFlightSyncRequest || urgentStopWaveTimer !== null || authFailed || closedByUs) return;
    if (stopWaveCatchups >= maxStopWaveCatchups) {
      stopWaveCatchupFailed = true;
      // Receiving an old snapshot clears the engine's existing hold, so reassert
      // the warning until a snapshot containing the scheduled effect arrives.
      params.callbacks.onSyncTimeoutChange(true);
      return;
    }
    stopWaveCatchups += 1;
    scheduleResync();
  }

  function flushQueuedResync() {
    if (!resyncAfterInFlight || urgentStopWaveTimer !== null) return;
    resyncAfterInFlight = false;
    scheduleResync();
  }

  function requestStateSyncNow(): boolean {
    if (authFailed || !ws || ws.readyState !== WebSocket.OPEN) return false;
    if (inFlightSyncRequest) return false; // Non-overlapping (Argon #4)

    const req = buildStateSyncRequestedEnvelope(currentSessionId);
    inFlightSyncRequest = true;
    inFlightSyncTimer = setTimeout(() => {
      inFlightSyncRequest = false;
      inFlightSyncTimer = null;
      params.callbacks.onSyncTimeoutChange(true);
      flushQueuedResync();
      scheduleStopWaveCatchup();
    }, syncTimeoutMs);

    ws.send(JSON.stringify(req));
    return true;
  }

  function scheduleResync() {
    if (resyncDebounceTimer !== null) return;
    resyncDebounceTimer = setTimeout(() => {
      resyncDebounceTimer = null;
      if (inFlightSyncRequest || urgentStopWaveTimer !== null) {
        resyncAfterInFlight = true;
        return;
      }
      requestStateSyncNow();
    }, 150);
  }

  function openSocket() {
    if (closedByUs) return;
    authFailed = false;
    clearStopWaveVersion();
    lastSnapshot = null;
    const epoch = `conn-${currentSessionId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    tracker = createVersionTracker(currentSessionId, epoch);
    params.callbacks.onStatusChange("connecting");

    const targetUrl = buildStaffSocketUrl(params.url, currentSessionId);
    const socket = new WebSocket(targetUrl);
    ws = socket;

    socket.onopen = () => {
      if (ws !== socket || closedByUs) return;
      retryMs = 1000;
      clockSync?.stop();
      clockSync = new ClockSync(serverClock, envelope => {
        if (ws === socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(envelope));
      });
      clockSync.start();
      params.callbacks.onStatusChange("open");
    };

    socket.onmessage = (event) => {
      if (ws !== socket || closedByUs || authFailed) return;
      let raw: unknown = null;
      try { raw = JSON.parse(String(event.data)); } catch { /* Existing parser below handles malformed frames. */ }
      const parsed = parseIncomingStaffFrame(String(event.data));

      // Authentication errors take precedence over clock-specific error handling.
      // Otherwise a rejection of TIME_SYNC can be mistaken for an old Server.
      if (parsed.kind === "AUTH_ERROR") {
        authFailed = true;
        clockSync?.stop();
        clearQueuedResync();
        clearStopWaveVersion();
        clearInFlightTimer();
        params.callbacks.onStatusChange("auth_expired", `${parsed.code}: ${parsed.message}`);
        return;
      }
      if (isMessage(raw) && clockSync?.handle(raw, serverClock.monotonic())) {
        // Publish improved estimates even if no game state changed after the initial sync.
        if (raw.type === "TIME_SYNC_RESULT" && lastSnapshot) publishSnapshot(lastSnapshot, false);
        return;
      }
      if (parsed.kind === "STATE_SYNC") {
        clearInFlightTimer();
        flushQueuedResync();
        const effectiveSessionId = parsed.sessionId ?? currentSessionId;
        const evalRes = evaluateIncomingStateSync(tracker, {
          sessionId: effectiveSessionId,
          connectionEpoch: epoch,
          stateVersion: parsed.stateVersion,
          payload: parsed.payload,
        });
        if (!evalRes.accepted) {
          scheduleStopWaveCatchup();
          return;
        }
        tracker = evalRes.tracker;
        publishSnapshot(evalRes.snapshot, evalRes.isInitialInEpoch);
        if (snapshotCoversStopWave(evalRes.snapshot)) {
          stopWaveTargetVersion = null;
          clearUrgentStopWave();
          if (stopWaveCatchupFailed) params.callbacks.onSyncTimeoutChange(false);
          stopWaveCatchupFailed = false;
          flushQueuedResync();
        } else scheduleStopWaveCatchup();
        return;
      }

      if (parsed.kind === "BROADCAST_EVENT") {
        if (parsed.type === "STOP_WAVE_EFFECT_STARTED" && parsed.stateVersion !== undefined
          && parsed.sessionId === currentSessionId) {
          // An invalid event is not trusted as a reason to bypass the in-flight gate.
          if (!isMessage(raw)) return;
          // Repeated broadcasts at the same version must not reset the retry budget.
          if (lastStopWaveEventVersion !== null && parsed.stateVersion <= lastStopWaveEventVersion) return;
          lastStopWaveEventVersion = parsed.stateVersion;
          stopWaveTargetVersion = parsed.stateVersion;
          if (lastSnapshot && snapshotCoversStopWave(lastSnapshot)) {
            stopWaveTargetVersion = null;
            clearUrgentStopWave();
            if (stopWaveCatchupFailed) params.callbacks.onSyncTimeoutChange(false);
            stopWaveCatchupFailed = false;
            flushQueuedResync();
            return;
          }
          // A single session can schedule stop-wave only once. A higher version
          // must not reset the connection's total request budget.
          if (stopWaveEventActionUsed) {
            scheduleStopWaveCatchup();
            return;
          }
          stopWaveEventActionUsed = true;
          if (requestUrgentStopWaveSync()) return;
        }
        scheduleResync();
      }
    };

    socket.onclose = (ev) => {
      if (ws !== socket) return;
      clockSync?.stop();
      clockSync = null;
      clearQueuedResync();
      clearStopWaveVersion();
      clearInFlightTimer();
      if (closedByUs) {
        params.callbacks.onStatusChange("disconnected");
        return;
      }
      if (authFailed || ev.code === 4401 || ev.code === 4403 || ev.code === 1008) {
        params.callbacks.onStatusChange(
          "auth_expired",
          `WebSocket 認証エラーまたはセッション無効 (code=${ev.code})`
        );
        return;
      }
      params.callbacks.onStatusChange("disconnected");
      reconnectTimer = setTimeout(openSocket, retryMs);
      retryMs = Math.min(retryMs * 2, 30_000);
    };

    socket.onerror = () => {
      socket.close();
    };
  }

  openSocket();

  return {
    requestStateSync: requestStateSyncNow,
    switchSession(newSessionId: string) {
      clockSync?.stop();
      clockSync = null;
      lastSnapshot = null;
      currentSessionId = newSessionId;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      clearQueuedResync();
      clearInFlightTimer();
      if (ws) {
        const old = ws;
        ws = null;
        old.close();
      }
      retryMs = 1000;
      openSocket();
    },
    close() {
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
      clockSync?.stop();
      clockSync = null;
      closedByUs = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      clearQueuedResync();
      clearStopWaveVersion();
      clearInFlightTimer();
      if (ws) {
        const old = ws;
        ws = null;
        old.close();
      }
    },
  };
}
