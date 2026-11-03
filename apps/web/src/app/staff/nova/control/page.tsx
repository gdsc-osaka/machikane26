"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  isCueConsumedInRun,
  summarizeObservations,
} from "@/features/nova/conditions";
import {
  DEFAULT_NOVA_MANIFEST,
  findCueManifestItem,
} from "@/features/nova/cue-manifest";
import {
  createInitialEngineState,
  toPlayerRuntimeSummary,
} from "@/features/nova/engine";
import {
  buildFixtureSnapshot,
  NOVA_FIXTURE_PRESETS,
  type NovaFixturePresetId,
} from "@/features/nova/fixtures";
import {
  NOVA_AUTO_CUE_IDS,
  NOVA_CUE_IDS,
  type NovaAutoAllowedCueId,
  type NovaCommandEnvelope,
  type NovaCommandResult,
  type NovaCueId,
  type NovaIntentPayload,
  type NovaLocalGateKey,
  type NovaPlayerRuntimeSummary,
} from "@/features/nova/model";
import {
  exportRunHistoryJson,
  loadNovaRunForSession,
} from "@/features/nova/run-storage";
import {
  createNovaStaffSocketAdapter,
  shouldPollForQ04Unlock,
  type NovaStaffSocketStatus,
} from "@/features/nova/server-adapter";
import { useNovaTargetSession } from "@/features/nova/use-nova-target-session";
import {
  acquireNovaRoleLock,
  createNovaBroadcastEndpoint,
} from "@/features/nova/window-channel";
import { staffWebSocketEndpoint } from "@/lib/staff-connection";
import { api } from "@/lib/api";
import { useAction } from "@/features/staff/hooks/useAction";
import {
  TIME_LIMIT_ADJUSTMENTS,
  formatTimeLimit,
  timeLimitAdjustable,
  timeLimitAdjustmentLabel,
  timeLimitRemainingSec,
} from "@/features/staff/time-limit";
import { novaServerNow } from "@/features/nova/stop-wave";
import { pendingAutoServerAction, upcomingAutoServerAction } from "@/features/nova/auto-progression";
import { useGameState } from "@/features/staff/hooks/useGameState";
import { useStaffSession } from "@/features/staff/session-management/StaffSessionProvider";
import { CueButton } from "@/features/staff/components/cue/CueButton";
import {
  PROGRESSION,
  cuesUnavailable,
  rewindCues,
  serverCues,
  type ProgressionStep,
  type ServerCue,
} from "@/features/staff/progression";

const LOCAL_GATE_LABELS: Partial<Record<NovaLocalGateKey, string>> = {
  q05TimeLimitRescueConfirmed:
    "【Q05_SOURCE時間救済】制限時間による救済進行としてスタッフが確認済み",
  q05ManualSuccessWithoutServerConfirmed:
    "【通信断時のみ】Serverの gameClearedAt 未確認だが現場判断で Q05_SUCCESS を手動再生する",
};

/** 自動で「未知信号」を送らないと決めた Q02 の鍵。開き直しても送らないよう、このタブに残す */
const AUTO_SERVER_CANCELLED_KEY = "machikane26:nova:auto-server-cancelled:v1";

function readCancelledAutoKeys(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.sessionStorage.getItem(AUTO_SERVER_CANCELLED_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === "string") : [];
  } catch {
    return [];
  }
}

function writeCancelledAutoKeys(keys: readonly string[]): void {
  try {
    window.sessionStorage.setItem(AUTO_SERVER_CANCELLED_KEY, JSON.stringify(keys));
  } catch {
    // 保存できなくても、開いている間は取りやめが効く
  }
}

type StepState = "done" | "playing" | "next" | "waiting" | "expired";

const STEP_STATE_LABELS: Record<StepState, string> = {
  done: "済",
  playing: "再生中",
  next: "次",
  waiting: "待ち",
  expired: "期限切れ",
};

const STEP_STATE_TONES: Record<StepState, string> = {
  done: "bg-slate-800 text-slate-400",
  playing: "bg-cyan-500 text-black",
  next: "bg-emerald-900/80 text-emerald-200",
  waiting: "bg-slate-900 text-slate-400 border border-slate-700",
  expired: "bg-red-950 text-red-300",
};

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function NovaControlPage() {
  const { sessionId: selectedSessionId, holding: selectedSessionHolding } = useNovaTargetSession();
  // 進行表の Server の合図は、進行（/staff/cue）と同じ Staff 接続と判定で押す
  const { session: gameSession, stale: gameStale } = useGameState();
  const { management, fresh: managementFresh, busy: managementBusy } = useStaffSession();
  const [lockDenied, setLockDenied] = useState(false);
  const [playerConnected, setPlayerConnected] = useState(false);
  const [socketStatus, setSocketStatus] =
    useState<NovaStaffSocketStatus>("disconnected");
  const [socketDetail, setSocketDetail] = useState<string | null>(null);
  const [lastCommandResult, setLastCommandResult] =
    useState<NovaCommandResult | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [fixtureSeq, setFixtureSeq] = useState(1);

  const [playerSummary, setPlayerSummary] = useState<NovaPlayerRuntimeSummary>(
    () =>
      toPlayerRuntimeSummary(
        createInitialEngineState({
          sessionId: process.env.NEXT_PUBLIC_SESSION_ID ?? "local-manual-session",
          manifest: DEFAULT_NOVA_MANIFEST,
          existingRun: {
            formatVersion: 1,
            runId: `${process.env.NEXT_PUBLIC_SESSION_ID ?? "local-manual-session"}:init`,
            sessionId: process.env.NEXT_PUBLIC_SESSION_ID ?? "local-manual-session",
            manifestVersion: DEFAULT_NOVA_MANIFEST.manifestVersion,
            revision: 1,
            selectedCueId: "Q01_INTRO",
            localShowStartedAt: null,
            entries: [],
          },
          playerEpoch: "epoch-ssr-init",
          nowMs: 0,
        })
      )
  );

  const playerSummaryRef = useRef(playerSummary);
  useEffect(() => {
    playerSummaryRef.current = playerSummary;
  }, [playerSummary]);

  const senderIdRef = useRef<string>("");
  const endpointRef = useRef<ReturnType<typeof createNovaBroadcastEndpoint> | null>(
    null
  );
  const lockAcquiredRef = useRef<boolean>(false);
  const socketAdapterRef = useRef<ReturnType<
    typeof createNovaStaffSocketAdapter
  > | null>(null);
  const switchRequestRef = useRef<{ key: string; commandId: string; attempts: number; sentAt: number } | null>(null);
  const [switchProblem, setSwitchProblem] = useState<{ key: string; message: string } | null>(null);

  const requestPlayerSync = useCallback(() => {
    socketAdapterRef.current?.requestStateSync();
  }, []);

  const sendIntent = useCallback((intent: NovaIntentPayload, commandId?: string) => {
    const current = playerSummaryRef.current;
    if (intent.kind !== "SWITCH_SESSION" && intent.kind !== "STOP_TO_IDLE" && intent.kind !== "EMERGENCY_ESC"
      && (!selectedSessionId || current.run.sessionId !== selectedSessionId)) return null;
    const envelope: NovaCommandEnvelope = {
      commandId: commandId ?? `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      expectedRevision: current.run.revision,
      intent,
    };
    endpointRef.current?.send({
      type: "INTENT",
      role: "CONTROLLER",
      envelope,
    });
    return envelope.commandId;
  }, [selectedSessionId]);

  useEffect(() => {
    if (!playerConnected) {
      switchRequestRef.current = null;
      return;
    }
    if (!selectedSessionId) return;
    if (playerSummary.run.sessionId === selectedSessionId) {
      switchRequestRef.current = null;
      return;
    }
    const switchKey = `${playerSummary.run.runId}:${selectedSessionId}`;
    if (switchRequestRef.current?.key !== switchKey) {
      switchRequestRef.current = null;
    }
    const attempt = () => {
      if (switchProblem?.key === switchKey) return;
      const previous = switchRequestRef.current;
      if (previous?.key === switchKey && Date.now() - previous.sentAt < 5_000) return;
      if (previous && previous.attempts >= 3) {
        setSwitchProblem({ key: switchKey, message: "セッション切替の応答がありません。上映画面の接続と緊急操作モードを確認し、再試行してください。" });
        return;
      }
      const commandId = sendIntent({
        kind: "SWITCH_SESSION",
        sessionId: selectedSessionId,
        mode: loadNovaRunForSession(selectedSessionId) ? "RESTORE_EXISTING" : "NEW_RUN",
      }, previous?.key === switchKey ? previous.commandId : undefined);
      if (commandId) switchRequestRef.current = { key: switchKey, commandId, attempts: (previous?.attempts ?? 0) + 1, sentAt: Date.now() };
    };
    const initial = window.setTimeout(attempt, 0);
    const timer = window.setInterval(attempt, 1_000);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); };
  }, [playerConnected, playerSummary.run.runId, playerSummary.run.sessionId, selectedSessionId, sendIntent, switchProblem]);

  useEffect(() => {
    endpointRef.current?.send({
      type: "SERVER_HOLD_UPDATE",
      role: "CONTROLLER",
      reason: "SESSION_SWITCH_PENDING",
      active: !selectedSessionId || playerSummary.run.sessionId !== selectedSessionId,
    });
  }, [selectedSessionId, playerSummary.run.sessionId, playerConnected]);

  // Output may reject the first snapshot while its own Staff session check is still pending.
  // Keep requesting a fresh Server state until Output confirms the selected session.
  useEffect(() => {
    if (!playerConnected || !selectedSessionId || socketStatus !== "open"
      || playerSummary.run.sessionId !== selectedSessionId
      || playerSummary.snapshot?.sessionId === selectedSessionId) return;
    const timer = window.setInterval(requestPlayerSync, 2_000);
    return () => window.clearInterval(timer);
  }, [playerConnected, selectedSessionId, socketStatus, playerSummary.run.sessionId,
    playerSummary.snapshot?.sessionId, requestPlayerSync]);

  // Acquire single-controller lock and connect BroadcastChannel to Output window
  useEffect(() => {
    let lockRelease: (() => void) | null = null;
    let cancelled = false;

    if (!senderIdRef.current) {
      senderIdRef.current = `ctrl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    }

    acquireNovaRoleLock("CONTROLLER").then((lock) => {
      if (cancelled) {
        lock.release();
        return;
      }
      if (!lock.acquired) {
        if (!lockAcquiredRef.current) {
          setLockDenied(true);
        }
        return;
      }
      lockAcquiredRef.current = true;
      lockRelease = () => {
        lockAcquiredRef.current = false;
        lock.release();
      };

      const endpoint = createNovaBroadcastEndpoint({
        role: "CONTROLLER",
        senderId: senderIdRef.current,
        onPeerPresenceChange: (connected) => {
          setPlayerConnected(connected);
          if (connected) {
            endpointRef.current?.send({
              type: "ATTACH",
              role: "CONTROLLER",
            });
            requestPlayerSync();
          }
        },
        onMessage: (msg) => {
          if (msg.type === "PLAYER_STATE") {
            playerSummaryRef.current = msg.state;
            setPlayerSummary(msg.state);
            return;
          }
          if (msg.type === "COMMAND_RESULT") {
            setLastCommandResult(msg.result);
            if (msg.result.commandId === switchRequestRef.current?.commandId && !msg.result.accepted
              && msg.result.reason?.includes("ローカル緊急操作モード")) {
              setSwitchProblem({ key: switchRequestRef.current.key, message: msg.result.reason });
            }
            return;
          }
          if (msg.type === "HELLO" && msg.role === "PLAYER") {
            endpointRef.current?.send({
              type: "ATTACH",
              role: "CONTROLLER",
            });
            requestPlayerSync();
          }
        },
      });

      endpointRef.current = endpoint;
      endpoint.send({
        type: "ATTACH",
        role: "CONTROLLER",
      });
      requestPlayerSync();
    });

    return () => {
      cancelled = true;
      endpointRef.current?.close();
      lockRelease?.();
    };
  }, [requestPlayerSync]);

  // Connect to Staff WebSocket if NEXT_PUBLIC_GAME_SERVER_URL is configured
  useEffect(() => {
    if (!selectedSessionId || lockDenied) return;

    const adapter = createNovaStaffSocketAdapter({
      url: staffWebSocketEndpoint(window.location.href),
      sessionId: selectedSessionId,
      callbacks: {
        onSnapshot: (snapshot) => {
          endpointRef.current?.send({
            type: "SERVER_SNAPSHOT",
            role: "CONTROLLER",
            snapshot,
          });
        },
        onStatusChange: (status, detail) => {
          setSocketStatus(status);
          setSocketDetail(detail ?? null);
          if (status === "disconnected") {
            endpointRef.current?.send({
              type: "SERVER_HOLD_UPDATE",
              role: "CONTROLLER",
              reason: "DISCONNECTED",
              active: true,
            });
          } else if (status === "auth_expired") {
            endpointRef.current?.send({
              type: "SERVER_HOLD_UPDATE",
              role: "CONTROLLER",
              reason: "AUTH_EXPIRED",
              active: true,
            });
          } else if (status === "open") {
            requestPlayerSync();
            endpointRef.current?.send({
              type: "SERVER_HOLD_UPDATE",
              role: "CONTROLLER",
              reason: "DISCONNECTED",
              active: false,
            });
            endpointRef.current?.send({
              type: "SERVER_HOLD_UPDATE",
              role: "CONTROLLER",
              reason: "AUTH_EXPIRED",
              active: false,
            });
          }
        },
        onSyncTimeoutChange: (timedOut) => {
          endpointRef.current?.send({
            type: "SERVER_HOLD_UPDATE",
            role: "CONTROLLER",
            reason: "SYNC_TIMEOUT",
            active: timedOut,
          });
        },
      },
    });

    socketAdapterRef.current = adapter;
    return () => {
      adapter.close();
      socketAdapterRef.current = null;
    };
  }, [lockDenied, selectedSessionId, requestPlayerSync]);

  // Depend on primitive values: PLAYER_STATE clones the run every second.
  // An object dependency would restart this two-second timer before it fires.
  const q04Consumed = isCueConsumedInRun(
    playerSummary.run,
    "Q04_TRACE",
    DEFAULT_NOVA_MANIFEST
  );
  const phase = playerSummary.snapshot?.phase ?? null;
  const mediaState = playerSummary.mediaState;

  // 制限時間（Serverの締切）。上映画面と同じServer時刻の推定で数える
  const timeLimitAction = useAction();
  const [timeLimitNow, setTimeLimitNow] = useState<number | null>(null);
  const serverClock = playerSummary.snapshot?.serverClock;
  useEffect(() => {
    const tick = () => setTimeLimitNow(
      novaServerNow(serverClock, performance.timeOrigin + performance.now(), Date.now())
    );
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [serverClock]);
  const interferenceEndsAt = playerSummary.snapshot?.interferenceEndsAt ?? null;
  // 干渉中だけ数える。最終送信へ進んだあとは締切に意味が無いので「終了」と出す
  const serverTimeLimitRemaining = timeLimitNow === null || phase !== "INTERFERENCE"
    ? null
    : timeLimitRemainingSec(interferenceEndsAt, timeLimitNow);
  const serverTimeLimitLabel = serverTimeLimitRemaining !== null
    ? formatTimeLimit(serverTimeLimitRemaining)
    : interferenceEndsAt !== null && (phase === "FINAL_TRANSMISSION" || phase === "FINISHED")
      ? "終了"
      : "--:--";
  const serverTimeLimitAdjustable = timeLimitNow !== null
    && timeLimitAdjustable(phase ?? "", interferenceEndsAt, timeLimitNow);

  // Q02 の開始で「解析開始」、終了で「未知信号」を Server へ送る（auto-progression.ts）。
  // 同じ再生について送るのは1回だけ。失敗したら表示して、進行表からの手動に任せる
  const autoServerAction = useMemo(
    () => pendingAutoServerAction(playerSummary, selectedSessionId),
    [playerSummary, selectedSessionId]
  );
  const sentAutoServerActionsRef = useRef<Set<string>>(new Set());
  const [autoServerDispatch, setAutoServerDispatch] =
    useState<{ label: string; at: string; error: string | null } | null>(null);
  // 「未知信号」は取り消せないので、Q02 を流している間に予告し、送らないことを選べるようにする
  const upcomingAutoAction = useMemo(
    () => upcomingAutoServerAction(playerSummary, selectedSessionId),
    [playerSummary, selectedSessionId]
  );
  const [cancelledAutoKeys, setCancelledAutoKeys] = useState<string[]>(readCancelledAutoKeys);
  const setAutoKeyCancelled = useCallback((key: string, cancelled: boolean) => {
    setCancelledAutoKeys((current) => {
      const next = cancelled ? [...current.filter((k) => k !== key), key].slice(-20) : current.filter((k) => k !== key);
      writeCancelledAutoKeys(next);
      return next;
    });
  }, []);
  useEffect(() => {
    if (!autoServerAction || sentAutoServerActionsRef.current.has(autoServerAction.key)
      || cancelledAutoKeys.includes(autoServerAction.key)) return;
    sentAutoServerActionsRef.current.add(autoServerAction.key);
    const { kind, label } = autoServerAction;
    const send = kind === "startAnalysis" ? api.startAnalysis : api.startInterference;
    const at = () => new Date().toLocaleTimeString("ja-JP");
    send().then(
      () => setAutoServerDispatch({ label, at: at(), error: null }),
      (error: unknown) => setAutoServerDispatch({
        label, at: at(), error: error instanceof Error ? error.message : String(error),
      })
    );
  }, [autoServerAction, cancelledAutoKeys]);
  // 予告中のもの、または流し終えて送るはずだったもののうち、送らないと決めたもの
  const autoNoticeKey = upcomingAutoAction?.key ?? autoServerAction?.key ?? null;
  const autoNoticeCancelled = autoNoticeKey !== null && cancelledAutoKeys.includes(autoNoticeKey);

  const progressionUnavailable = cuesUnavailable({
    stale: gameStale, management, fresh: managementFresh, busy: managementBusy,
  }) || (gameSession !== null && gameSession.global.sessionId !== selectedSessionId);
  const progressionServerCues = gameSession ? serverCues(gameSession, management ?? null, managementFresh) : [];
  const progressionRewinds = gameSession ? rewindCues(gameSession) : [];
  useEffect(() => {
    const shouldPoll = shouldPollForQ04Unlock({
      socketOpen: socketStatus === "open",
      phase,
      q04Consumed,
      mediaState,
    });
    if (!shouldPoll) return;

    const timer = setInterval(() => {
      socketAdapterRef.current?.requestStateSync();
    }, 2000);
    return () => clearInterval(timer);
  }, [mediaState, phase, q04Consumed, socketStatus]);

  // Keyboard shortcuts on Control screen (§3.4):
  // Space: play primary next cue (only when not focused in input/select/textarea/button)
  // Esc: immediate stop to idle + disarm AUTO
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isFormElement =
        tag === "input" ||
        tag === "select" ||
        tag === "textarea" ||
        tag === "button";

      if (e.key === "Escape") {
        e.preventDefault();
        sendIntent({ kind: "EMERGENCY_ESC" });
        return;
      }

      if (e.code === "Space" && !isFormElement) {
        e.preventDefault();
        const candidate =
          playerSummaryRef.current.nextCandidateCueId ??
          playerSummaryRef.current.run.selectedCueId;
        if (candidate) {
          sendIntent({ kind: "PLAY", cueId: candidate });
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sendIntent]);

  // Inject test fixture STATE_SYNC snapshot (for manual/offline verification & acceptance testing)
  const handleInjectFixture = (presetId: NovaFixturePresetId) => {
    if (process.env.NODE_ENV === "production" || socketStatus === "open") return;
    const nextSeq = fixtureSeq + 1;
    setFixtureSeq(nextSeq);
    const snap = buildFixtureSnapshot({
      presetId,
      sessionId: playerSummary.run.sessionId,
      connectionEpoch: "fixture-epoch-1",
      receivedSeq: nextSeq,
      stateVersion: nextSeq,
    });
    endpointRef.current?.send({
      type: "SERVER_SNAPSHOT",
      role: "CONTROLLER",
      snapshot: snap,
    });
  };

  const handleExportRunJson = () => {
    const json = exportRunHistoryJson(playerSummary.run);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `nova-run-${playerSummary.run.sessionId}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const primaryCueId: NovaCueId =
    playerSummary.nextCandidateCueId ??
    playerSummary.run.selectedCueId ??
    "Q01_INTRO";
  const primaryCueItem = useMemo(
    () => findCueManifestItem(DEFAULT_NOVA_MANIFEST, primaryCueId),
    [primaryCueId]
  );
  const primaryEvaluation = playerSummary.evaluations[primaryCueId];

  const activeCueItem = useMemo(
    () =>
      playerSummary.activeCueId
        ? findCueManifestItem(DEFAULT_NOVA_MANIFEST, playerSummary.activeCueId)
        : null,
    [playerSummary.activeCueId]
  );

  const obsSummary = useMemo(
    () => summarizeObservations(playerSummary.snapshot),
    [playerSummary.snapshot]
  );

  if (lockDenied) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-8 text-center text-white">
        <div className="max-w-lg rounded-lg border border-red-500/60 bg-red-950/40 p-6">
          <h1 className="mb-2 text-xl font-bold text-red-300">
            NOVA進行操作画面（Control）が既に別タブで開かれています
          </h1>
          <p className="text-sm text-slate-300">
            二重操作・競合を防ぐため、2つ目の操作画面は読み取り・待機モードで停止しました（Web Locks: machikane-nova-controller）。
            既存の /staff/nova/control タブを使用してください。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-slate-950 p-4 text-slate-100 md:p-6"
      data-testid="nova-control-root"
    >
      <div className="mx-auto max-w-7xl space-y-5">
        {/* ============================================================
            Section 1: Session / Run / Connection / Output Window Status
           ============================================================ */}
        <header className="rounded-xl border border-slate-800 bg-slate-900/90 p-4 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="rounded bg-cyan-500/20 px-2 py-0.5 font-mono text-xs font-bold text-cyan-300">
                  NOVA CONTROL
                </span>
                <h1 className="text-lg font-bold text-white">
                  まちかね祭 NOVA進行用動画プレイヤー（操作画面）
                </h1>
              </div>
              <p className="mt-1 font-mono text-xs text-slate-400">
                sessionId:{" "}
                <strong
                  className="text-white"
                  data-testid="control-session-id"
                >
                  {playerSummary.run.sessionId}
                </strong>{" "}
                | runId: {playerSummary.run.runId} | rev:{" "}
                {playerSummary.run.revision} | Phase:{" "}
                <strong
                  className="text-cyan-300"
                  data-testid="control-phase-badge"
                >
                  {playerSummary.snapshot?.phase ?? "未同期 (手動進行可)"}
                </strong>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {/* Output Window Link / Status */}
              <span
                data-testid="output-connection-badge"
                className={`rounded-full px-3 py-1 font-mono font-semibold ${
                  playerConnected
                    ? "border border-emerald-500/50 bg-emerald-950/70 text-emerald-300"
                    : "border border-red-500/50 bg-red-950/70 text-red-300"
                }`}
              >
                上映画面(Output): {playerConnected ? "接続中" : "未接続"}
              </span>

              {/* Assets & Audio status */}
              <span
                data-testid="assets-ready-badge"
                className={`rounded-full px-3 py-1 font-mono font-semibold ${
                  playerSummary.assetsReady
                    ? "border border-emerald-500/50 bg-emerald-950/70 text-emerald-300"
                    : "border border-amber-500/50 bg-amber-950/70 text-amber-300"
                }`}
              >
                素材: {playerSummary.assetsReady ? "READY" : "SETUP未完了"}
              </span>

              {/* Server Socket Status */}
              <span
                className={`rounded-full px-3 py-1 font-mono ${
                  socketStatus === "open"
                    ? "border border-cyan-500/50 bg-cyan-950/70 text-cyan-300"
                    : socketStatus === "auth_expired"
                      ? "border border-red-500/60 bg-red-950/80 text-red-200"
                      : "border border-slate-700 bg-slate-800 text-slate-300"
                }`}
              >
                Server通信: {socketStatus.toUpperCase()}
              </span>

              <a
                href="/staff/nova/output"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded border border-cyan-600/60 bg-cyan-950/60 px-3 py-1 font-medium text-cyan-200 hover:bg-cyan-900/60"
              >
                上映画面 (/staff/nova/output) を別窓で開く ↗
              </a>
              <Link href="/staff/nova/guide" target="_blank" className="rounded border border-slate-700 bg-slate-800 px-3 py-1 font-medium text-slate-200 hover:bg-slate-700">
                操作方法 ↗
              </Link>
              <Link
                href="/staff/cue"
                target="_blank"
                className="rounded border border-slate-700 bg-slate-800 px-3 py-1 font-medium text-slate-200 hover:bg-slate-700"
              >
                進行 (/staff/cue) ↗
              </Link>
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-300">この操作画面は上映中ずっと開いてください。進行の合図もこの画面の進行表から押せます。上映画面は別窓で開きます。上映画面との接続には同じPC・origin・ブラウザプロファイルが必要です。</p>
          <p className="mt-2 text-xs text-slate-300">Staff Webの対象セッション: <strong data-testid="selected-staff-session">{selectedSessionId ?? "確認中・対象なし"}</strong>{selectedSessionHolding && <span data-testid="selected-staff-session-holding">（再確認中。直前に確認した回を維持）</span>}。NOVA RunとServer通信が同じ回になるまで操作を保留します。</p>
          {switchProblem?.key === `${playerSummary.run.runId}:${selectedSessionId}` && <div role="alert" className="mt-2 rounded border border-amber-500 bg-amber-950 p-3 text-xs text-amber-100">{switchProblem.message}<button type="button" className="ml-3 rounded bg-amber-500 px-2 py-1 font-bold text-black" onClick={() => { switchRequestRef.current = null; setSwitchProblem(null); }}>切替を再試行</button></div>}

          {/* Alerts for Auth Expiration, Session Mismatch, Recovery, or Blocked */}
          {socketStatus === "auth_expired" && (
            <div className="mt-3 rounded-lg border border-red-500 bg-red-950/80 p-3 text-xs text-red-200">
              <strong>【認証切れ警告】</strong> {socketDetail ?? "Staffセッションが失効しました。"}{" "}
              上映画面も認証切れで停止します。Staffに再ログインし、両画面を開き直して対象セッション・再生履歴・音声準備を確認してください。AUTOは確認後に手動で有効化します。
            </div>
          )}

          {playerSummary.autoHoldReasons.includes("SESSION_SWITCH_PENDING") &&
            playerSummary.snapshot && (
              <div
                className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-400 bg-amber-950/80 p-3 text-xs text-amber-100"
                data-testid="session-mismatch-banner"
              >
                <div>
                  <strong>【別セッション検知】</strong> Serverから現在のセッション (
                  {playerSummary.run.sessionId}) とは異なる sessionId (
                  <strong>{playerSummary.snapshot.sessionId}</strong>) が届きました。誤再生を防ぐため自動切替を保留しています。
                </div>
                <p>Staff Webの対象セッションを確認してください。別セッションの通知だけでは切り替えません。</p>
              </div>
            )}

          {playerSummary.mediaState === "RECOVERY" &&
            playerSummary.recoveryCueId && (
              <div
                className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500 bg-amber-950/90 p-3.5 text-xs text-amber-100"
                data-testid="recovery-banner"
              >
                <div>
                  <strong>
                    【再読み込み復旧確認 ({playerSummary.recoveryCueId})】
                  </strong>{" "}
                  再読み込み前に再生途中（約{" "}
                  {playerSummary.recoveryLastPositionSec.toFixed(1)}秒）の記録が残っています。自動で先頭から再演しないよう停止しています。
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="recover-resume-btn"
                    onClick={() =>
                      sendIntent({
                        kind: "RECOVER_DECISION",
                        cueId: playerSummary.recoveryCueId!,
                        decision: "RESUME_POSITION",
                      })
                    }
                    className="rounded bg-cyan-600 px-3 py-1.5 font-semibold text-white hover:bg-cyan-500"
                  >
                    続きから再開 ({playerSummary.recoveryLastPositionSec.toFixed(1)}s〜)
                  </button>
                  <button
                    type="button"
                    data-testid="recover-replay-btn"
                    onClick={() =>
                      sendIntent({
                        kind: "RECOVER_DECISION",
                        cueId: playerSummary.recoveryCueId!,
                        decision: "REPLAY_FROM_START",
                      })
                    }
                    className="rounded bg-slate-800 px-3 py-1.5 font-semibold text-white hover:bg-slate-700"
                  >
                    この台詞の先頭から再生
                  </button>
                  <button
                    type="button"
                    data-testid="recover-complete-btn"
                    onClick={() =>
                      sendIntent({
                        kind: "RECOVER_DECISION",
                        cueId: playerSummary.recoveryCueId!,
                        decision: "MARK_COMPLETED",
                      })
                    }
                    className="rounded bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-600"
                  >
                    再生済みとして次へ進む
                  </button>
                </div>
              </div>
            )}

          {playerSummary.mediaState === "BLOCKED" && (
            <div
              className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500 bg-red-950/90 p-3 text-xs text-red-100"
              data-testid="blocked-banner"
            >
              <div>
                <strong>【再生ブロック / エラー】</strong>{" "}
                {playerSummary.blockedReason ??
                  "上映画面で再生がブロックされました。"}
              </div>
              <button
                type="button"
                onClick={() => sendIntent({ kind: "CLEAR_BLOCKED" })}
                className="rounded bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-500"
              >
                待機状態 (IDLE) に戻す
              </button>
            </div>
          )}

          {lastCommandResult && !lastCommandResult.accepted && (
            <div
              className="mt-3 rounded border border-amber-500/60 bg-amber-950/60 p-2.5 text-xs text-amber-200"
              data-testid="command-rejected-notice"
            >
              操作保留: {lastCommandResult.reason}
            </div>
          )}
        </header>

        {/* ============================================================
            進行表: Server の合図と NOVA の台詞を、起きる順に1列で（features/staff/progression.ts）
           ============================================================ */}
        <section
          className="rounded-xl border border-cyan-800/60 bg-slate-900/90 p-4"
          data-testid="progression-panel"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xs font-bold tracking-wider text-slate-400 uppercase">
              進行表（Serverの合図とNOVAの台詞を1列に）
            </h2>
            <span className="text-xs text-slate-400">
              手動は「ゲーム開始」「Q01の観測案内×3」「停止波演出」だけ。ほかは自動で進み、進まないときだけ押します。
            </span>
          </div>

          {gameSession === null ? (
            <p className="mt-2 rounded border border-slate-700 bg-slate-950 p-2 text-xs text-slate-300" data-testid="progression-waiting">
              Serverの状態を待っています。Serverの合図はまだ押せません（台詞の再生はできます）。
            </p>
          ) : progressionUnavailable ? (
            <p className="mt-2 rounded border border-amber-500/50 bg-amber-950/60 p-2 text-xs text-amber-200" data-testid="progression-unavailable">
              接続と現在のセッションを確認できるまで、Serverの合図は押せません。
            </p>
          ) : null}

          {autoNoticeKey !== null && (
            <div
              className={`mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-xs ${
                autoNoticeCancelled
                  ? "border-slate-600 bg-slate-950 text-slate-200"
                  : "border-amber-400 bg-amber-950/70 text-amber-100"
              }`}
              data-testid="auto-server-notice"
            >
              <span>
                {autoNoticeCancelled
                  ? "「未知信号」は自動で送りません。準備ができたら下の「未知信号」を押してください。"
                  : `Q02の終わり${upcomingAutoAction?.remainingSec != null ? `（あと${Math.ceil(upcomingAutoAction.remainingSec)}秒）` : ""}で「未知信号」を送ります。音・LED・ARが動き、取り消せません。`}
              </span>
              <button
                type="button"
                data-testid={autoNoticeCancelled ? "auto-server-resume-btn" : "auto-server-cancel-btn"}
                onClick={() => setAutoKeyCancelled(autoNoticeKey, !autoNoticeCancelled)}
                className={`rounded px-3 py-1.5 font-bold ${
                  autoNoticeCancelled
                    ? "border border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700"
                    : "bg-amber-400 text-slate-950 hover:bg-amber-300"
                }`}
              >
                {autoNoticeCancelled ? "自動で送るに戻す" : "自動で送らない"}
              </button>
            </div>
          )}

          <ol className="mt-3 space-y-1.5">
            {(() => {
              const visible = PROGRESSION.filter((step) =>
                !(step.kind === "nova" && step.cueId === "Q03_REPAIR" && DEFAULT_NOVA_MANIFEST.combinedQ03WarningAndRepair));
              const stateOf = (step: ProgressionStep): StepState => {
                if (step.kind === "server") {
                  const cue = progressionServerCues.find((c) => c.id === step.id);
                  return cue?.done ? "done" : cue?.ready ? "next" : "waiting";
                }
                const ev = playerSummary.evaluations[step.cueId];
                if (playerSummary.activeCueId === step.cueId) return "playing";
                if (ev?.candidateStatus === "CONSUMED") return "done";
                if (ev?.candidateStatus === "EXPIRED") return "expired";
                return playerSummary.nextCandidateCueId === step.cueId ? "next" : "waiting";
              };
              const states = visible.map(stateOf);
              const current = states.findIndex((state) => state !== "done" && state !== "expired");
              return visible.map((step, index) => {
                const state = states[index];
                const key = step.kind === "server" ? step.id : step.cueId;
                const serverCue: ServerCue | undefined = step.kind === "server"
                  ? progressionServerCues.find((c) => c.id === step.id) : undefined;
                const cueItem = step.kind === "nova" ? findCueManifestItem(DEFAULT_NOVA_MANIFEST, step.cueId) : null;
                return (
                  <li
                    key={key}
                    data-testid={`progression-step-${key}`}
                    data-state={state}
                    className={`grid grid-cols-1 items-center gap-2 rounded-lg border px-3 py-2 sm:grid-cols-[1fr_14rem] ${
                      index === current ? "border-cyan-500/70 bg-cyan-950/30" : "border-slate-800 bg-slate-950/60"
                    }`}
                  >
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${STEP_STATE_TONES[state]}`}>
                        {STEP_STATE_LABELS[state]}
                      </span>
                      <span className={`text-[10px] font-bold ${step.kind === "server" ? "text-amber-300" : "text-cyan-300"}`}>
                        {step.kind === "server" ? "Server" : "NOVA"}
                      </span>
                      <span className="text-sm font-semibold text-white">
                        {serverCue?.label ?? (cueItem ? `${cueItem.cueId} ${cueItem.title}` : key)}
                      </span>
                      <span className={`text-[11px] ${step.manual ? "font-semibold text-amber-200" : "text-slate-400"}`}>
                        {step.trigger}
                      </span>
                    </div>
                    <div>
                      {serverCue && !serverCue.done && (
                        <CueButton
                          compact
                          testId={`progression-fire-${serverCue.id}`}
                          label={serverCue.label}
                          detail={serverCue.ready ? (step.manual ? "2回押すと実行" : "自動で進まないときに2回押す") : serverCue.waiting}
                          disabled={!serverCue.ready || progressionUnavailable}
                          onFire={serverCue.fire}
                        />
                      )}
                      {step.kind === "nova" && step.manual && state !== "done" && (
                        <button
                          type="button"
                          data-testid={`progression-play-${step.cueId}`}
                          disabled={!playerSummary.assetsReady || playerSummary.mediaState === "PLAYING"
                            || playerSummary.mediaState === "PREPARING"}
                          onClick={() => sendIntent({ kind: "PLAY", cueId: step.cueId })}
                          className="min-h-11 w-full rounded-lg bg-cyan-500 px-3 py-2 text-sm font-bold text-slate-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                        >
                          ▶ 再生
                        </button>
                      )}
                    </div>
                  </li>
                );
              });
            })()}
          </ol>

          {/* 押し間違えたときだけ出る。戻せる段階のときだけ（Server と同じ条件） */}
          {progressionRewinds.length > 0 && (
            <div className="mt-3 rounded-lg border border-slate-700 bg-slate-950/70 p-3" data-testid="progression-rewinds">
              <p className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">押し間違えたとき</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {progressionRewinds.map((cue) => (
                  <div key={cue.id}>
                    <CueButton
                      compact
                      testId={`progression-rewind-${cue.id}`}
                      label={cue.label}
                      detail="2回押すと戻す"
                      disabled={progressionUnavailable}
                      onFire={cue.fire}
                    />
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{cue.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
          <p className="mt-2 text-[11px] text-slate-400">
            「未知信号」と「停止波演出」は取り消せません（音・LED・ARが動くため）。台詞だけを流し直すときは、下の「復旧・緊急操作」から再演します。
          </p>
        </section>

        {/* ============================================================
            Sections 2, 3, 4: Playback Status + Primary Play Button + Immediate Stop/Auto Bar
           ============================================================ */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Section 2: Current Media State & Active/Next Details (5 cols) */}
          <section className="rounded-xl border border-slate-800 bg-slate-900/90 p-4 lg:col-span-5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold tracking-wider text-slate-400 uppercase">
                2. 上映ステータス・現在の状態
              </h2>
              <span
                data-testid="control-media-state"
                className={`rounded px-2.5 py-0.5 font-mono text-xs font-bold ${
                  playerSummary.mediaState === "PLAYING"
                    ? "bg-cyan-500 text-black"
                    : playerSummary.mediaState === "IDLE"
                      ? "bg-emerald-950 text-emerald-300 border border-emerald-500/40"
                      : playerSummary.mediaState === "PAUSED"
                        ? "bg-amber-500 text-black"
                        : "bg-slate-800 text-slate-300"
                }`}
              >
                {playerSummary.mediaState}
              </span>
            </div>

            <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950 p-3.5">
              {activeCueItem ? (
                <div>
                  <div className="flex items-center justify-between font-mono text-xs text-cyan-300">
                    <span data-testid="control-active-cue">
                      再生中: {activeCueItem.cueId}
                    </span>
                    <span>
                      {formatSeconds(playerSummary.currentTimeSec)} /{" "}
                      {formatSeconds(playerSummary.durationSec)} (残り{" "}
                      {formatSeconds(
                        playerSummary.durationSec - playerSummary.currentTimeSec
                      )}
                      )
                    </span>
                  </div>
                  <div className="mt-1 font-bold text-white">
                    {activeCueItem.title}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    {activeCueItem.scriptExcerpt}
                  </p>
                </div>
              ) : (
                <div>
                  <div className="font-mono text-xs text-emerald-400">
                    待機中: {playerSummary.activeIdleId}（3Dノヴァ待機モーション継続中・無言）
                  </div>
                  <div className="mt-2 text-xs text-slate-400">
                    次の推奨キュー:{" "}
                    <strong
                      className="font-mono text-white"
                      data-testid="control-next-candidate"
                    >
                      {playerSummary.nextCandidateCueId ?? "全編完了"}
                    </strong>
                  </div>
                  {primaryEvaluation && (
                    <div className="mt-1.5 rounded bg-slate-900 p-2 text-xs text-slate-300">
                      <div>
                        <span className="text-slate-400">待機理由/条件: </span>
                        <span data-testid="control-primary-reason">
                          {primaryEvaluation.waitingDetail}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 18分 自動遮断タイマー。残り時間はServerの締切が正本で、参加者のスマホと同じ値 */}
            <div
              className="mt-3 rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs"
              data-testid="control-time-limit"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-rose-300">
                  18分 制限時間（Server・参加者と共通）
                </span>
                <span
                  data-testid="control-shutdown-timer"
                  className={`rounded px-2.5 py-0.5 font-mono text-base font-extrabold ${
                    serverTimeLimitRemaining !== null
                      ? "bg-rose-600 text-white"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {serverTimeLimitLabel}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                上映画面:{" "}
                <span className="font-mono text-slate-200" data-testid="control-output-timer">
                  {playerSummary.shutdownTimer?.active
                    ? `${playerSummary.shutdownTimer.formatted}${
                        playerSummary.shutdownTimer.running ? "" : "（停止表示）"
                      }${playerSummary.shutdownTimer.serverSynced === false ? "・Server未接続の仮表示" : ""}`
                    : "非表示"}
                </span>
                {" "}— Q03の警告で自動表示、Q05の「送信！」で止まります。
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {TIME_LIMIT_ADJUSTMENTS.map((deltaSec) => (
                  <button
                    key={deltaSec}
                    type="button"
                    data-testid={`time-limit-adjust-${deltaSec}`}
                    disabled={timeLimitAction.busy || !serverTimeLimitAdjustable}
                    onClick={() =>
                      timeLimitAction.run(() => api.adjustInterferenceDeadline(deltaSec))
                    }
                    className={`rounded px-2.5 py-1 font-bold disabled:opacity-40 ${
                      deltaSec > 0
                        ? "bg-rose-600 text-white hover:bg-rose-500"
                        : "border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
                    }`}
                  >
                    {timeLimitAdjustmentLabel(deltaSec)}
                  </button>
                ))}
                <button
                  type="button"
                  data-testid="timer-visibility-btn"
                  onClick={() =>
                    sendIntent({
                      kind: "TIMER_CONTROL",
                      action: playerSummary.shutdownTimer?.active ? "HIDE" : "SHOW",
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300 hover:bg-slate-800"
                >
                  {playerSummary.shutdownTimer?.active ? "上映画面で隠す" : "上映画面に表示"}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-400">
                延長・短縮はServerの締切を動かします。参加者のスマホ・時間切れの判定も同時に変わります（一時停止はありません）。
              </p>
              {timeLimitAction.error && (
                <p role="alert" className="mt-1 text-[11px] text-rose-300">
                  {timeLimitAction.error}
                </p>
              )}
            </div>

            {/* Stop-Wave Common Clock Sync Lane Status (Part C / §10) */}
            <div className="mt-3 rounded-lg border border-slate-800/90 bg-slate-950/70 p-3 text-xs">
              <div className="flex items-center justify-between font-mono">
                <span className="text-slate-400">
                  停止波共通時刻レーン (Q05_EFFECT):
                </span>
                <span className="font-semibold text-cyan-300">
                  {playerSummary.stopWaveSync.phase}
                </span>
              </div>
              {playerSummary.stopWaveSync.countdownSuppressedReason && (
                <div className="mt-1 text-[11px] text-slate-400">
                  ※ {playerSummary.stopWaveSync.countdownSuppressedReason}
                </div>
              )}
            </div>
          </section>

          {/* Section 3 & 4: Primary Play Action + Immediate Controls (7 cols) */}
          <section className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/90 p-4 lg:col-span-7">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold tracking-wider text-slate-400 uppercase">
                  3. 次の台詞を再生（メイン進行ボタン / Spaceキー）
                </h2>
                {primaryEvaluation && (
                  <span
                    data-testid="primary-candidate-status"
                    className={`rounded px-2 py-0.5 font-mono text-xs font-semibold ${
                      primaryEvaluation.candidateStatus === "ELIGIBLE"
                        ? "bg-emerald-950 text-emerald-300 border border-emerald-500/50"
                        : "bg-amber-950 text-amber-300 border border-amber-500/50"
                    }`}
                  >
                    判定: {primaryEvaluation.candidateStatus} (条件:{" "}
                    {primaryEvaluation.condition})
                  </span>
                )}
              </div>

              {primaryCueItem && (
                <div className="mt-2 rounded-lg border border-cyan-500/30 bg-slate-950 p-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-cyan-300">
                      {primaryCueItem.cueId} — {primaryCueItem.title}
                    </span>
                    <span className="font-mono text-xs text-slate-400">
                      約 {primaryCueItem.expectedDurationSec}秒 →{" "}
                      {primaryCueItem.afterIdleId}
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-medium text-amber-200">
                    要約: {primaryCueItem.shortSummary}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    「{primaryCueItem.scriptExcerpt}」
                  </p>

                  {/* Required Staff Confirmation Gate Checkbox right on the primary card if required */}
                  {primaryCueItem.requiresStaffConfirmation && (
                    <label
                      className="mt-3 flex cursor-pointer items-center gap-2 rounded border border-amber-400/60 bg-amber-950/60 p-2 text-xs font-semibold text-amber-100"
                      data-testid={`gate-label-${primaryCueItem.requiresStaffConfirmation}`}
                    >
                      <input
                        type="checkbox"
                        checked={
                          playerSummary.localGates[
                            primaryCueItem.requiresStaffConfirmation
                          ]
                        }
                        onChange={(e) =>
                          sendIntent({
                            kind: "SET_LOCAL_GATE",
                            gate: primaryCueItem.requiresStaffConfirmation!,
                            confirmed: e.target.checked,
                          })
                        }
                        data-testid={`gate-checkbox-${primaryCueItem.requiresStaffConfirmation}`}
                        className="h-4 w-4 accent-amber-400"
                      />
                      <span>
                        {
                          LOCAL_GATE_LABELS[
                            primaryCueItem.requiresStaffConfirmation
                          ]
                        }
                      </span>
                    </label>
                  )}
                </div>
              )}

              <button
                type="button"
                data-testid="primary-play-btn"
                disabled={
                  !playerSummary.assetsReady ||
                  playerSummary.mediaState === "PLAYING" ||
                  playerSummary.mediaState === "PREPARING"
                }
                onClick={() =>
                  sendIntent({
                    kind: "PLAY",
                    cueId: primaryCueId,
                  })
                }
                className="mt-3 w-full rounded-xl bg-cyan-500 py-3.5 text-center text-base font-extrabold text-slate-950 shadow-lg transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
              >
                ▶ 次の台詞を再生: {primaryCueId} ({primaryCueItem?.title})
              </button>
            </div>

            {/* Section 4: Immediate Stop / Pause / Resume / Master AUTO Bar */}
            <div className="mt-4 border-t border-slate-800 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="pause-btn"
                    disabled={playerSummary.mediaState !== "PLAYING"}
                    onClick={() => sendIntent({ kind: "PAUSE" })}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-40"
                  >
                    ⏸ 一時停止
                  </button>
                  <button
                    type="button"
                    data-testid="resume-btn"
                    disabled={playerSummary.mediaState !== "PAUSED"}
                    onClick={() => sendIntent({ kind: "RESUME" })}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-40"
                  >
                    ▶ 再開
                  </button>
                  <button
                    type="button"
                    data-testid="stop-to-idle-btn"
                    onClick={() => sendIntent({ kind: "STOP_TO_IDLE" })}
                    className="rounded-lg border border-red-500/60 bg-red-950/80 px-3.5 py-2 text-xs font-bold text-red-200 hover:bg-red-900"
                  >
                    ⏹ 待機へ戻す (即時停止)
                  </button>
                </div>

                {/* Master AUTO Arm / Disarm Toggle */}
                <div className="flex items-center gap-2">
                  {playerSummary.autoHoldReasons.length > 0 && (
                    <span
                      className="rounded bg-amber-950 px-2 py-1 font-mono text-[11px] text-amber-300 border border-amber-500/40"
                      data-testid="auto-hold-badge"
                    >
                      {playerSummary.masterAutoArmed
                        ? `AUTO一時停止中（解消すると自動で再開）: ${playerSummary.autoHoldReasons.join(", ")}`
                        : `AUTO保留中: ${playerSummary.autoHoldReasons.join(", ")}`}
                    </span>
                  )}
                  <button
                    type="button"
                    data-testid="master-auto-toggle-btn"
                    disabled={!selectedSessionId || playerSummary.run.sessionId !== selectedSessionId || socketStatus !== "open"}
                    onClick={() =>
                      sendIntent({
                        kind: "SET_MASTER_AUTO",
                        armed: !playerSummary.masterAutoArmed,
                      })
                    }
                    className={`rounded-lg px-3.5 py-2 font-mono text-xs font-bold transition ${
                      playerSummary.masterAutoArmed
                        ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                        : "border border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700"
                    }`}
                  >
                    {playerSummary.masterAutoArmed
                      ? "● AUTOマスター: ARMED (解除する)"
                      : "○ AUTOマスター: OFF (有効化する)"}
                  </button>
                </div>
              </div>
              <p className="mt-2 text-xs text-slate-400">自動再生にはAUTOマスターと対象台詞の個別AUTOの両方をONにし、通信条件・素材準備・再生順序を満たす必要があります。Q02の個別AUTOがONなら、Q02の開始で「解析開始」、終了で「未知信号」も自動で送ります。</p>
              {autoServerDispatch && (
                <p
                  className={`mt-1 font-mono text-xs ${autoServerDispatch.error ? "text-red-300" : "text-emerald-300"}`}
                  data-testid="auto-server-dispatch"
                >
                  {autoServerDispatch.error
                    ? `自動進行: 「${autoServerDispatch.label}」を送れませんでした（${autoServerDispatch.error}）。進行表から押してください（${autoServerDispatch.at}）`
                    : `自動進行: 「${autoServerDispatch.label}」を送りました（${autoServerDispatch.at}）`}
                </p>
              )}
            </div>
          </section>
        </div>

        {/* ============================================================
            Section 5: Teams A–D Progress Summary & Local Confirmation Gates
           ============================================================ */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold tracking-wider text-slate-400 uppercase">
              5. チーム進捗サマリ（A〜D）＆ 現場確認ゲート（Local Gates）
            </h2>
            <span
              className="font-mono text-xs text-cyan-300"
              data-testid="observation-summary-text"
            >
              小謎集計: {obsSummary.detail}
            </span>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(["A", "B", "C", "D"] as const).map((teamId) => {
              const t = playerSummary.snapshot?.teams.find(
                (item) => item.teamId === teamId
              );
              return (
                <div
                  key={teamId}
                  data-testid={`team-card-${teamId}`}
                  className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                    <span className="font-mono text-sm font-bold text-white">
                      TEAM {teamId}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      小謎:{" "}
                      <strong
                        className={
                          t?.observationStatus === "CORRECT"
                            ? "text-emerald-400"
                            : t?.observationStatus === "INCORRECT"
                              ? "text-red-400"
                              : "text-amber-300"
                        }
                      >
                        {t?.observationStatus ?? "UNKNOWN"}
                      </strong>
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                    <div
                      className={
                        t?.interferenceCleared
                          ? "text-emerald-400"
                          : "text-slate-500"
                      }
                    >
                      中謎設定: {t?.interferenceCleared ? "OK" : "未"}
                    </div>
                    <div
                      className={
                        t?.finalPuzzleUnlocked
                          ? "text-emerald-400 font-bold"
                          : "text-slate-500"
                      }
                    >
                      Prizm復旧(Q04): {t?.finalPuzzleUnlocked ? "完了" : "未"}
                    </div>
                    <div
                      className={
                        t?.coordinatesRevealed
                          ? "text-cyan-300 font-bold"
                          : "text-slate-500"
                      }
                    >
                      大謎完了(Q05): {t?.coordinatesRevealed ? "完了" : "未"}
                    </div>
                    <div
                      className={
                        t?.ready ? "text-emerald-400" : "text-slate-500"
                      }
                    >
                      座標READY: {t?.ready ? "READY" : "未"}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* All Local Confirmation Gates */}
          <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
            {(Object.keys(LOCAL_GATE_LABELS) as Array<keyof typeof LOCAL_GATE_LABELS>).map(
              (gateKey) => (
                <label
                  key={gateKey}
                  className="flex cursor-pointer items-center gap-2 rounded border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-slate-200 hover:border-slate-700"
                >
                  <input
                    type="checkbox"
                    checked={playerSummary.localGates[gateKey]}
                    onChange={(e) =>
                      sendIntent({
                        kind: "SET_LOCAL_GATE",
                        gate: gateKey,
                        confirmed: e.target.checked,
                      })
                    }
                    data-testid={`section5-gate-${gateKey}`}
                    className="h-4 w-4 accent-cyan-400"
                  />
                  <span>{LOCAL_GATE_LABELS[gateKey]}</span>
                </label>
              )
            )}
          </div>
        </section>

        {/* ============================================================
            Section 6: Cue List & Individual AUTO Toggles (Q02 / Q04 ONLY)
           ============================================================ */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold tracking-wider text-slate-400 uppercase">
              6. 台詞キュー一覧（Q01〜Q06）＆ 自動進行設定（マスターONで条件成立時に自動再生）
            </h2>
            <span className="text-xs text-slate-400">
              ※Q1導入はゲーム開始で自動、Q1観測案内は手動（参加者操作待ち）、Q5カウントダウンは進行の「停止波演出」で自動、対象キューは個別AUTO:ON初期値
            </span>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3">Cue ID</th>
                  <th className="py-2 pr-3">場面・要約</th>
                  <th className="py-2 pr-3">通信条件</th>
                  <th className="py-2 pr-3">候補状態</th>
                  <th className="py-2 pr-3">理由・待機内容</th>
                  <th className="py-2 pr-3">個別AUTO</th>
                  <th className="py-2 text-right">手動操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {DEFAULT_NOVA_MANIFEST.cues.map((cue) => {
                  const ev = playerSummary.evaluations[cue.cueId];
                  const isCurrent = playerSummary.activeCueId === cue.cueId;
                  const isNext =
                    playerSummary.nextCandidateCueId === cue.cueId;
                  const isAutoAllowed = (NOVA_AUTO_CUE_IDS as readonly string[]).includes(cue.cueId);
                  const autoOn = isAutoAllowed
                    ? playerSummary.cueAutoEnabled[
                        cue.cueId as NovaAutoAllowedCueId
                      ]
                    : false;

                  return (
                    <tr
                      key={cue.cueId}
                      data-testid={`cue-row-${cue.cueId}`}
                      className={`${
                        isCurrent
                          ? "bg-cyan-950/50"
                          : isNext
                            ? "bg-slate-800/50"
                            : ""
                      }`}
                    >
                      <td className="py-2.5 pr-3 font-mono font-bold whitespace-nowrap">
                        <span className="text-cyan-300">{cue.cueId}</span>
                        {isNext && (
                          <span className="ml-1.5 rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] text-cyan-200">
                            NEXT
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-white">
                          {cue.title}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {cue.shortSummary}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono">
                        <span
                          data-testid={`cue-condition-${cue.cueId}`}
                          className={`rounded px-1.5 py-0.5 text-[11px] ${
                            ev?.condition === "TRUE"
                              ? "bg-emerald-950 text-emerald-300"
                              : ev?.condition === "UNKNOWN"
                                ? "bg-slate-800 text-slate-300"
                                : "bg-amber-950/70 text-amber-300"
                          }`}
                        >
                          {ev?.condition ?? "UNKNOWN"}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono">
                        <span
                          data-testid={`cue-status-${cue.cueId}`}
                          className={`rounded px-1.5 py-0.5 text-[11px] ${
                            ev?.candidateStatus === "CONSUMED"
                              ? "bg-slate-800 text-slate-400"
                              : ev?.candidateStatus === "ELIGIBLE"
                                ? "bg-emerald-900/80 text-emerald-200 font-bold"
                                : ev?.candidateStatus === "EXPIRED"
                                  ? "bg-red-950 text-red-300"
                                  : "bg-slate-900 text-slate-400"
                          }`}
                        >
                          {ev?.candidateStatus ?? "BLOCKED"}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-[11px] text-slate-300">
                        {ev?.reason}
                      </td>
                      <td className="py-2.5 pr-3">
                        {isAutoAllowed ? (
                          <button
                            type="button"
                            data-testid={`auto-toggle-${cue.cueId}`}
                            onClick={() =>
                              sendIntent({
                                kind: "SET_CUE_AUTO",
                                cueId: cue.cueId as NovaAutoAllowedCueId,
                                enabled: !autoOn,
                              })
                            }
                            className={`rounded px-2.5 py-1 font-mono text-[11px] font-bold ${
                              autoOn
                                ? "bg-emerald-500 text-slate-950"
                                : "border border-slate-700 bg-slate-800 text-slate-300"
                            }`}
                          >
                            {autoOn ? "AUTO: ON" : "AUTO: OFF"}
                          </button>
                        ) : (
                          <span className="font-mono text-[11px] text-slate-500">
                            手動固定
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          data-testid={`play-row-btn-${cue.cueId}`}
                          disabled={!playerSummary.assetsReady}
                          onClick={() =>
                            sendIntent({
                              kind: "PLAY",
                              cueId: cue.cueId,
                            })
                          }
                          className="rounded bg-slate-800 px-2.5 py-1 font-semibold text-cyan-200 hover:bg-cyan-600 hover:text-white disabled:opacity-30"
                        >
                          再生
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* ============================================================
            Section 7: Collapsible Recovery / Session Switch / Test Fixture Tools
           ============================================================ */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/90 p-4">
          <button
            type="button"
            data-testid="toggle-recovery-section-btn"
            onClick={() => setRecoveryOpen((v) => !v)}
            className="flex w-full items-center justify-between text-left text-xs font-bold tracking-wider text-slate-300 uppercase"
          >
            <span>
              7. 復旧操作・セッション切替・履歴エクスポート{" "}
              {recoveryOpen ? "▼" : "▶"}
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              クリックして開閉
            </span>
          </button>

          {recoveryOpen && (
            <div
              className="mt-4 space-y-4 border-t border-slate-800 pt-4 text-xs"
              data-testid="recovery-drawer-content"
            >
              {/* Manual Cue Selection / Replay / Skip */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
                  <div className="font-bold text-white">
                    任意の台詞から再開・再演・スキップ
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <select
                      value={playerSummary.run.selectedCueId ?? "Q01_INTRO"}
                      onChange={(e) =>
                        sendIntent({
                          kind: "SELECT_CUE",
                          cueId: e.target.value as NovaCueId,
                        })
                      }
                      data-testid="recovery-cue-select"
                      className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    >
                      {NOVA_CUE_IDS.map((id) => (
                        <option key={id} value={id}>
                          {id}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      data-testid="recovery-replay-selected-btn"
                      onClick={() =>
                        sendIntent({
                          kind: "REPLAY",
                          cueId:
                            playerSummary.run.selectedCueId ?? "Q01_INTRO",
                        })
                      }
                      className="rounded bg-cyan-600 px-3 py-1.5 font-semibold text-white hover:bg-cyan-500"
                    >
                      選択した台詞を先頭から再演 (REPLAY)
                    </button>
                    <button
                      type="button"
                      data-testid="recovery-skip-selected-btn"
                      onClick={() =>
                        sendIntent({
                          kind: "SKIP",
                          cueId:
                            playerSummary.run.selectedCueId ?? "Q01_INTRO",
                        })
                      }
                      className="rounded border border-slate-600 bg-slate-800 px-3 py-1.5 font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      選択した台詞をSKIP済みにする
                    </button>
                  </div>
                </div>

                {/* Session Switching & Run History Export */}
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
                  <div className="font-bold text-white">
                    セッション切替 ＆ 再生履歴エクスポート
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-slate-300">対象: {selectedSessionId ?? "未選択"}</span>
                    <button
                      type="button"
                      data-testid="switch-session-new-btn"
                      disabled={!selectedSessionId || playerSummary.run.sessionId !== selectedSessionId}
                      onClick={() => {
                        if (!selectedSessionId) return;
                        sendIntent({
                          kind: "SWITCH_SESSION",
                          sessionId: selectedSessionId,
                          mode: "NEW_RUN",
                        });
                      }}
                      className="rounded bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                    >
                      現在の回の新規Runを作成
                    </button>
                    <button
                      type="button"
                      data-testid="export-run-json-btn"
                      onClick={handleExportRunJson}
                      className="rounded border border-slate-600 bg-slate-800 px-3 py-1.5 font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      履歴JSONを保存 ({playerSummary.run.entries.length}件)
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-slate-400">新規RunはNOVAの再生履歴だけを作り直します。Serverの進行や回答はリセットしません。</p>
                </div>
              </div>

              {/* Communication Fixture Injector for Offline / Acceptance Testing */}
              {process.env.NODE_ENV !== "production" && socketStatus !== "open" && <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-cyan-300">
                    通信Fixture注入（Server未起動時の条件表示・AUTO動作検証用）
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    ※ゲームサーバーへの変更送信は行いません
                  </span>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {NOVA_FIXTURE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`fixture-btn-${preset.id}`}
                      onClick={() => handleInjectFixture(preset.id)}
                      title={preset.description}
                      className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-left text-[11px] text-slate-200 hover:border-cyan-500 hover:bg-slate-800"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
