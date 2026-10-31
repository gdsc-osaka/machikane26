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
import {
  acquireNovaRoleLock,
  createNovaBroadcastEndpoint,
} from "@/features/nova/window-channel";

const LOCAL_GATE_LABELS: Partial<Record<NovaLocalGateKey, string>> = {
  q05TimeLimitRescueConfirmed:
    "【Q05_SOURCE時間救済】制限時間による救済進行としてスタッフが確認済み",
  q05VenueReadyConfirmed:
    "【Q05_SEND_GUIDE必須】全チームの準備・停止波ボタン表示を会場で確認済み",
  q05SuccessDeviceStableConfirmed:
    "【Q05_SUCCESS必須】AR・Hardware・会場照明の正常復帰を確認済み",
  q05ManualSuccessWithoutServerConfirmed:
    "【通信断時のみ】Serverの gameClearedAt 未確認だが現場判断で Q05_SUCCESS を手動再生する",
};

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function NovaControlPage() {
  const [lockDenied, setLockDenied] = useState(false);
  const [playerConnected, setPlayerConnected] = useState(false);
  const [socketStatus, setSocketStatus] =
    useState<NovaStaffSocketStatus>("disconnected");
  const [socketDetail, setSocketDetail] = useState<string | null>(null);
  const [lastCommandResult, setLastCommandResult] =
    useState<NovaCommandResult | null>(null);
  const [sessionInput, setSessionInput] = useState<string>(
    process.env.NEXT_PUBLIC_SESSION_ID ?? "session-machikane-01"
  );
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
  const playerNeedsInitialSyncRef = useRef(true);

  const requestPlayerSync = useCallback(() => {
    playerNeedsInitialSyncRef.current = true;
    socketAdapterRef.current?.requestStateSync();
  }, []);

  // Fallback audio element on Controller in case the Output window has not been clicked yet and its autoplay was blocked by the browser
  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const fallbackAudioTokenRef = useRef<number>(0);
  const fallbackStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const fallbackUnlockedRef = useRef<boolean>(false);

  const stopControllerFallbackAudio = useCallback(() => {
    fallbackAudioTokenRef.current += 1;
    if (fallbackStopTimerRef.current !== null) {
      clearTimeout(fallbackStopTimerRef.current);
      fallbackStopTimerRef.current = null;
    }
    if (fallbackAudioRef.current) {
      fallbackAudioRef.current.onloadedmetadata = null;
      fallbackAudioRef.current.oncanplay = null;
      fallbackAudioRef.current.onseeked = null;
      fallbackAudioRef.current.pause();
    }
  }, []);

  const unlockControllerFallbackAudio = useCallback(() => {
    if (fallbackUnlockedRef.current || typeof window === "undefined") return;
    if (!fallbackAudioRef.current) {
      fallbackAudioRef.current = new Audio();
      fallbackAudioRef.current.preload = "auto";
    }
    const audio = fallbackAudioRef.current;
    const prevSrc = audio.src;
    audio.muted = false;
    audio.volume = 1.0;
    audio.src =
      "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
    audio
      .play()
      .then(() => {
        audio.pause();
        fallbackUnlockedRef.current = true;
        if (prevSrc && !prevSrc.startsWith("data:")) {
          audio.src = prevSrc;
        }
      })
      .catch(() => {});
  }, []);

  const playControllerFallbackAudio = useCallback(
    (url: string, seekSec: number, durationSec: number) => {
      stopControllerFallbackAudio();
      const token = ++fallbackAudioTokenRef.current;
      if (!fallbackAudioRef.current) {
        fallbackAudioRef.current = new Audio();
        fallbackAudioRef.current.preload = "auto";
      }
      const audio = fallbackAudioRef.current;
      audio.muted = false;
      audio.volume = 1.0;

      let started = false;
      const startPlay = () => {
        if (started || token !== fallbackAudioTokenRef.current) return;
        started = true;
        audio.onloadedmetadata = null;
        audio.oncanplay = null;
        try {
          if (seekSec > 0.01) {
            audio.currentTime = seekSec;
          } else {
            audio.currentTime = 0;
          }
        } catch {
          // Ignore seek error
        }
        audio
          .play()
          .then(() => {
            if (token !== fallbackAudioTokenRef.current) return;
            fallbackUnlockedRef.current = true;
            if (durationSec > 0) {
              fallbackStopTimerRef.current = setTimeout(() => {
                if (token === fallbackAudioTokenRef.current) {
                  stopControllerFallbackAudio();
                }
              }, Math.ceil(durationSec * 1000) + 100);
            }
          })
          .catch(() => {});
      };

      const targetHref = new URL(url, window.location.origin).href;
      if (audio.src === targetHref && audio.readyState >= 1) {
        startPlay();
      } else {
        audio.onloadedmetadata = startPlay;
        audio.oncanplay = startPlay;
        audio.src = url;
        audio.load();
      }
    },
    [stopControllerFallbackAudio]
  );

  const sendIntent = useCallback(
    (intent: NovaIntentPayload) => {
      if (
        intent.kind === "PLAY" ||
        intent.kind === "RESUME" ||
        intent.kind === "REPLAY" ||
        intent.kind === "RECOVER_DECISION"
      ) {
        unlockControllerFallbackAudio();
      } else if (
        intent.kind === "PAUSE" ||
        intent.kind === "STOP_TO_IDLE" ||
        intent.kind === "EMERGENCY_ESC"
      ) {
        stopControllerFallbackAudio();
      }
      const current = playerSummaryRef.current;
      const envelope: NovaCommandEnvelope = {
        commandId: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        expectedRevision: current.run.revision,
        intent,
      };
      endpointRef.current?.send({
        type: "INTENT",
        role: "CONTROLLER",
        envelope,
      });
    },
    [stopControllerFallbackAudio, unlockControllerFallbackAudio]
  );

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
            if (
              msg.state.mediaState === "IDLE" ||
              msg.state.mediaState === "PAUSED"
            ) {
              stopControllerFallbackAudio();
            }
            return;
          }
          if (msg.type === "AUDIO_FALLBACK_START") {
            playControllerFallbackAudio(
              msg.audioUrl,
              msg.seekSec,
              msg.durationSec
            );
            return;
          }
          if (msg.type === "AUDIO_FALLBACK_STOP") {
            stopControllerFallbackAudio();
            return;
          }
          if (msg.type === "COMMAND_RESULT") {
            setLastCommandResult(msg.result);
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
      stopControllerFallbackAudio();
      endpointRef.current?.close();
      lockRelease?.();
    };
<<<<<<< HEAD
  }, [requestPlayerSync]);
=======
  }, [playControllerFallbackAudio, stopControllerFallbackAudio]);
>>>>>>> 81b4deb (fix(nova): ensure reliable voice playback across autoplay locks and mid-file cue seeks)

  // Connect to Staff WebSocket if NEXT_PUBLIC_GAME_SERVER_URL is configured
  useEffect(() => {
    const wsUrl = process.env.NEXT_PUBLIC_GAME_SERVER_URL;
    if (!wsUrl || lockDenied) return;

    const adapter = createNovaStaffSocketAdapter({
      url: wsUrl,
      sessionId: sessionInput,
      callbacks: {
        onSnapshot: (snapshot, isInitialOrReconnectedSync) => {
          if (!endpointRef.current) return;
          endpointRef.current.send({
            type: "SERVER_SNAPSHOT",
            role: "CONTROLLER",
            snapshot,
            isInitialOrReconnectedSync:
              isInitialOrReconnectedSync || playerNeedsInitialSyncRef.current,
          });
          playerNeedsInitialSyncRef.current = false;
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
  }, [lockDenied, sessionInput, requestPlayerSync]);

  // Depend on primitive values: PLAYER_STATE clones the run every second.
  // An object dependency would restart this two-second timer before it fires.
  const q04Consumed = isCueConsumedInRun(
    playerSummary.run,
    "Q04_TRACE",
    DEFAULT_NOVA_MANIFEST
  );
  const phase = playerSummary.snapshot?.phase ?? null;
  const mediaState = playerSummary.mediaState;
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
      isInitialOrReconnectedSync: false,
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

              <span
                data-testid="audio-ready-badge"
                className={`rounded-full px-3 py-1 font-mono font-semibold ${
                  playerSummary.audioUnlocked
                    ? "border border-emerald-500/50 bg-emerald-950/70 text-emerald-300"
                    : "border border-cyan-500/50 bg-cyan-950/70 text-cyan-200"
                }`}
                title={
                  playerSummary.audioUnlocked
                    ? "上映画面側の音声出力ロックが解除されています"
                    : "上映画面を1回クリックすると上映画面側から音声が鳴ります（未クリック時も操作画面側から自動フォールバック再生されます）"
                }
              >
                音声: {playerSummary.audioUnlocked ? "Output解除済" : "自動補完待機 (Outputを1回クリック推奨)"}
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
              <Link
                href="/staff/cue"
                target="_blank"
                className="rounded border border-slate-700 bg-slate-800 px-3 py-1 font-medium text-slate-200 hover:bg-slate-700"
              >
                演出キュー (/staff/cue) ↗
              </Link>
            </div>
          </div>

          {/* Alerts for Auth Expiration, Session Mismatch, Recovery, or Blocked */}
          {socketStatus === "auth_expired" && (
            <div className="mt-3 rounded-lg border border-red-500 bg-red-950/80 p-3 text-xs text-red-200">
              <strong>【認証切れ警告】</strong> {socketDetail ?? "Staffセッションが失効しました。"}{" "}
              上映画面は止めずに、別タブでスタッフログインを更新してから再接続してください。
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
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      sendIntent({
                        kind: "SWITCH_SESSION",
                        sessionId: playerSummary.snapshot!.sessionId,
                        mode: "NEW_RUN",
                      })
                    }
                    className="rounded bg-amber-500 px-3 py-1 font-bold text-black hover:bg-amber-400"
                  >
                    新セッションとして切替 ({playerSummary.snapshot.sessionId})
                  </button>
                  {loadNovaRunForSession(playerSummary.snapshot.sessionId) && (
                    <button
                      type="button"
                      onClick={() =>
                        sendIntent({
                          kind: "SWITCH_SESSION",
                          sessionId: playerSummary.snapshot!.sessionId,
                          mode: "RESTORE_EXISTING",
                        })
                      }
                      className="rounded border border-amber-300 bg-amber-900 px-3 py-1 font-semibold text-amber-100"
                    >
                      保存済み履歴を復元して切替
                    </button>
                  )}
                </div>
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

            {/* 18:00 Auto-Shutdown Countdown Timer Controls */}
            <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-rose-300">
                  18分 自動遮断カウントダウンタイマー (Q03連動)
                </span>
                <span
                  data-testid="control-shutdown-timer"
                  className={`rounded px-2.5 py-0.5 font-mono text-base font-extrabold ${
                    playerSummary.shutdownTimer?.active
                      ? "bg-rose-600 text-white"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {playerSummary.shutdownTimer?.formatted ?? "18:00"}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  data-testid="timer-toggle-btn"
                  onClick={() =>
                    sendIntent({ kind: "TIMER_CONTROL", action: "TOGGLE" })
                  }
                  className="rounded bg-rose-600 px-2.5 py-1 font-bold text-white hover:bg-rose-500"
                >
                  {playerSummary.shutdownTimer?.running ? "⏸ 一時停止" : "▶ 開始/再開"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sendIntent({
                      kind: "TIMER_CONTROL",
                      action: "ADJUST",
                      deltaSec: -60,
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-slate-200 hover:bg-slate-700"
                >
                  -1分
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sendIntent({
                      kind: "TIMER_CONTROL",
                      action: "ADJUST",
                      deltaSec: 60,
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-slate-200 hover:bg-slate-700"
                >
                  +1分
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sendIntent({
                      kind: "TIMER_CONTROL",
                      action: "ADJUST",
                      deltaSec: -10,
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-slate-200 hover:bg-slate-700"
                >
                  -10秒
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sendIntent({
                      kind: "TIMER_CONTROL",
                      action: "ADJUST",
                      deltaSec: 10,
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-slate-200 hover:bg-slate-700"
                >
                  +10秒
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sendIntent({ kind: "TIMER_CONTROL", action: "RESET" })
                  }
                  className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-slate-200 hover:bg-slate-700"
                >
                  18:00リセット
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sendIntent({ kind: "TIMER_CONTROL", action: "HIDE" })
                  }
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-400 hover:bg-slate-800"
                >
                  非表示
                </button>
              </div>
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
                      AUTO保留中: {playerSummary.autoHoldReasons.join(", ")}
                    </span>
                  )}
                  <button
                    type="button"
                    data-testid="master-auto-toggle-btn"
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
              ※Q1は手動（参加者操作待ち）、Q2〜Q6対象キューは個別AUTO:ON初期値、Q5は会場・正常復帰ゲート確認後に自動進行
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
              7. 復旧操作・セッション切替・履歴エクスポート・通信Fixture検証{" "}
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
                    <input
                      type="text"
                      value={sessionInput}
                      onChange={(e) => setSessionInput(e.target.value)}
                      placeholder="新しい sessionId"
                      data-testid="switch-session-input"
                      className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-white"
                    />
                    <button
                      type="button"
                      data-testid="switch-session-new-btn"
                      onClick={() => {
                        socketAdapterRef.current?.switchSession(sessionInput);
                        sendIntent({
                          kind: "SWITCH_SESSION",
                          sessionId: sessionInput,
                          mode: "NEW_RUN",
                        });
                      }}
                      className="rounded bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-500"
                    >
                      新規Runでセッション切替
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
                </div>
              </div>

              {/* Communication Fixture Injector for Offline / Acceptance Testing */}
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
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
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
