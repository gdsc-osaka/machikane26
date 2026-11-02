import type { Phase } from "@machikane26/ts-contracts";
import { evaluateAllCues, evaluateStopWaveSync, isFinalTransmissionTimeout, PHASE_ORDER } from "./conditions.ts";
import { DEFAULT_NOVA_MANIFEST, findCueManifestItem } from "./cue-manifest.ts";
import {
  createDefaultCueAutoEnabled,
  NOVA_AUTO_CUE_IDS,
  NOVA_CUE_IDS,
  type NovaAutoAllowedCueId,
  type NovaAutoHoldReason,
  type NovaCommandEnvelope,
  type NovaCommandResult,
  type NovaCueEvaluation,
  type NovaCueId,
  type NovaIdleId,
  type NovaLocalGates,
  type NovaManifest,
  type NovaMediaState,
  type NovaPlayCause,
  type NovaPlayerRuntimeSummary,
  type NovaRun,
  type NovaSnapshot,
  type NovaStopWaveSyncState,
} from "./model.ts";
import { createNewNovaRun, findUnfinishedEntryOnReload } from "./run-storage.ts";

export type NovaMediaEffect =
  | {
      kind: "LOAD_AND_PLAY_CUE";
      playerEpoch: string;
      cueId: NovaCueId;
      playbackId: string;
      filename: string;
      startPositionSec?: number;
      afterIdleId: NovaIdleId;
    }
  | {
      kind: "PAUSE_ACTIVE";
      playerEpoch: string;
      playbackId: string;
    }
  | {
      kind: "RESUME_ACTIVE";
      playerEpoch: string;
      playbackId: string;
    }
  | {
      kind: "STOP_AND_SHOW_IDLE";
      playerEpoch: string;
      idleId: NovaIdleId;
      filename: string;
    }
  | {
      kind: "PERSIST_RUN";
      run: NovaRun;
    };

export type NovaEngineState = {
  playerEpoch: string;
  manifest: NovaManifest;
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
  processedCommandResults: Record<string, NovaCommandResult>;
  lastPersistedPositionSec: number;
};

export function createInitialLocalGates(): NovaLocalGates {
  return {
    q03WarningOutputConfirmed: false,
    q05TimeLimitRescueConfirmed: false,
    q05ManualSuccessWithoutServerConfirmed: false,
  };
}

function recomputeDerivedState(state: NovaEngineState, nowMs: number): NovaEngineState {
  const { evaluations, nextCandidateCueId } = evaluateAllCues({
    manifest: state.manifest,
    run: state.run,
    snapshot: state.snapshot,
    localGates: state.localGates,
    masterAutoArmed: state.masterAutoArmed,
    cueAutoEnabled: state.cueAutoEnabled,
    autoHoldReasons: state.autoHoldReasons,
    nowMs,
  });

  const stopWaveSync = evaluateStopWaveSync(state.snapshot, state.manifest, nowMs);

  let selectedCueId = state.run.selectedCueId;
  if (
    !selectedCueId ||
    evaluations[selectedCueId]?.candidateStatus === "CONSUMED" ||
    evaluations[selectedCueId]?.candidateStatus === "EXPIRED"
  ) {
    selectedCueId = nextCandidateCueId ?? selectedCueId ?? "Q01_INTRO";
  }

  return {
    ...state,
    evaluations,
    nextCandidateCueId,
    stopWaveSync,
    run: {
      ...state.run,
      selectedCueId,
    },
  };
}

export function createInitialEngineState(params?: {
  sessionId?: string;
  manifest?: NovaManifest;
  existingRun?: NovaRun | null;
  playerEpoch?: string;
  nowMs?: number;
}): NovaEngineState {
  const manifest = params?.manifest ?? DEFAULT_NOVA_MANIFEST;
  const sessionId = params?.sessionId ?? "local-manual-session";
  const nowMs = params?.nowMs ?? Date.now();
  const playerEpoch =
    params?.playerEpoch ??
    `epoch-${nowMs}-${Math.random().toString(36).slice(2, 8)}`;

  const run =
    params?.existingRun ??
    createNewNovaRun({
      sessionId,
      manifestVersion: manifest.manifestVersion,
    });

  const unfinished = findUnfinishedEntryOnReload(run);
  const initialHoldReasons: NovaAutoHoldReason[] = ["INITIAL_OR_RECONNECTED"];
  if (run.manifestVersion !== manifest.manifestVersion) {
    initialHoldReasons.push("MANIFEST_CHANGED");
  }

  const baseState: NovaEngineState = {
    playerEpoch,
    manifest,
    mediaState: unfinished ? "RECOVERY" : "SETUP",
    activeCueId: null,
    activePlaybackId: null,
    activeIdleId: "IDLE_NORMAL",
    currentTimeSec: 0,
    durationSec: 0,
    audioUnlocked: false,
    assetsReady: false,
    blockedReason: unfinished
      ? `再読み込み前に未完了の再生 (${unfinished.cueId}) が検出されました。復旧方法を選択してください。`
      : null,
    recoveryCueId: unfinished ? unfinished.cueId : null,
    recoveryLastPositionSec: unfinished?.lastPositionSec ?? 0,
    masterAutoArmed: false,
    cueAutoEnabled: createDefaultCueAutoEnabled(),
    autoHoldReasons: initialHoldReasons,
    localGates: createInitialLocalGates(),
    nextCandidateCueId: "Q01_INTRO",
    evaluations: {} as Record<NovaCueId, NovaCueEvaluation>,
    stopWaveSync: {
      reservationKey: null,
      startedAtMs: null,
      endsAtMs: null,
      phase: "NONE",
      seekOffsetSec: 0,
      countdownSuppressedReason: null,
    },
    run,
    snapshot: null,
    localControlOverride: false,
    pendingRemoteAttachControllerId: null,
    processedCommandResults: {},
    lastPersistedPositionSec: 0,
  };

  return recomputeDerivedState(baseState, nowMs);
}

export function toPlayerRuntimeSummary(state: NovaEngineState): NovaPlayerRuntimeSummary {
  return {
    playerEpoch: state.playerEpoch,
    mediaState: state.mediaState,
    activeCueId: state.activeCueId,
    activePlaybackId: state.activePlaybackId,
    activeIdleId: state.activeIdleId,
    currentTimeSec: state.currentTimeSec,
    durationSec: state.durationSec,
    audioUnlocked: state.audioUnlocked,
    assetsReady: state.assetsReady,
    blockedReason: state.blockedReason,
    recoveryCueId: state.recoveryCueId,
    recoveryLastPositionSec: state.recoveryLastPositionSec,
    masterAutoArmed: state.masterAutoArmed,
    cueAutoEnabled: { ...state.cueAutoEnabled },
    autoHoldReasons: [...state.autoHoldReasons],
    localGates: { ...state.localGates },
    nextCandidateCueId: state.nextCandidateCueId,
    evaluations: state.evaluations,
    stopWaveSync: state.stopWaveSync,
    run: state.run,
    snapshot: state.snapshot,
    localControlOverride: state.localControlOverride,
    pendingRemoteAttachControllerId: state.pendingRemoteAttachControllerId,
  };
}

/**
 * スタッフの確認が要る保留。付いたときにマスターをOFFにし、マスターを手でONにしたときに外す。
 * 付くのは上映画面の読み込み・セッション切替・素材の版の変更のときだけ。
 * ほかの保留（通信断・同期待ち・認証切れ・操作画面不在・保存失敗・対象セッション不一致）は
 * 自動発話を止めるだけでマスターはOFFにせず、解消すればそのまま自動発話を再開する。
 */
const CONFIRMATION_HOLD_REASONS: readonly NovaAutoHoldReason[] = [
  "INITIAL_OR_RECONNECTED",
  "MANIFEST_CHANGED",
];

function addHoldReason(
  reasons: NovaAutoHoldReason[],
  reason: NovaAutoHoldReason
): NovaAutoHoldReason[] {
  if (reasons.includes(reason)) return reasons;
  return [...reasons, reason];
}

function removeHoldReason(
  reasons: NovaAutoHoldReason[],
  reason: NovaAutoHoldReason
): NovaAutoHoldReason[] {
  return reasons.filter((r) => r !== reason);
}

function getIdleFilename(manifest: NovaManifest, idleId: NovaIdleId): string {
  return (
    manifest.idles.find((i) => i.idleId === idleId)?.filename ??
    manifest.idles[0]?.filename ??
    "IDLE_NORMAL.mp4"
  );
}

/** A paused, interrupted, or later Q05 cue must never be replaced by a timeout notification. */
function canInterruptForTimeout(state: NovaEngineState): boolean {
  return isFinalTransmissionTimeout(state.snapshot) &&
    (state.mediaState === "PLAYING" || state.mediaState === "PREPARING") &&
    state.activeCueId !== null &&
    NOVA_CUE_IDS.indexOf(state.activeCueId) < NOVA_CUE_IDS.indexOf("Q05_SOURCE");
}

/**
 * 単一の再生要求入口 requestCue(state, cueId, cause, options)。
 * 手動クリックとAUTO発火の競合（T05）を直列化し、PREPARINGまたはPLAYING中は重複要求を拒否する。
 */
export function requestCue(
  state: NovaEngineState,
  params: {
    cueId: NovaCueId;
    cause: NovaPlayCause;
    nowMs: number;
    playbackId?: string;
    interruptCurrent?: boolean;
    startPositionSec?: number;
    manualWithoutServerConfirm?: boolean;
  }
): {
  state: NovaEngineState;
  accepted: boolean;
  reason?: string;
  playbackId: string | null;
  effects: NovaMediaEffect[];
} {
  const { cueId, cause, nowMs, interruptCurrent, startPositionSec, manualWithoutServerConfirm } = params;
  const timeoutJump = cueId === "Q05_SOURCE" && interruptCurrent && canInterruptForTimeout(state);

  if (!state.assetsReady) {
    return {
      state,
      accepted: false,
      reason: "素材が未準備のため再生できません（上映画面またはセットアップで素材を読み込んでください）。",
      playbackId: null,
      effects: [],
    };
  }

  if (state.mediaState === "RECOVERY") {
    return {
      state,
      accepted: false,
      reason: "再読み込み復旧の確認待ち（RECOVERY）のため再生できません。",
      playbackId: null,
      effects: [],
    };
  }

  // Serialize playback; explicit interruptions also cover the Server's time-limit jump to Q05.
  if (
    (state.mediaState === "PREPARING" || state.mediaState === "PLAYING" || state.mediaState === "PAUSED") &&
    !interruptCurrent
  ) {
    return {
      state,
      accepted: false,
      reason: `現在 ${state.activeCueId ?? "別動画"} を再生または準備中のため、重複再生を抑止しました。`,
      playbackId: null,
      effects: [],
    };
  }

  const cueItem = findCueManifestItem(state.manifest, cueId);
  if (!cueItem) {
    return {
      state,
      accepted: false,
      reason: `未知の cueId です: ${cueId}`,
      playbackId: null,
      effects: [],
    };
  }

  if (cueId === "Q05_COUNTDOWN" && !state.manifest.countdownSyncEnabled) {
    return {
      state,
      accepted: false,
      reason: "停止波カウントダウン（Q05_COUNTDOWN）はこのマニフェストでは無効です。",
      playbackId: null,
      effects: [],
    };
  }

  const evalItem = state.evaluations[cueId];

  // Auto-specific strict guardrails
  if (cause === "AUTO") {
    if (!(NOVA_AUTO_CUE_IDS as readonly string[]).includes(cueId)) {
      return {
        state,
        accepted: false,
        reason: `${cueId} は自動発話の対象外です。`,
        playbackId: null,
        effects: [],
      };
    }
    if (!state.masterAutoArmed || state.autoHoldReasons.length > 0) {
      return {
        state,
        accepted: false,
        reason: "AUTOマスターが解除または保留中のため自動発話を抑止しました。",
        playbackId: null,
        effects: [],
      };
    }
    if (!state.cueAutoEnabled[cueId as NovaAutoAllowedCueId]) {
      return {
        state,
        accepted: false,
        reason: `${cueId} の個別AUTOがOFFです。`,
        playbackId: null,
        effects: [],
      };
    }
    if (state.mediaState !== "IDLE" && !timeoutJump) {
      return {
        state,
        accepted: false,
        reason: `現在 IDLE ではないため (${state.mediaState}) 自動発話を抑止しました。`,
        playbackId: null,
        effects: [],
      };
    }
    if (!evalItem || evalItem.candidateStatus !== "ELIGIBLE" || !evalItem.canAutoPlay) {
      return {
        state,
        accepted: false,
        reason: `${cueId} の自動発話条件が成立していません。`,
        playbackId: null,
        effects: [],
      };
    }
  } else {
    // Manual / Replay guardrails for venue and device recovery confirmation gates.
    if (cueItem.requiresStaffConfirmation && !state.localGates[cueItem.requiresStaffConfirmation]) {
      return {
        state,
        accepted: false,
        reason: `${cueId} の再生前に必須のスタッフ現場確認チェック（${cueItem.requiresStaffConfirmation}）を完了してください。`,
        playbackId: null,
        effects: [],
      };
    }
    if (
      cueId === "Q05_SUCCESS" &&
      (!state.snapshot || state.snapshot.gameClearedAt === null) &&
      !state.localGates.q05ManualSuccessWithoutServerConfirmed &&
      !manualWithoutServerConfirm
    ) {
      return {
        state,
        accepted: false,
        reason:
          "Serverの gameClearedAt が未確認です。通信断等で現場判断により手動再生する場合は「Server未確認で手動完了再生」を確認してください。",
        playbackId: null,
        effects: [],
      };
    }
  }

  // Mark any currently active entry as INTERRUPTED if interruptCurrent was requested
  const updatedEntries = state.run.entries.map((entry) => {
    if (
      entry.playbackId === state.activePlaybackId &&
      (entry.status === "RESERVED" || entry.status === "STARTED")
    ) {
      return {
        ...entry,
        status: "INTERRUPTED" as const,
        endedAt: nowMs,
        lastPositionSec: state.currentTimeSec,
        note: "別キューの割り込み再生により中断",
      };
    }
    return entry;
  });

  const playbackId =
    params.playbackId ??
    `pb-${cueId}-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;

  const newEntry = {
    cueId,
    playbackId,
    status: "RESERVED" as const,
    cause,
    startedAt: null,
    endedAt: null,
    ...(typeof startPositionSec === "number" ? { lastPositionSec: startPositionSec } : {}),
  };

  const nextRun: NovaRun = {
    ...state.run,
    revision: state.run.revision + 1,
    selectedCueId: cueId,
    localShowStartedAt:
      cueId === "Q01_INTRO" && state.run.localShowStartedAt === null
        ? nowMs
        : state.run.localShowStartedAt,
    entries: [...updatedEntries, newEntry],
  };

  const nextState = recomputeDerivedState(
    {
      ...state,
      mediaState: "PREPARING",
      activeCueId: cueId,
      activePlaybackId: playbackId,
      currentTimeSec: startPositionSec ?? 0,
      durationSec: cueItem.expectedDurationSec,
      blockedReason: null,
      lastPersistedPositionSec: startPositionSec ?? 0,
      run: nextRun,
    },
    nowMs
  );

  const effects: NovaMediaEffect[] = [
    {
      kind: "PERSIST_RUN",
      run: nextState.run,
    },
    {
      kind: "LOAD_AND_PLAY_CUE",
      playerEpoch: nextState.playerEpoch,
      cueId,
      playbackId,
      filename: cueItem.filename,
      startPositionSec,
      afterIdleId: cueItem.afterIdleId,
    },
  ];

  return {
    state: nextState,
    accepted: true,
    playbackId,
    effects,
  };
}

/**
 * 次の台詞がAUTO対象で条件成立していれば開始する。Serverの時間切れ時だけQ05へ割り込む。
 */
export function maybeTriggerAutoCue(
  state: NovaEngineState,
  nowMs: number
): { state: NovaEngineState; effects: NovaMediaEffect[] } {
  if (
    !state.assetsReady ||
    !state.masterAutoArmed ||
    state.autoHoldReasons.length > 0
  ) {
    return { state, effects: [] };
  }

  if (canInterruptForTimeout(state) && state.evaluations.Q05_SOURCE.canAutoPlay) {
    const res = requestCue(state, {
      cueId: "Q05_SOURCE", cause: "AUTO", nowMs, interruptCurrent: true,
    });
    return { state: res.state, effects: res.effects };
  }

  if (state.mediaState !== "IDLE") return { state, effects: [] };

  for (const cueId of NOVA_CUE_IDS) {
    if (cueId !== state.nextCandidateCueId) continue;
    if (!(NOVA_AUTO_CUE_IDS as readonly string[]).includes(cueId)) {
      continue;
    }
    const autoCueId = cueId as NovaAutoAllowedCueId;
    const ev = state.evaluations[autoCueId];
    if (ev?.candidateStatus === "CONSUMED" || ev?.candidateStatus === "EXPIRED") {
      continue;
    }
    if (ev && ev.canAutoPlay && ev.candidateStatus === "ELIGIBLE") {
      const res = requestCue(state, {
        cueId: autoCueId,
        cause: "AUTO",
        nowMs,
      });
      if (res.accepted) {
        return { state: res.state, effects: res.effects };
      }
    }
  }

  return { state, effects: [] };
}

export function handleCommandEnvelope(
  state: NovaEngineState,
  envelope: NovaCommandEnvelope,
  nowMs: number,
  options?: { bypassExpectedRevision?: boolean }
): {
  state: NovaEngineState;
  result: NovaCommandResult;
  effects: NovaMediaEffect[];
} {
  // Deduplicate by commandId (T11)
  const existing = state.processedCommandResults[envelope.commandId];
  if (existing) {
    return {
      state,
      result: existing,
      effects: [],
    };
  }

  if (
    !options?.bypassExpectedRevision &&
    envelope.expectedRevision !== state.run.revision &&
    envelope.intent.kind !== "EMERGENCY_ESC" &&
    envelope.intent.kind !== "STOP_TO_IDLE" &&
    envelope.intent.kind !== "PAUSE" &&
    envelope.intent.kind !== "TIMER_CONTROL"
  ) {
    const staleResult: NovaCommandResult = {
      commandId: envelope.commandId,
      accepted: false,
      revision: state.run.revision,
      reason: `古い画面状態からの操作のため拒否しました (expectedRevision=${envelope.expectedRevision}, actual=${state.run.revision})`,
    };
    return {
      state: {
        ...state,
        processedCommandResults: {
          ...state.processedCommandResults,
          [envelope.commandId]: staleResult,
        },
      },
      result: staleResult,
      effects: [],
    };
  }

  const { intent } = envelope;
  let nextState = state;
  let effects: NovaMediaEffect[] = [];
  let accepted = true;
  let reason: string | undefined;
  let playbackId: string | null = null;

  switch (intent.kind) {
    case "PLAY": {
      const playRes = requestCue(state, {
        cueId: intent.cueId,
        cause: "MANUAL",
        nowMs,
        interruptCurrent: intent.interruptCurrent,
        manualWithoutServerConfirm: intent.manualWithoutServerConfirm,
      });
      nextState = playRes.state;
      effects = playRes.effects;
      accepted = playRes.accepted;
      reason = playRes.reason;
      playbackId = playRes.playbackId;
      break;
    }

    case "REPLAY": {
      const replayRes = requestCue(state, {
        cueId: intent.cueId,
        cause: "REPLAY",
        nowMs,
        interruptCurrent: true,
      });
      nextState = replayRes.state;
      effects = replayRes.effects;
      accepted = replayRes.accepted;
      reason = replayRes.reason;
      playbackId = replayRes.playbackId;
      break;
    }

    case "PAUSE": {
      if (state.mediaState !== "PLAYING" || !state.activePlaybackId) {
        accepted = false;
        reason = "再生中の動画がありません。";
      } else {
        nextState = {
          ...state,
          mediaState: "PAUSED",
          run: {
            ...state.run,
            revision: state.run.revision + 1,
          },
        };
        effects = [
          {
            kind: "PAUSE_ACTIVE",
            playerEpoch: state.playerEpoch,
            playbackId: state.activePlaybackId,
          },
          {
            kind: "PERSIST_RUN",
            run: nextState.run,
          },
        ];
      }
      break;
    }

    case "RESUME": {
      if (state.mediaState !== "PAUSED" || !state.activePlaybackId) {
        accepted = false;
        reason = "一時停止中の動画がありません。";
      } else {
        nextState = {
          ...state,
          mediaState: "PLAYING",
          run: {
            ...state.run,
            revision: state.run.revision + 1,
          },
        };
        effects = [
          {
            kind: "RESUME_ACTIVE",
            playerEpoch: state.playerEpoch,
            playbackId: state.activePlaybackId,
          },
          {
            kind: "PERSIST_RUN",
            run: nextState.run,
          },
        ];
      }
      break;
    }

    case "STOP_TO_IDLE":
    case "EMERGENCY_ESC": {
      const updatedEntries = state.run.entries.map((e) => {
        if (
          e.playbackId === state.activePlaybackId &&
          (e.status === "RESERVED" || e.status === "STARTED")
        ) {
          return {
            ...e,
            status: "INTERRUPTED" as const,
            endedAt: nowMs,
            lastPositionSec: state.currentTimeSec,
            note:
              intent.kind === "EMERGENCY_ESC"
                ? "緊急停止（Esc / 待機戻し＋AUTO解除）"
                : "手動で待機画面へ戻し",
          };
        }
        return e;
      });

      const nextRun: NovaRun = {
        ...state.run,
        revision: state.run.revision + 1,
        entries: updatedEntries,
      };

      nextState = recomputeDerivedState(
        {
          ...state,
          mediaState: state.assetsReady ? "IDLE" : "SETUP",
          activeCueId: null,
          activePlaybackId: null,
          currentTimeSec: 0,
          blockedReason: null,
          masterAutoArmed: false,
          run: nextRun,
        },
        nowMs
      );

      effects = [
        {
          kind: "PERSIST_RUN",
          run: nextState.run,
        },
        {
          kind: "STOP_AND_SHOW_IDLE",
          playerEpoch: nextState.playerEpoch,
          idleId: nextState.activeIdleId,
          filename: getIdleFilename(nextState.manifest, nextState.activeIdleId),
        },
      ];
      break;
    }

    case "SKIP": {
      const skipEntry = {
        cueId: intent.cueId,
        playbackId: `skip-${intent.cueId}-${nowMs}`,
        status: "SKIPPED" as const,
        cause: "MANUAL" as const,
        startedAt: nowMs,
        endedAt: nowMs,
        note: intent.reason ?? "スタッフ手動スキップ",
      };
      const nextRun: NovaRun = {
        ...state.run,
        revision: state.run.revision + 1,
        entries: [...state.run.entries, skipEntry],
      };
      nextState = recomputeDerivedState(
        {
          ...state,
          run: nextRun,
        },
        nowMs
      );
      const autoCheck = maybeTriggerAutoCue(nextState, nowMs);
      nextState = autoCheck.state;
      effects = [{ kind: "PERSIST_RUN", run: nextState.run }, ...autoCheck.effects];
      break;
    }

    case "SELECT_CUE": {
      if (!NOVA_CUE_IDS.includes(intent.cueId)) {
        accepted = false;
        reason = "不正な cueId です。";
      } else {
        const nextRun: NovaRun = {
          ...state.run,
          revision: state.run.revision + 1,
          selectedCueId: intent.cueId,
        };
        nextState = recomputeDerivedState(
          {
            ...state,
            run: nextRun,
          },
          nowMs
        );
        effects = [{ kind: "PERSIST_RUN", run: nextState.run }];
      }
      break;
    }

    case "SET_CUE_AUTO": {
      nextState = recomputeDerivedState(
        {
          ...state,
          cueAutoEnabled: {
            ...state.cueAutoEnabled,
            [intent.cueId]: intent.enabled,
          },
          run: {
            ...state.run,
            revision: state.run.revision + 1,
          },
        },
        nowMs
      );
      const autoCheck = maybeTriggerAutoCue(nextState, nowMs);
      nextState = autoCheck.state;
      effects = [{ kind: "PERSIST_RUN", run: nextState.run }, ...autoCheck.effects];
      break;
    }

    case "SET_MASTER_AUTO": {
      if (intent.armed) {
        // Explicit staff arm clears the confirmation holds if no other hold is active
        const clearedHolds = state.autoHoldReasons.filter(
          (r) => !CONFIRMATION_HOLD_REASONS.includes(r)
        );
        if (clearedHolds.length > 0) {
          accepted = false;
          reason = `保留理由 (${clearedHolds.join(", ")}) が解消されていないため AUTO を有効化できません。`;
          break;
        }
        nextState = recomputeDerivedState(
          {
            ...state,
            masterAutoArmed: true,
            autoHoldReasons: [],
            run: {
              ...state.run,
              revision: state.run.revision + 1,
            },
          },
          nowMs
        );
        const autoCheck = maybeTriggerAutoCue(nextState, nowMs);
        nextState = autoCheck.state;
        effects = [{ kind: "PERSIST_RUN", run: nextState.run }, ...autoCheck.effects];
      } else {
        nextState = recomputeDerivedState(
          {
            ...state,
            masterAutoArmed: false,
            run: {
              ...state.run,
              revision: state.run.revision + 1,
            },
          },
          nowMs
        );
        effects = [{ kind: "PERSIST_RUN", run: nextState.run }];
      }
      break;
    }

    case "SET_LOCAL_GATE": {
      const nextGates: NovaLocalGates = {
        ...state.localGates,
        [intent.gate]: intent.confirmed,
      };
      nextState = recomputeDerivedState(
        {
          ...state,
          localGates: nextGates,
          run: {
            ...state.run,
            revision: state.run.revision + 1,
          },
        },
        nowMs
      );
      const autoCheck = maybeTriggerAutoCue(nextState, nowMs);
      nextState = autoCheck.state;
      effects = [{ kind: "PERSIST_RUN", run: nextState.run }, ...autoCheck.effects];
      break;
    }

    case "RECOVER_DECISION": {
      const targetCueId = intent.cueId;
      const cleanedEntries = state.run.entries.map((entry) => {
        if (
          entry.cueId === targetCueId &&
          (entry.status === "RESERVED" || entry.status === "STARTED")
        ) {
          if (intent.decision === "MARK_COMPLETED") {
            return {
              ...entry,
              status: "COMPLETED" as const,
              endedAt: nowMs,
              note: "再読み込み後のスタッフ確認により再生済みとして確定",
            };
          }
          return {
            ...entry,
            status: "INTERRUPTED" as const,
            endedAt: nowMs,
            note: `再読み込み復旧操作 (${intent.decision}) により旧エントリ終了`,
          };
        }
        return entry;
      });

      const baseClearedState = recomputeDerivedState(
        {
          ...state,
          mediaState: state.assetsReady ? "IDLE" : "SETUP",
          recoveryCueId: null,
          blockedReason: null,
          run: {
            ...state.run,
            revision: state.run.revision + 1,
            entries: cleanedEntries,
          },
        },
        nowMs
      );

      if (intent.decision === "MARK_COMPLETED") {
        nextState = baseClearedState;
        effects = [
          { kind: "PERSIST_RUN", run: nextState.run },
          ...(nextState.assetsReady
            ? [
                {
                  kind: "STOP_AND_SHOW_IDLE" as const,
                  playerEpoch: nextState.playerEpoch,
                  idleId: nextState.activeIdleId,
                  filename: getIdleFilename(nextState.manifest, nextState.activeIdleId),
                },
              ]
            : []),
        ];
      } else {
        const startSec =
          intent.decision === "RESUME_POSITION" ? state.recoveryLastPositionSec : 0;
        const playRes = requestCue(baseClearedState, {
          cueId: targetCueId,
          cause: "REPLAY",
          nowMs,
          startPositionSec: startSec,
        });
        nextState = playRes.state;
        effects = playRes.effects;
        accepted = playRes.accepted;
        reason = playRes.reason;
        playbackId = playRes.playbackId;
      }
      break;
    }

    case "CLEAR_BLOCKED": {
      nextState = recomputeDerivedState(
        {
          ...state,
          mediaState: state.assetsReady ? "IDLE" : "SETUP",
          activeCueId: null,
          activePlaybackId: null,
          blockedReason: null,
          run: {
            ...state.run,
            revision: state.run.revision + 1,
          },
        },
        nowMs
      );
      effects = [
        { kind: "PERSIST_RUN", run: nextState.run },
        ...(nextState.assetsReady
          ? [
              {
                kind: "STOP_AND_SHOW_IDLE" as const,
                playerEpoch: nextState.playerEpoch,
                idleId: nextState.activeIdleId,
                filename: getIdleFilename(nextState.manifest, nextState.activeIdleId),
              },
            ]
          : []),
      ];
      break;
    }

    case "MARK_SHOW_STARTED": {
      nextState = recomputeDerivedState(
        {
          ...state,
          run: {
            ...state.run,
            revision: state.run.revision + 1,
            localShowStartedAt: intent.startedAt,
          },
        },
        nowMs
      );
      effects = [{ kind: "PERSIST_RUN", run: nextState.run }];
      break;
    }

    case "TIMER_CONTROL": {
      accepted = true;
      break;
    }

    case "SWITCH_SESSION": {
      // Handled via switchEngineSession helper so caller can pass restored run if applicable
      accepted = false;
      reason = "SWITCH_SESSION は switchEngineSession 経由で実行してください。";
      break;
    }
  }

  const result: NovaCommandResult = {
    commandId: envelope.commandId,
    accepted,
    revision: nextState.run.revision,
    ...(reason ? { reason } : {}),
    ...(playbackId ? { playbackId } : {}),
  };

  nextState = {
    ...nextState,
    processedCommandResults: {
      ...nextState.processedCommandResults,
      [envelope.commandId]: result,
    },
  };

  return { state: nextState, result, effects };
}

/**
 * セッション切替（T13）:
 * 旧sessionの再生中台詞を停止してINTERRUPTEDで確定・保存し、playerEpochを更新して遅延イベントを無効化する。
 * AUTOは必ず解除（INITIAL_OR_RECONNECTED保留）する。
 */
export function switchEngineSession(
  state: NovaEngineState,
  params: {
    newSessionId: string;
    restoredRun: NovaRun | null;
    newPlayerEpoch?: string;
    nowMs: number;
  }
): {
  state: NovaEngineState;
  oldRunFinalized: NovaRun;
  effects: NovaMediaEffect[];
} {
  const { newSessionId, restoredRun, nowMs } = params;
  const newPlayerEpoch =
    params.newPlayerEpoch ??
    `epoch-${nowMs}-${Math.random().toString(36).slice(2, 8)}`;

  const finalizedOldEntries = state.run.entries.map((entry) => {
    if (entry.status === "RESERVED" || entry.status === "STARTED") {
      return {
        ...entry,
        status: "INTERRUPTED" as const,
        endedAt: nowMs,
        lastPositionSec: state.currentTimeSec,
        note: `セッション切替 (${state.run.sessionId} -> ${newSessionId}) により停止`,
      };
    }
    return entry;
  });

  const oldRunFinalized: NovaRun = {
    ...state.run,
    revision: state.run.revision + 1,
    entries: finalizedOldEntries,
  };

  const nextRun =
    restoredRun ??
    createNewNovaRun({
      sessionId: newSessionId,
      manifestVersion: state.manifest.manifestVersion,
    });

  const unfinished = findUnfinishedEntryOnReload(nextRun);

  const nextState = recomputeDerivedState(
    {
      ...state,
      playerEpoch: newPlayerEpoch,
      mediaState: unfinished ? "RECOVERY" : state.assetsReady ? "IDLE" : "SETUP",
      activeCueId: null,
      activePlaybackId: null,
      activeIdleId: "IDLE_NORMAL",
      currentTimeSec: 0,
      durationSec: 0,
      blockedReason: unfinished
        ? `復元したセッション (${newSessionId}) に未完了の再生 (${unfinished.cueId}) があります。`
        : null,
      recoveryCueId: unfinished ? unfinished.cueId : null,
      recoveryLastPositionSec: unfinished?.lastPositionSec ?? 0,
      masterAutoArmed: false,
      cueAutoEnabled: createDefaultCueAutoEnabled(),
      autoHoldReasons: ["INITIAL_OR_RECONNECTED"],
      localGates: createInitialLocalGates(),
      run: nextRun,
      snapshot:
        state.snapshot && state.snapshot.sessionId === newSessionId
          ? state.snapshot
          : null,
      processedCommandResults: {},
      lastPersistedPositionSec: 0,
    },
    nowMs
  );

  const effects: NovaMediaEffect[] = [
    { kind: "PERSIST_RUN", run: oldRunFinalized },
    { kind: "PERSIST_RUN", run: nextState.run },
  ];

  if (nextState.assetsReady && !unfinished) {
    effects.push({
      kind: "STOP_AND_SHOW_IDLE",
      playerEpoch: nextState.playerEpoch,
      idleId: "IDLE_NORMAL",
      filename: getIdleFilename(nextState.manifest, "IDLE_NORMAL"),
    });
  }

  return {
    state: nextState,
    oldRunFinalized,
    effects,
  };
}

/**
 * メディア要素からのコールバック処理（T07, T13）。
 * playerEpoch と playbackId が現在値と一致しない遅延イベントは無視する。
 */
export function handleMediaLifecycleEvent(
  state: NovaEngineState,
  event:
    | {
        kind: "MEDIA_PLAYING";
        playerEpoch: string;
        playbackId: string;
        durationSec: number;
        nowMs: number;
      }
    | {
        kind: "MEDIA_PROGRESS";
        playerEpoch: string;
        playbackId: string;
        currentTimeSec: number;
        durationSec: number;
        nowMs: number;
      }
    | {
        kind: "MEDIA_ENDED";
        playerEpoch: string;
        playbackId: string;
        nowMs: number;
      }
    | {
        kind: "MEDIA_BLOCKED";
        playerEpoch: string;
        playbackId: string;
        reason: string;
        nowMs: number;
      }
): {
  state: NovaEngineState;
  accepted: boolean;
  effects: NovaMediaEffect[];
} {
  if (
    event.playerEpoch !== state.playerEpoch ||
    event.playbackId !== state.activePlaybackId
  ) {
    return { state, accepted: false, effects: [] };
  }

  switch (event.kind) {
    case "MEDIA_PLAYING": {
      const updatedEntries = state.run.entries.map((e) => {
        if (e.playbackId === event.playbackId) {
          return {
            ...e,
            status: "STARTED" as const,
            startedAt: e.startedAt ?? event.nowMs,
          };
        }
        return e;
      });
      const nextRun: NovaRun = {
        ...state.run,
        revision: state.run.revision + 1,
        entries: updatedEntries,
      };
      const nextState = recomputeDerivedState(
        {
          ...state,
          mediaState: "PLAYING",
          durationSec: event.durationSec > 0 ? event.durationSec : state.durationSec,
          blockedReason: null,
          run: nextRun,
        },
        event.nowMs
      );
      return {
        state: nextState,
        accepted: true,
        effects: [{ kind: "PERSIST_RUN", run: nextState.run }],
      };
    }

    case "MEDIA_PROGRESS": {
      const shouldPersistPosition =
        Math.abs(event.currentTimeSec - state.lastPersistedPositionSec) >= 1.0;

      if (!shouldPersistPosition) {
        return {
          state: {
            ...state,
            currentTimeSec: event.currentTimeSec,
            durationSec: event.durationSec > 0 ? event.durationSec : state.durationSec,
          },
          accepted: true,
          effects: [],
        };
      }

      const updatedEntries = state.run.entries.map((e) => {
        if (e.playbackId === event.playbackId && e.status === "STARTED") {
          return {
            ...e,
            lastPositionSec: Math.round(event.currentTimeSec * 10) / 10,
          };
        }
        return e;
      });
      const nextRun: NovaRun = {
        ...state.run,
        entries: updatedEntries,
      };
      const nextState: NovaEngineState = {
        ...state,
        currentTimeSec: event.currentTimeSec,
        durationSec: event.durationSec > 0 ? event.durationSec : state.durationSec,
        lastPersistedPositionSec: event.currentTimeSec,
        run: nextRun,
      };
      return {
        state: nextState,
        accepted: true,
        effects: [{ kind: "PERSIST_RUN", run: nextState.run }],
      };
    }

    case "MEDIA_ENDED": {
      const finishedCueId = state.activeCueId;
      const cueDef = finishedCueId
        ? findCueManifestItem(state.manifest, finishedCueId)
        : null;
      const nextIdleId: NovaIdleId = cueDef?.afterIdleId ?? state.activeIdleId;

      const updatedEntries = state.run.entries.map((e) => {
        if (e.playbackId === event.playbackId) {
          return {
            ...e,
            status: "COMPLETED" as const,
            startedAt: e.startedAt ?? event.nowMs,
            endedAt: event.nowMs,
            lastPositionSec: state.durationSec,
          };
        }
        return e;
      });

      const nextRun: NovaRun = {
        ...state.run,
        revision: state.run.revision + 1,
        entries: updatedEntries,
      };

      let nextState = recomputeDerivedState(
        {
          ...state,
          mediaState: "IDLE",
          activeCueId: null,
          activePlaybackId: null,
          activeIdleId: nextIdleId,
          currentTimeSec: 0,
          blockedReason: null,
          run: nextRun,
        },
        event.nowMs
      );

      const effects: NovaMediaEffect[] = [
        { kind: "PERSIST_RUN", run: nextState.run },
        {
          kind: "STOP_AND_SHOW_IDLE",
          playerEpoch: nextState.playerEpoch,
          idleId: nextIdleId,
          filename: getIdleFilename(nextState.manifest, nextIdleId),
        },
      ];

      // After returning to IDLE, check if an AUTO cue (e.g. Q04_TRACE unlocked while Q03_REPAIR was playing: T06) is now eligible!
      const autoCheck = maybeTriggerAutoCue(nextState, event.nowMs);
      nextState = autoCheck.state;
      effects.push(...autoCheck.effects);

      return {
        state: nextState,
        accepted: true,
        effects,
      };
    }

    case "MEDIA_BLOCKED": {
      const updatedEntries = state.run.entries.map((e) => {
        if (e.playbackId === event.playbackId) {
          return {
            ...e,
            status: "FAILED" as const,
            endedAt: event.nowMs,
            note: event.reason,
          };
        }
        return e;
      });
      const nextRun: NovaRun = {
        ...state.run,
        revision: state.run.revision + 1,
        entries: updatedEntries,
      };
      const nextState = recomputeDerivedState(
        {
          ...state,
          mediaState: "BLOCKED",
          activeCueId: null,
          activePlaybackId: null,
          blockedReason: event.reason,
          run: nextRun,
        },
        event.nowMs
      );
      return {
        state: nextState,
        accepted: true,
        effects: [{ kind: "PERSIST_RUN", run: nextState.run }],
      };
    }
  }
}

/**
 * Serverからのスナップショット更新を上映エンジンに適用する（T04, T08, T09, T13）。
 * - 別sessionIdが届いた場合は自動切替せず SESSION_SWITCH_PENDING 保留にして自動発話を止める。
 *   マスターはOFFにしない。同じsessionIdに戻れば保留が外れて再開する。
 * - 初回接続・再接続の同期も通常の同期と同じに扱う。同じセッションのままなら、切れている間に
 *   条件が揃った次の台詞を1つずつ順に再生する。過ぎたフェーズの台詞は EXPIRED になり再生しない。
 */
export function applyServerSnapshot(
  state: NovaEngineState,
  snapshot: NovaSnapshot,
  options: {
    nowMs: number;
  }
): {
  state: NovaEngineState;
  sessionMismatchDetected: boolean;
  effects: NovaMediaEffect[];
} {
  const { nowMs } = options;

  // Check if the incoming snapshot belongs to a different session than the active run (when run already has entries or active session)
  const isDifferentSession =
    state.run.sessionId !== "local-manual-session" &&
    state.run.sessionId !== snapshot.sessionId;

  if (isDifferentSession) {
    const holds = addHoldReason(state.autoHoldReasons, "SESSION_SWITCH_PENDING");
    const nextState = recomputeDerivedState(
      {
        ...state,
        snapshot,
        autoHoldReasons: holds,
      },
      nowMs
    );
    return {
      state: nextState,
      sessionMismatchDetected: true,
      effects: [],
    };
  }

  // If the run was still on the placeholder "local-manual-session" and has no played entries yet, adopt the server sessionId seamlessly
  let updatedRun = state.run;
  if (
    state.run.sessionId === "local-manual-session" &&
    state.run.entries.length === 0
  ) {
    updatedRun = {
      ...state.run,
      sessionId: snapshot.sessionId,
      runId: `${snapshot.sessionId}:${state.run.runId.split(":").pop() ?? "init"}`,
    };
  }

  let holds = removeHoldReason(state.autoHoldReasons, "DISCONNECTED");
  holds = removeHoldReason(holds, "SYNC_TIMEOUT");
  holds = removeHoldReason(holds, "SESSION_SWITCH_PENDING");

  const followed = followServerPhase(
    { ...state, snapshot, run: updatedRun, autoHoldReasons: holds },
    snapshot,
    nowMs
  );
  let nextState = recomputeDerivedState(followed.state, nowMs);

  const autoCheck = maybeTriggerAutoCue(nextState, nowMs);
  nextState = autoCheck.state;

  return {
    state: nextState,
    sessionMismatchDetected: false,
    effects: [...followed.effects, ...autoCheck.effects],
  };
}

/**
 * 台詞が前提にしている Server の段階。Staff がこれより前へ段階を戻したら、その台詞は未再生に戻す。
 * Q02 を流すことは解析へ進むことなので、観測中に流せても前提は ANALYSIS とする。
 */
const CUE_SERVER_PHASE: Partial<Record<NovaCueId, Phase>> = {
  Q02_ANALYSIS: "ANALYSIS",
  Q05_SEND_GUIDE: "FINAL_TRANSMISSION",
  Q05_COUNTDOWN: "FINAL_TRANSMISSION",
};

/**
 * Server の段階を追い、Staff が段階を戻した（PHASE_REWIND_REQUESTED）ことに気づいたら、戻した段階より
 * 先の台詞を未再生に戻す。流している途中ならその場で止める。次にその段階へ進んだとき、同じ台詞が
 * もう一度流れる。どこから戻したかによらず、NOVA は段階の変化だけで追従する。
 *
 * 段階はゲーム中（ACTIVE）のものだけ追う。最後に見た段階は再生記録と一緒に保存するので、上映画面を
 * 開き直しても戻ったことに気づける。前へ進むだけのときは revision を上げない（操作画面の操作を
 * 古い revision として拒否しないように）。
 */
function followServerPhase(
  state: NovaEngineState,
  snapshot: NovaSnapshot,
  nowMs: number
): { state: NovaEngineState; effects: NovaMediaEffect[] } {
  const last = state.run.lastServerPhase;
  const phase = snapshot.phase;
  if (snapshot.sessionStatus !== "ACTIVE" || last === phase) return { state, effects: [] };
  if (last === undefined || PHASE_ORDER[phase] > PHASE_ORDER[last]) {
    const run = { ...state.run, lastServerPhase: phase };
    return { state: { ...state, run }, effects: [{ kind: "PERSIST_RUN", run }] };
  }

  const reverted = new Set(
    (Object.keys(CUE_SERVER_PHASE) as NovaCueId[]).filter(
      (cueId) => PHASE_ORDER[CUE_SERVER_PHASE[cueId]!] > PHASE_ORDER[phase]
    )
  );
  const stopsActive = state.activeCueId !== null && reverted.has(state.activeCueId);
  const entries = state.run.entries.map((e) => {
    if (!reverted.has(e.cueId) || e.status === "INTERRUPTED" || e.status === "FAILED" || e.status === "REWOUND") return e;
    const playing = e.status === "RESERVED" || e.status === "STARTED";
    return {
      ...e,
      status: "REWOUND" as const,
      endedAt: playing ? nowMs : e.endedAt,
      ...(playing && e.playbackId === state.activePlaybackId ? { lastPositionSec: state.currentTimeSec } : {}),
      note: `Serverの段階が ${last} から ${phase} へ戻されたため未再生に戻した（${e.status}）`,
    };
  });
  const run: NovaRun = {
    ...state.run,
    revision: state.run.revision + 1,
    entries,
    lastServerPhase: phase,
    serverRewinds: [...(state.run.serverRewinds ?? []), { fromPhase: last, toPhase: phase, at: nowMs }],
  };
  if (!stopsActive) {
    return { state: { ...state, run }, effects: [{ kind: "PERSIST_RUN", run }] };
  }
  const stopped: NovaEngineState = {
    ...state,
    run,
    mediaState: state.assetsReady ? "IDLE" : "SETUP",
    activeCueId: null,
    activePlaybackId: null,
    currentTimeSec: 0,
  };
  return {
    state: stopped,
    effects: [
      { kind: "PERSIST_RUN", run },
      {
        kind: "STOP_AND_SHOW_IDLE",
        playerEpoch: stopped.playerEpoch,
        idleId: stopped.activeIdleId,
        filename: getIdleFilename(stopped.manifest, stopped.activeIdleId),
      },
    ],
  };
}

/**
 * 通信断・同期タイムアウト・認証切れ・操作画面消失・保存失敗などの保留理由を更新する（§7.2）。
 * 保留中は自動発話を止める。マスターをOFFにするのは確認が要る保留（CONFIRMATION_HOLD_REASONS）だけ。
 */
export function updateHoldReason(
  state: NovaEngineState,
  reason: NovaAutoHoldReason,
  active: boolean,
  nowMs: number
): NovaEngineState {
  const nextHolds = active
    ? addHoldReason(state.autoHoldReasons, reason)
    : removeHoldReason(state.autoHoldReasons, reason);

  const nextMasterArmed =
    active && CONFIRMATION_HOLD_REASONS.includes(reason)
      ? false
      : state.masterAutoArmed;

  return recomputeDerivedState(
    {
      ...state,
      autoHoldReasons: nextHolds,
      masterAutoArmed: nextMasterArmed,
    },
    nowMs
  );
}

/**
 * 保留理由を更新し、外れたときは止めていた自動発話を再開する。
 * 保留中に条件が揃った台詞は、次の Server 同期を待たずにここで開始する。
 */
export function applyHoldReason(
  state: NovaEngineState,
  reason: NovaAutoHoldReason,
  active: boolean,
  nowMs: number
): { state: NovaEngineState; effects: NovaMediaEffect[] } {
  const next = updateHoldReason(state, reason, active, nowMs);
  if (active) return { state: next, effects: [] };
  return maybeTriggerAutoCue(next, nowMs);
}

/**
 * 素材読み込み完了・音声解放状態の反映
 */
export function setAssetsAndAudioReady(
  state: NovaEngineState,
  params: {
    assetsReady: boolean;
    audioUnlocked?: boolean;
    manifest?: NovaManifest;
    nowMs: number;
  }
): {
  state: NovaEngineState;
  effects: NovaMediaEffect[];
} {
  const nextManifest = params.manifest ?? state.manifest;
  const manifestChanged =
    nextManifest.manifestVersion !== state.run.manifestVersion &&
    state.run.entries.length > 0;

  let holds = state.autoHoldReasons;
  let masterAutoArmed = state.masterAutoArmed;
  if (manifestChanged) {
    holds = addHoldReason(holds, "MANIFEST_CHANGED");
    masterAutoArmed = false;
  }

  const nextMediaState: NovaMediaState =
    state.mediaState === "RECOVERY"
      ? "RECOVERY"
      : params.assetsReady
        ? state.mediaState === "SETUP"
          ? "IDLE"
          : state.mediaState
        : "SETUP";

  const nextState = recomputeDerivedState(
    {
      ...state,
      manifest: nextManifest,
      assetsReady: params.assetsReady,
      audioUnlocked: params.audioUnlocked ?? state.audioUnlocked,
      mediaState: nextMediaState,
      masterAutoArmed,
      autoHoldReasons: holds,
    },
    params.nowMs
  );

  const effects: NovaMediaEffect[] = [];
  if (params.assetsReady && nextMediaState === "IDLE") {
    effects.push({
      kind: "STOP_AND_SHOW_IDLE",
      playerEpoch: nextState.playerEpoch,
      idleId: nextState.activeIdleId,
      filename: getIdleFilename(nextState.manifest, nextState.activeIdleId),
    });
  }

  return { state: nextState, effects };
}
