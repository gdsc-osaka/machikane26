"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_NOVA_MANIFEST,
  findCueManifestItem,
  inspectSelectedAssets,
  validateManifestJson,
} from "@/features/nova/cue-manifest";
import {
  applyServerSnapshot,
  createInitialEngineState,
  handleCommandEnvelope,
  handleMediaLifecycleEvent,
  setAssetsAndAudioReady,
  switchEngineSession,
  toPlayerRuntimeSummary,
  updateHoldReason,
  type NovaEngineState,
  type NovaMediaEffect,
} from "@/features/nova/engine";
import {
  buildLiveCuePlayPlan,
  buildLiveIdleSceneData,
  type LiveStudioSceneData,
} from "@/features/nova/live-studio-bridge";
import {
  createTestFixtureManifest,
  playAudioUnlockTestChime,
  probeVideoFileInBrowser,
} from "@/features/nova/media-player";
import {
  NOVA_CUE_IDS,
  type NovaAssetInspectionReport,
  type NovaCommandEnvelope,
  type NovaCueId,
  type NovaIntentPayload,
  type NovaShutdownTimerState,
} from "@/features/nova/model";
import {
  loadLastActiveSessionId,
  loadNovaRunForSession,
  saveNovaRun,
} from "@/features/nova/run-storage";
import {
  acquireNovaRoleLock,
  createNovaBroadcastEndpoint,
} from "@/features/nova/window-channel";

declare global {
  interface Window {
    liveMode?: boolean;
    vrmReady?: boolean;
    liveTimerState?: NovaShutdownTimerState;
    renderSceneFrame?: (
      sceneData: LiveStudioSceneData,
      t: number,
      animT?: number,
      dt?: number
    ) => void;
  }
}

const INITIAL_TIMER_SEC = 18 * 60;

function formatTimerMMSS(sec: number): string {
  const clamped = Math.max(0, Math.ceil(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function NovaOutputPage() {
  const [lockDenied, setLockDenied] = useState(false);
  const [setupDrawerOpen, setSetupDrawerOpen] = useState(false);
  const [emergencyDrawerOpen, setEmergencyDrawerOpen] = useState(false);
  const [usingTestFixtures, setUsingTestFixtures] = useState(false);
  const [usingLive3dStudio, setUsingLive3dStudio] = useState(true);
  const [hasLocalMp4Loaded, setHasLocalMp4Loaded] = useState(false);
  const [vrmLoaded, setVrmLoaded] = useState(false);
  const [stageScale, setStageScale] = useState(1);
  const [inspectionReport, setInspectionReport] =
    useState<NovaAssetInspectionReport | null>(null);
  const [peerConnected, setPeerConnected] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const [shutdownTimer, setShutdownTimer] = useState<NovaShutdownTimerState>({
    active: false,
    running: false,
    remainingSec: INITIAL_TIMER_SEC,
    formatted: "18:00",
  });

  const shutdownTimerRef = useRef<
    NovaShutdownTimerState & {
      autoTriggeredInQ03: boolean;
      autoStoppedInQ05: boolean;
    }
  >({
    active: false,
    running: false,
    remainingSec: INITIAL_TIMER_SEC,
    formatted: "18:00",
    autoTriggeredInQ03: false,
    autoStoppedInQ05: false,
  });

  const [engineState, setEngineState] = useState<NovaEngineState>(() =>
    createInitialEngineState({
      sessionId: "local-manual-session",
      manifest: DEFAULT_NOVA_MANIFEST,
      existingRun: {
        formatVersion: 1,
        runId: "local-manual-session:init",
        sessionId: "local-manual-session",
        manifestVersion: DEFAULT_NOVA_MANIFEST.manifestVersion,
        revision: 1,
        selectedCueId: "Q01_INTRO",
        localShowStartedAt: null,
        entries: [],
      },
      playerEpoch: "epoch-ssr-init",
      nowMs: 0,
    })
  );

  const engineStateRef = useRef<NovaEngineState>(engineState);
  const usingTestFixturesRef = useRef(usingTestFixtures);
  const usingLive3dStudioRef = useRef(usingLive3dStudio);
  const rawScenesManifestRef = useRef<LiveStudioSceneData[] | null>(null);
  const vrmLoadedRef = useRef(false);
  const liveAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioPlayTokenRef = useRef<number>(0);
  const audioReadyToSyncRef = useRef<boolean>(false);
  const liveActivePlanRef = useRef<{
    playerEpoch: string;
    playbackId: string;
    cueId: NovaCueId;
    sceneData: LiveStudioSceneData;
    audioStartSec: number;
    audioEndSec: number;
    durationSec: number;
    secondSegmentTriggered: boolean;
    secondSegment?: { audioUrl: string; switchAtSec: number };
    elapsedSec: number;
    audioMode: "LOADING" | "OUTPUT_AUDIO" | "FALLBACK_AUDIO" | "SILENT_CUE";
    wallClockAnchorMs: number;
    wallClockAnchorElapsedSec: number;
  } | null>(null);
  const lastCompletedCueIdRef = useRef<NovaCueId | null>(null);

  const senderIdRef = useRef<string>("");
  const endpointRef = useRef<ReturnType<typeof createNovaBroadcastEndpoint> | null>(
    null
  );
  const lockAcquiredRef = useRef<boolean>(false);

  // Dual <video> elements: slot 0 and slot 1 for seamless transition when local MP4s are used (Argon #8)
  const videoARef = useRef<HTMLVideoElement | null>(null);
  const videoBRef = useRef<HTMLVideoElement | null>(null);
  const [activeVideoSlot, setActiveVideoSlot] = useState<0 | 1>(0);
  const activeVideoSlotRef = useRef<0 | 1>(0);

  useEffect(() => {
    engineStateRef.current = engineState;
  }, [engineState]);

  useEffect(() => {
    usingTestFixturesRef.current = usingTestFixtures;
  }, [usingTestFixtures]);

  useEffect(() => {
    usingLive3dStudioRef.current = usingLive3dStudio;
  }, [usingLive3dStudio]);

  useEffect(() => {
    activeVideoSlotRef.current = activeVideoSlot;
  }, [activeVideoSlot]);

  // Keep 1920x1080 stage scaled cleanly to window
  useEffect(() => {
    const updateScale = () => {
      const ww = window.innerWidth;
      const wh = window.innerHeight;
      setStageScale(Math.min(ww / 1920, wh / 1080));
    };
    updateScale();
    window.addEventListener("resize", updateScale);
    return () => window.removeEventListener("resize", updateScale);
  }, []);

  const syncShutdownTimerToWindow = useCallback(() => {
    const t = shutdownTimerRef.current;
    t.formatted = formatTimerMMSS(t.remainingSec);
    const snapshot: NovaShutdownTimerState = {
      active: t.active,
      running: t.running,
      remainingSec: t.remainingSec,
      formatted: t.formatted,
    };
    if (typeof window !== "undefined") {
      window.liveTimerState = snapshot;
    }
    setShutdownTimer(snapshot);
  }, []);

  const objectUrlsRef = useRef<Map<string, string>>(new Map());
  const fixtureTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const broadcastState = useCallback((nextState: NovaEngineState) => {
    const summary = toPlayerRuntimeSummary(nextState);
    const t = shutdownTimerRef.current;
    summary.shutdownTimer = {
      active: t.active,
      running: t.running,
      remainingSec: t.remainingSec,
      formatted: t.formatted,
    };
    summary.live3dReady = Boolean(
      usingLive3dStudioRef.current && rawScenesManifestRef.current
    );
    endpointRef.current?.send({
      type: "PLAYER_STATE",
      role: "PLAYER",
      state: summary,
    });
  }, []);

  const handleTimerControlAction = useCallback(
    (
      action: "TOGGLE" | "START" | "PAUSE" | "ADJUST" | "RESET" | "HIDE",
      deltaSec?: number
    ) => {
      const t = shutdownTimerRef.current;
      if (action === "TOGGLE") {
        if (!t.active) {
          t.active = true;
          t.running = true;
        } else {
          t.running = !t.running;
        }
      } else if (action === "START") {
        t.active = true;
        t.running = true;
      } else if (action === "PAUSE") {
        t.running = false;
      } else if (action === "ADJUST") {
        t.active = true;
        t.remainingSec = Math.max(0, t.remainingSec + (deltaSec ?? 0));
      } else if (action === "RESET") {
        t.remainingSec = INITIAL_TIMER_SEC;
        t.autoTriggeredInQ03 = false;
        t.autoStoppedInQ05 = false;
      } else if (action === "HIDE") {
        t.active = false;
        t.running = false;
      }
      syncShutdownTimerToWindow();
      broadcastState(engineStateRef.current);
    },
    [broadcastState, syncShutdownTimerToWindow]
  );

  const clearFixtureTimer = useCallback(() => {
    if (fixtureTimerRef.current !== null) {
      clearInterval(fixtureTimerRef.current);
      fixtureTimerRef.current = null;
    }
  }, []);

  const stopLiveAudio = useCallback(() => {
    audioPlayTokenRef.current += 1;
    audioReadyToSyncRef.current = false;
    if (liveAudioRef.current) {
      liveAudioRef.current.onended = null;
      liveAudioRef.current.onloadedmetadata = null;
      liveAudioRef.current.oncanplay = null;
      liveAudioRef.current.onseeked = null;
      liveAudioRef.current.onerror = null;
      liveAudioRef.current.pause();
    }
    endpointRef.current?.send({
      type: "AUDIO_FALLBACK_STOP",
      role: "PLAYER",
    });
    liveActivePlanRef.current = null;
  }, []);

  /**
   * 確実に指定オフセット位置から音声をロード＆再生するヘルパー。
   * 1) `audioPlayTokenRef` により連続クリック・キュー切替時の古い非同期コールバック競合 (`AbortError`) を防止。
   * 2) `audio.currentTime = seekSec` は `readyState >= 1` になってから実行し、シーク完了後に `audioReadyToSyncRef` を有効化することで、
   *    シーク前の古い `currentTime` によってキューが即終了扱いになるバグを防止。
   * 3) 万一上映画面（Output）の自動再生がブラウザポリシーでブロックされた場合、即座に操作画面（Control）へ `AUDIO_FALLBACK_START` を送り、
   *    ユーザークリック直後の操作画面側からも音声を確実に鳴らすとともに、上映画面を1クリックした瞬間に上映画面側へ引き継ぐ。
   */
  const playLiveAudioSegment = useCallback(
    (
      url: string,
      seekSec: number,
      durationSec: number,
      onStarted?: () => void,
      onBlocked?: (reason: string) => void
    ) => {
      const token = ++audioPlayTokenRef.current;
      audioReadyToSyncRef.current = false;

      if (!liveAudioRef.current) {
        liveAudioRef.current = new Audio();
        liveAudioRef.current.preload = "auto";
      }
      const audio = liveAudioRef.current;
      audio.muted = false;
      audio.volume = 1.0;
      audio.onended = null;
      audio.onloadedmetadata = null;
      audio.oncanplay = null;
      audio.onseeked = null;
      audio.onerror = null;

      let started = false;
      const startPlay = () => {
        if (started || token !== audioPlayTokenRef.current) return;
        started = true;
        audio.onloadedmetadata = null;
        audio.oncanplay = null;

        const invokePlay = () => {
          if (token !== audioPlayTokenRef.current) return;
          audio.onseeked = null;
          audio
            .play()
            .then(() => {
              if (token !== audioPlayTokenRef.current) return;
              audioReadyToSyncRef.current = true;
              if (liveActivePlanRef.current) {
                liveActivePlanRef.current.audioMode = "OUTPUT_AUDIO";
              }
              setStatusNote(null);
              endpointRef.current?.send({
                type: "AUDIO_FALLBACK_STOP",
                role: "PLAYER",
              });
              if (!engineStateRef.current.audioUnlocked) {
                const unlocked = setAssetsAndAudioReady(
                  engineStateRef.current,
                  {
                    assetsReady: engineStateRef.current.assetsReady,
                    audioUnlocked: true,
                    nowMs: Date.now(),
                  }
                );
                engineStateRef.current = unlocked.state;
                setEngineState(unlocked.state);
                broadcastState(unlocked.state);
              }
              onStarted?.();
            })
            .catch((err) => {
              if (token !== audioPlayTokenRef.current) return;
              audioReadyToSyncRef.current = false;
              if (liveActivePlanRef.current) {
                liveActivePlanRef.current.audioMode = "FALLBACK_AUDIO";
                liveActivePlanRef.current.wallClockAnchorMs = performance.now();
                liveActivePlanRef.current.wallClockAnchorElapsedSec =
                  liveActivePlanRef.current.elapsedSec;
              }
              const msg =
                err instanceof Error ? err.message : "autoplay blocked";
              // Immediately request Controller window (which has active user gesture) to play fallback audio!
              endpointRef.current?.send({
                type: "AUDIO_FALLBACK_START",
                role: "PLAYER",
                audioUrl: url,
                seekSec,
                durationSec,
              });
              onBlocked?.(msg);
            });
        };

        try {
          const targetSeek = seekSec > 0.01 ? seekSec : 0;
          if (Math.abs(audio.currentTime - targetSeek) > 0.05) {
            audio.onseeked = invokePlay;
            audio.currentTime = targetSeek;
            // Fallback in case onseeked does not fire quickly
            setTimeout(() => {
              if (token === audioPlayTokenRef.current && audio.onseeked) {
                invokePlay();
              }
            }, 80);
            return;
          }
        } catch {
          // Ignore seek errors before buffer
        }
        invokePlay();
      };

      const targetHref = new URL(url, window.location.origin).href;
      if (audio.src === targetHref && audio.readyState >= 1) {
        startPlay();
      } else {
        audio.onloadedmetadata = startPlay;
        audio.oncanplay = startPlay;
        audio.onerror = () => {
          if (started || token !== audioPlayTokenRef.current) return;
          started = true;
          onBlocked?.(`音声ファイルの読み込みに失敗しました (${url})`);
        };
        audio.src = url;
        audio.load();
      }
    },
    [broadcastState]
  );

  /**
   * ブラウザの自動再生ポリシーを解除するため、無音WAVで `<audio>` 要素自体と Web Audio API の両方をアンロックする。
   * もし現在再生中のキューの音声がブロックされていた場合は、即座に現在位置から再生を再開する。
   */
  const unlockLiveAudioElement = useCallback(
    async (withTestChime = false) => {
      if (!liveAudioRef.current) {
        liveAudioRef.current = new Audio();
        liveAudioRef.current.preload = "auto";
      }
      const audio = liveAudioRef.current;
      const activePlan = liveActivePlanRef.current;

      // A preparing or paused cue owns this element too. Replacing its source
      // with the unlock WAV loses the pending seek/start callbacks.
      if (activePlan && engineStateRef.current.mediaState === "PREPARING") {
        if (activePlan.sceneData.audio) {
          // Use this gesture to unlock the actual cue element. Its existing
          // metadata/seek handlers still decide when the engine starts.
          void audio.play().catch(() => {});
        }
        return;
      }
      if (activePlan && engineStateRef.current.mediaState === "PAUSED") {
        if (withTestChime) await playAudioUnlockTestChime();
        return;
      }
      if (activePlan) {
        if (
          activePlan.sceneData.audio &&
          (activePlan.audioMode === "FALLBACK_AUDIO" || audio.paused)
        ) {
          const isSecondSeg = Boolean(
            activePlan.secondSegment && activePlan.secondSegmentTriggered
          );
          const targetUrl =
            isSecondSeg && activePlan.secondSegment
              ? activePlan.secondSegment.audioUrl
              : `/nova/${activePlan.sceneData.audio.replace(/^\/nova\//, "")}`;
          const targetSeek =
            isSecondSeg && activePlan.secondSegment
              ? Math.max(
                  0,
                  activePlan.elapsedSec - activePlan.secondSegment.switchAtSec
                )
              : activePlan.audioStartSec + activePlan.elapsedSec;
          const remDur = Math.max(
            0.5,
            activePlan.durationSec - activePlan.elapsedSec
          );
          playLiveAudioSegment(targetUrl, targetSeek, remDur);
        } else if (!engineStateRef.current.audioUnlocked) {
          const next = setAssetsAndAudioReady(engineStateRef.current, {
            assetsReady: engineStateRef.current.assetsReady,
            audioUnlocked: true,
            nowMs: Date.now(),
          });
          engineStateRef.current = next.state;
          setEngineState(next.state);
          broadcastState(next.state);
        }
        return;
      }

      // An idle unlock may finish after the controller starts the next cue.
      // Share the playback token so that its continuation cannot pause that
      // cue or restore the previously completed cue's source.
      const token = ++audioPlayTokenRef.current;
      audioReadyToSyncRef.current = false;
      audio.onended = null;
      audio.onloadedmetadata = null;
      audio.oncanplay = null;
      audio.onseeked = null;
      audio.onerror = null;
      const prevSrc = audio.src;
      audio.muted = false;
      audio.volume = 1.0;
      audio.src =
        "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
      try {
        await audio.play();
      } catch {
        // Leave audio locked if play() failed or a new cue aborted the unlock.
        return;
      }
      if (token !== audioPlayTokenRef.current) return;
      audio.pause();
      if (prevSrc && !prevSrc.startsWith("data:")) {
        audio.src = prevSrc;
      }
      if (withTestChime) {
        await playAudioUnlockTestChime();
      }
      if (token !== audioPlayTokenRef.current) return;
      setStatusNote(null);
      const next = setAssetsAndAudioReady(engineStateRef.current, {
        assetsReady: engineStateRef.current.assetsReady,
        audioUnlocked: true,
        nowMs: Date.now(),
      });
      engineStateRef.current = next.state;
      setEngineState(next.state);
      broadcastState(next.state);
    },
    [broadcastState, playLiveAudioSegment]
  );

  const executeEffectsRef = useRef<
    (effects: NovaMediaEffect[], currentState: NovaEngineState) => void
  >(() => {});

  const dispatchMediaEvent = useCallback(
    (ev: Parameters<typeof handleMediaLifecycleEvent>[1]) => {
      const current = engineStateRef.current;
      const res = handleMediaLifecycleEvent(current, ev);
      if (!res.accepted) return;
      engineStateRef.current = res.state;
      setEngineState(res.state);
      executeEffectsRef.current(res.effects, res.state);
      broadcastState(res.state);
    },
    [broadcastState]
  );

  const executeEffects = useCallback(
    (effects: NovaMediaEffect[], currentState: NovaEngineState) => {
      for (const eff of effects) {
        if (eff.kind === "PERSIST_RUN") {
          const saveRes = saveNovaRun(eff.run);
          if (!saveRes.ok) {
            const withErr = updateHoldReason(
              engineStateRef.current,
              "STORAGE_ERROR",
              true,
              Date.now()
            );
            engineStateRef.current = withErr;
            setEngineState(withErr);
          }
          continue;
        }

        if (eff.kind === "LOAD_AND_PLAY_CUE") {
          clearFixtureTimer();
          stopLiveAudio();

          // Manage 18:00 timer auto-reset / auto-stop across phases
          const t = shutdownTimerRef.current;
          if (
            eff.cueId === "Q01_INTRO" ||
            eff.cueId === "Q01_FILTER" ||
            eff.cueId === "Q01_POSITION" ||
            eff.cueId === "Q01_REPORT" ||
            eff.cueId === "Q02_ANALYSIS"
          ) {
            t.active = false;
            t.running = false;
            t.autoTriggeredInQ03 = false;
            t.autoStoppedInQ05 = false;
            syncShutdownTimerToWindow();
          } else if (
            eff.cueId === "Q05_EFFECT" ||
            eff.cueId === "Q05_SUCCESS" ||
            eff.cueId === "Q06_ENDING"
          ) {
            t.running = false;
            if (eff.cueId === "Q05_SUCCESS" || eff.cueId === "Q06_ENDING") {
              t.active = false;
            }
            syncShutdownTimerToWindow();
          }

          // 1. Synthetic test fixture mode (fast 2.5s cues for automated acceptance tests)
          if (usingTestFixturesRef.current) {
            const cueItem = findCueManifestItem(currentState.manifest, eff.cueId);
            const totalDurationSec = cueItem?.expectedDurationSec ?? 2.5;
            let elapsed = eff.startPositionSec ?? 0;

            if (
              rawScenesManifestRef.current &&
              usingLive3dStudioRef.current
            ) {
              const plan = buildLiveCuePlayPlan(
                rawScenesManifestRef.current,
                eff.cueId
              );
              if (plan) {
                liveActivePlanRef.current = {
                  playerEpoch: eff.playerEpoch,
                  playbackId: eff.playbackId,
                  cueId: eff.cueId,
                  sceneData: plan.sceneData,
                  audioStartSec: plan.audioStartSec,
                  audioEndSec: plan.audioEndSec,
                  durationSec: totalDurationSec,
                  secondSegmentTriggered: false,
                  secondSegment: plan.secondSegment,
                  elapsedSec: elapsed,
                  audioMode: plan.audioUrl ? "LOADING" : "SILENT_CUE",
                  wallClockAnchorMs: performance.now(),
                  wallClockAnchorElapsedSec: elapsed,
                };
                if (plan.audioUrl) {
                  playLiveAudioSegment(
                    plan.audioUrl,
                    plan.audioStartSec + elapsed,
                    totalDurationSec
                  );
                }
              }
            }

            setTimeout(() => {
              dispatchMediaEvent({
                kind: "MEDIA_PLAYING",
                playerEpoch: eff.playerEpoch,
                playbackId: eff.playbackId,
                durationSec: totalDurationSec,
                nowMs: Date.now(),
              });
            }, 25);

            fixtureTimerRef.current = setInterval(() => {
              const live = engineStateRef.current;
              if (
                live.playerEpoch !== eff.playerEpoch ||
                live.activePlaybackId !== eff.playbackId
              ) {
                clearFixtureTimer();
                return;
              }
              if (live.mediaState === "PAUSED") {
                return;
              }
              elapsed = Math.min(totalDurationSec, elapsed + 0.25);
              if (liveActivePlanRef.current) {
                liveActivePlanRef.current.elapsedSec = elapsed;
              }
              dispatchMediaEvent({
                kind: "MEDIA_PROGRESS",
                playerEpoch: eff.playerEpoch,
                playbackId: eff.playbackId,
                currentTimeSec: elapsed,
                durationSec: totalDurationSec,
                nowMs: Date.now(),
              });
              if (elapsed >= totalDurationSec) {
                clearFixtureTimer();
                lastCompletedCueIdRef.current = eff.cueId;
                stopLiveAudio();
                dispatchMediaEvent({
                  kind: "MEDIA_ENDED",
                  playerEpoch: eff.playerEpoch,
                  playbackId: eff.playbackId,
                  nowMs: Date.now(),
                });
              }
            }, 250);
            continue;
          }

          // 2. Built-in Live 3D VRM Studio Mode (when local MP4 override is not used)
          const hasLocalMp4 = objectUrlsRef.current.has(eff.filename);
          if (
            !hasLocalMp4 &&
            usingLive3dStudioRef.current &&
            rawScenesManifestRef.current
          ) {
            const plan = buildLiveCuePlayPlan(
              rawScenesManifestRef.current,
              eff.cueId
            );
            if (plan) {
              const startOffset = eff.startPositionSec ?? 0;
              const startInSecondSegment = Boolean(
                plan.secondSegment &&
                  startOffset >= plan.secondSegment.switchAtSec
              );
              liveActivePlanRef.current = {
                playerEpoch: eff.playerEpoch,
                playbackId: eff.playbackId,
                cueId: eff.cueId,
                sceneData: plan.sceneData,
                audioStartSec: plan.audioStartSec,
                audioEndSec: plan.audioEndSec,
                durationSec: plan.durationSec,
                secondSegmentTriggered: startInSecondSegment,
                secondSegment: plan.secondSegment,
                elapsedSec: startOffset,
                audioMode: plan.audioUrl ? "LOADING" : "SILENT_CUE",
                wallClockAnchorMs: performance.now(),
                wallClockAnchorElapsedSec: startOffset,
              };

              if (plan.audioUrl) {
                const initialUrl =
                  startInSecondSegment && plan.secondSegment
                    ? plan.secondSegment.audioUrl
                    : plan.audioUrl;
                const initialSeek =
                  startInSecondSegment && plan.secondSegment
                    ? Math.max(0, startOffset - plan.secondSegment.switchAtSec)
                    : plan.audioStartSec + startOffset;
                const remDur = Math.max(0.5, plan.durationSec - startOffset);

                playLiveAudioSegment(
                  initialUrl,
                  initialSeek,
                  remDur,
                  () => {
                    dispatchMediaEvent({
                      kind: "MEDIA_PLAYING",
                      playerEpoch: eff.playerEpoch,
                      playbackId: eff.playbackId,
                      durationSec: plan.durationSec,
                      nowMs: Date.now(),
                    });
                  },
                  (blockedMsg) => {
                    setStatusNote(
                      `上映画面の自動再生がブラウザ保護により保留されたため、操作画面側から音声出力中です。上映画面を1回クリックすると上映画面側へ切り替わります (${blockedMsg})`
                    );
                    dispatchMediaEvent({
                      kind: "MEDIA_PLAYING",
                      playerEpoch: eff.playerEpoch,
                      playbackId: eff.playbackId,
                      durationSec: plan.durationSec,
                      nowMs: Date.now(),
                    });
                  }
                );
              } else {
                // Silent cue (e.g. Q05_EFFECT 15.0s)
                setTimeout(() => {
                  dispatchMediaEvent({
                    kind: "MEDIA_PLAYING",
                    playerEpoch: eff.playerEpoch,
                    playbackId: eff.playbackId,
                    durationSec: plan.durationSec,
                    nowMs: Date.now(),
                  });
                }, 20);
              }
              continue;
            }
          }

          // 3. Real local MP4 playback on standby <video> element
          const objUrl = objectUrlsRef.current.get(eff.filename);
          if (!objUrl) {
            dispatchMediaEvent({
              kind: "MEDIA_BLOCKED",
              playerEpoch: eff.playerEpoch,
              playbackId: eff.playbackId,
              reason: `動画ファイル (${eff.filename}) のObject URLが見つかりません。`,
              nowMs: Date.now(),
            });
            continue;
          }

          const nextSlot: 0 | 1 = activeVideoSlotRef.current === 0 ? 1 : 0;
          const targetVideo =
            nextSlot === 0 ? videoARef.current : videoBRef.current;
          const prevVideo =
            nextSlot === 0 ? videoBRef.current : videoARef.current;

          if (!targetVideo) continue;

          targetVideo.loop = false;
          targetVideo.muted = false;
          targetVideo.src = objUrl;
          targetVideo.currentTime = eff.startPositionSec ?? 0;

          targetVideo.onplaying = () => {
            const commitSwitch = () => {
              setActiveVideoSlot(nextSlot);
              if (prevVideo) {
                prevVideo.pause();
              }
              dispatchMediaEvent({
                kind: "MEDIA_PLAYING",
                playerEpoch: eff.playerEpoch,
                playbackId: eff.playbackId,
                durationSec: Number.isFinite(targetVideo.duration)
                  ? targetVideo.duration
                  : 0,
                nowMs: Date.now(),
              });
            };
            const anyVid = targetVideo as HTMLVideoElement & {
              requestVideoFrameCallback?: (cb: () => void) => void;
            };
            if (typeof anyVid.requestVideoFrameCallback === "function") {
              anyVid.requestVideoFrameCallback(() => commitSwitch());
            } else {
              commitSwitch();
            }
          };

          targetVideo.ontimeupdate = () => {
            dispatchMediaEvent({
              kind: "MEDIA_PROGRESS",
              playerEpoch: eff.playerEpoch,
              playbackId: eff.playbackId,
              currentTimeSec: targetVideo.currentTime,
              durationSec: Number.isFinite(targetVideo.duration)
                ? targetVideo.duration
                : 0,
              nowMs: Date.now(),
            });
          };

          targetVideo.onended = () => {
            lastCompletedCueIdRef.current = eff.cueId;
            dispatchMediaEvent({
              kind: "MEDIA_ENDED",
              playerEpoch: eff.playerEpoch,
              playbackId: eff.playbackId,
              nowMs: Date.now(),
            });
          };

          targetVideo.onerror = () => {
            dispatchMediaEvent({
              kind: "MEDIA_BLOCKED",
              playerEpoch: eff.playerEpoch,
              playbackId: eff.playbackId,
              reason: `動画再生中にデコードエラーが発生しました (${eff.filename})`,
              nowMs: Date.now(),
            });
          };

          targetVideo.play().catch((err) => {
            dispatchMediaEvent({
              kind: "MEDIA_BLOCKED",
              playerEpoch: eff.playerEpoch,
              playbackId: eff.playbackId,
              reason: `ブラウザにより音声または自動再生がブロックされました (${
                err instanceof Error ? err.message : "play rejected"
              })`,
              nowMs: Date.now(),
            });
          });
          continue;
        }

        if (eff.kind === "PAUSE_ACTIVE") {
          if (liveActivePlanRef.current) {
            liveActivePlanRef.current.wallClockAnchorElapsedSec =
              liveActivePlanRef.current.elapsedSec;
            liveActivePlanRef.current.wallClockAnchorMs = performance.now();
          }
          if (liveAudioRef.current && !liveAudioRef.current.paused) {
            liveAudioRef.current.pause();
          }
          endpointRef.current?.send({
            type: "AUDIO_FALLBACK_STOP",
            role: "PLAYER",
          });
          if (!usingTestFixturesRef.current) {
            const activeVid =
              activeVideoSlotRef.current === 0
                ? videoARef.current
                : videoBRef.current;
            activeVid?.pause();
          }
          continue;
        }

        if (eff.kind === "RESUME_ACTIVE") {
          const ap = liveActivePlanRef.current;
          if (ap) {
            ap.wallClockAnchorElapsedSec = ap.elapsedSec;
            ap.wallClockAnchorMs = performance.now();
          }
          const sceneAudio = ap?.sceneData.audio;
          if (ap && sceneAudio) {
            const isSecondSeg = Boolean(
              ap.secondSegment && ap.secondSegmentTriggered
            );
            const targetUrl =
              isSecondSeg && ap.secondSegment
                ? ap.secondSegment.audioUrl
                : `/nova/${sceneAudio.replace(/^\/nova\//, "")}`;
            const targetSeek =
              isSecondSeg && ap.secondSegment
                ? Math.max(0, ap.elapsedSec - ap.secondSegment.switchAtSec)
                : ap.audioStartSec + ap.elapsedSec;
            const remDur = Math.max(0.5, ap.durationSec - ap.elapsedSec);
            playLiveAudioSegment(targetUrl, targetSeek, remDur);
          }
          if (
            !usingTestFixturesRef.current &&
            objectUrlsRef.current.size > 0
          ) {
            const activeVid =
              activeVideoSlotRef.current === 0
                ? videoARef.current
                : videoBRef.current;
            activeVid?.play().catch((err) => {
              dispatchMediaEvent({
                kind: "MEDIA_BLOCKED",
                playerEpoch: eff.playerEpoch,
                playbackId: eff.playbackId,
                reason: `再開時に play() が拒否されました (${
                  err instanceof Error ? err.message : "rejected"
                })`,
                nowMs: Date.now(),
              });
            });
          }
          continue;
        }

        if (eff.kind === "STOP_AND_SHOW_IDLE") {
          clearFixtureTimer();
          stopLiveAudio();
          if (usingTestFixturesRef.current || objectUrlsRef.current.size === 0) {
            continue;
          }
          const idleUrl =
            objectUrlsRef.current.get(eff.filename) ??
            objectUrlsRef.current.get("IDLE_NORMAL.mp4");
          if (!idleUrl) continue;

          const nextSlot: 0 | 1 = activeVideoSlotRef.current === 0 ? 1 : 0;
          const targetVideo =
            nextSlot === 0 ? videoARef.current : videoBRef.current;
          const prevVideo =
            nextSlot === 0 ? videoBRef.current : videoARef.current;

          if (!targetVideo) continue;
          targetVideo.onplaying = null;
          targetVideo.ontimeupdate = null;
          targetVideo.onended = null;
          targetVideo.onerror = null;
          targetVideo.loop = true;
          targetVideo.muted = true; // Idle loops are silent
          targetVideo.src = idleUrl;
          targetVideo
            .play()
            .then(() => {
              setActiveVideoSlot(nextSlot);
              prevVideo?.pause();
            })
            .catch(() => {});
        }
      }
    },
    [
      clearFixtureTimer,
      dispatchMediaEvent,
      playLiveAudioSegment,
      stopLiveAudio,
      syncShutdownTimerToWindow,
    ]
  );

  useEffect(() => {
    executeEffectsRef.current = executeEffects;
  }, [executeEffects]);

  // Load 3D VRM Studio script (`/nova/studio.js`) + `/nova/scenes_manifest.json` and run 60fps animation loop!
  useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    let rafId = 0;

    window.liveMode = true;
    syncShutdownTimerToWindow();

    // Inject Google Fonts for Orbitron & Noto Sans JP so canvas HUD looks crisp
    if (!document.getElementById("nova-live-fonts")) {
      const link = document.createElement("link");
      link.id = "nova-live-fonts";
      link.rel = "stylesheet";
      link.href =
        "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Noto+Sans+JP:wght@400;500;700;900&family=Orbitron:wght@500;700;900&display=swap";
      document.head.appendChild(link);
    }

    // Inject `/nova/studio.js` module once
    if (!document.getElementById("nova-studio-module")) {
      const script = document.createElement("script");
      script.id = "nova-studio-module";
      script.type = "module";
      script.src = "/nova/studio.js";
      document.body.appendChild(script);
    }

    // Fetch `/nova/scenes_manifest.json` and auto-mark Live 3D Studio assets READY!
    fetch("/nova/scenes_manifest.json")
      .then((res) => res.json())
      .then((manifestData: LiveStudioSceneData[]) => {
        if (cancelled) return;
        rawScenesManifestRef.current = manifestData;
        // Mark assetsReady = true automatically so Live 3D VRM mode works out-of-the-box without requiring MP4 file selection!
        if (!engineStateRef.current.assetsReady) {
          const liveManifest = {
            ...DEFAULT_NOVA_MANIFEST,
            countdownSyncEnabled: true,
          };
          const readyRes = setAssetsAndAudioReady(engineStateRef.current, {
            assetsReady: true,
            manifest: liveManifest,
            nowMs: Date.now(),
          });
          engineStateRef.current = readyRes.state;
          setEngineState(readyRes.state);
          broadcastState(readyRes.state);
        }
      })
      .catch((err) => {
        console.warn("Failed to load /nova/scenes_manifest.json:", err);
      });

    let lastTickTime = performance.now();
    let lastRenderTime = performance.now();
    let lastProgressDispatch = 0;

    /**
     * バックグラウンドタブや別ウィンドウの背面に隠れている時でも `setInterval` と `requestAnimationFrame` の
     * 両方から呼び出されるタイムライン進行関数。
     * これにより、1画面PCで `/staff/nova/control` タブを見ている間も：
     * - 音声の再生位置と進捗バー (`MEDIA_PROGRESS`) がリアルタイムに進む
     * - `Q01_FILTER` の後半音声切替 (22.847s) や `Q03_WARNING` の 41.029s スライス停止が確実に発火する
     * - 再生終了 (`MEDIA_ENDED`) が即座に発火し、後で `/staff/nova/output` タブを開いた時に「無音でアニメだけ最初から再生される」バグを防ぐ
     */
    const tickTimeline = (now: number) => {
      if (cancelled) return;
      const dt = Math.min(0.5, Math.max(0.001, (now - lastTickTime) / 1000));
      lastTickTime = now;

      if (window.vrmReady && !vrmLoadedRef.current) {
        vrmLoadedRef.current = true;
        setVrmLoaded(true);
      }

      // 1. Update 18-minute auto-shutdown countdown timer
      const tState = shutdownTimerRef.current;
      if (tState.running && tState.remainingSec > 0) {
        const prevFmt = tState.formatted;
        tState.remainingSec = Math.max(0, tState.remainingSec - dt);
        const nextFmt = formatTimerMMSS(tState.remainingSec);
        if (nextFmt !== prevFmt) {
          syncShutdownTimerToWindow();
        } else if (window.liveTimerState) {
          window.liveTimerState.remainingSec = tState.remainingSec;
        }
      }

      // 2. Drive active Live 3D cue playback timeline + audio slice + auto-timer triggers
      const activePlan = liveActivePlanRef.current;
      const liveEngine = engineStateRef.current;

      if (
        activePlan &&
        !usingTestFixturesRef.current &&
        liveEngine.mediaState === "PLAYING"
      ) {
        const audio = liveAudioRef.current;
        if (activePlan.audioMode === "OUTPUT_AUDIO" && audio) {
          if (audioReadyToSyncRef.current && !audio.seeking) {
            if (
              activePlan.secondSegment &&
              activePlan.secondSegmentTriggered
            ) {
              activePlan.elapsedSec =
                activePlan.secondSegment.switchAtSec + audio.currentTime;
            } else {
              const rel = audio.currentTime - activePlan.audioStartSec;
              if (rel >= -0.25 && rel <= activePlan.durationSec + 1.5) {
                activePlan.elapsedSec = Math.max(0, rel);
              }
            }
            if (
              audio.ended &&
              (!activePlan.secondSegment || activePlan.secondSegmentTriggered)
            ) {
              activePlan.elapsedSec = activePlan.durationSec;
            }
          }
        } else if (
          activePlan.audioMode === "FALLBACK_AUDIO" ||
          activePlan.audioMode === "SILENT_CUE"
        ) {
          const wallElapsed =
            activePlan.wallClockAnchorElapsedSec +
            Math.max(0, (now - activePlan.wallClockAnchorMs) / 1000);
          activePlan.elapsedSec = Math.min(activePlan.durationSec, wallElapsed);
        }

        // Check if Q01_FILTER needs to switch from 2a audio to 2b audio
        if (
          activePlan.secondSegment &&
          !activePlan.secondSegmentTriggered &&
          activePlan.elapsedSec >= activePlan.secondSegment.switchAtSec - 0.05
        ) {
          activePlan.secondSegmentTriggered = true;
          const seg2Duration = Math.max(
            0.5,
            activePlan.durationSec - activePlan.secondSegment.switchAtSec
          );
          playLiveAudioSegment(
            activePlan.secondSegment.audioUrl,
            0,
            seg2Duration
          );
        }

        // Auto-start 18:00 countdown timer when Q03_WARNING reaches chunk 4 ("保護機構が作動しました。18分後...")
        if (
          activePlan.cueId === "Q03_WARNING" &&
          !tState.autoTriggeredInQ03
        ) {
          const ch4Start = activePlan.sceneData.chunks[4]?.start ?? 20.25;
          if (activePlan.elapsedSec >= ch4Start) {
            tState.autoTriggeredInQ03 = true;
            tState.active = true;
            tState.running = true;
            syncShutdownTimerToWindow();
          }
        }

        // Auto-stop 18:00 countdown timer when Q05_COUNTDOWN reaches TRANSMIT_FIRE ("送信！")
        if (
          activePlan.cueId === "Q05_COUNTDOWN" &&
          !tState.autoStoppedInQ05
        ) {
          const fireStart = activePlan.sceneData.chunks[3]?.start ?? 2.98;
          if (activePlan.elapsedSec >= fireStart) {
            tState.autoStoppedInQ05 = true;
            tState.running = false;
            syncShutdownTimerToWindow();
          }
        }

        if (now - lastProgressDispatch > 220) {
          lastProgressDispatch = now;
          dispatchMediaEvent({
            kind: "MEDIA_PROGRESS",
            playerEpoch: activePlan.playerEpoch,
            playbackId: activePlan.playbackId,
            currentTimeSec: activePlan.elapsedSec,
            durationSec: activePlan.durationSec,
            nowMs: Date.now(),
          });
        }

        if (activePlan.elapsedSec >= activePlan.durationSec - 0.03) {
          const finishedEpoch = activePlan.playerEpoch;
          const finishedPbId = activePlan.playbackId;
          lastCompletedCueIdRef.current = activePlan.cueId;
          stopLiveAudio();
          dispatchMediaEvent({
            kind: "MEDIA_ENDED",
            playerEpoch: finishedEpoch,
            playbackId: finishedPbId,
            nowMs: Date.now(),
          });
        }
      }
    };

    const animate = (now: number) => {
      if (cancelled) return;
      rafId = requestAnimationFrame(animate);

      tickTimeline(now);

      const renderDt = Math.min(
        0.1,
        Math.max(0.001, (now - lastRenderTime) / 1000)
      );
      lastRenderTime = now;
      const animT = now / 1000;

      // 3. Render 60fps 3D VRM NOVA + Sci-Fi Monitor + Subtitles onto `#out` canvas!
      if (
        typeof window.renderSceneFrame === "function" &&
        rawScenesManifestRef.current
      ) {
        const currentPlan = liveActivePlanRef.current;
        if (currentPlan) {
          window.renderSceneFrame(
            currentPlan.sceneData,
            currentPlan.elapsedSec,
            animT,
            renderDt
          );
        } else {
          const idleScene = buildLiveIdleSceneData({
            rawManifest: rawScenesManifestRef.current,
            idleId: engineStateRef.current.activeIdleId,
            lastCompletedCueId: lastCompletedCueIdRef.current,
          });
          window.renderSceneFrame(idleScene, 0, animT, renderDt);
        }
      }
    };

    const bgInterval = setInterval(() => {
      tickTimeline(performance.now());
    }, 80);

    rafId = requestAnimationFrame(animate);
    return () => {
      cancelled = true;
      clearInterval(bgInterval);
      cancelAnimationFrame(rafId);
    };
  }, [
    broadcastState,
    dispatchMediaEvent,
    playLiveAudioSegment,
    stopLiveAudio,
    syncShutdownTimerToWindow,
  ]);

  const dispatchLocalIntent = useCallback(
    (intent: NovaIntentPayload) => {
      if (intent.kind === "TIMER_CONTROL") {
        handleTimerControlAction(intent.action, intent.deltaSec);
        return;
      }
      const current = engineStateRef.current;
      const env: NovaCommandEnvelope = {
        commandId: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        expectedRevision: current.run.revision,
        intent,
      };
      const res = handleCommandEnvelope(current, env, Date.now(), {
        bypassExpectedRevision: true,
      });
      engineStateRef.current = res.state;
      setEngineState(res.state);
      executeEffects(res.effects, res.state);
      broadcastState(res.state);
      if (!res.result.accepted && res.result.reason) {
        setStatusNote(res.result.reason);
      } else {
        setStatusNote(null);
      }
    },
    [broadcastState, executeEffects, handleTimerControlAction]
  );

  // Initialize single-instance lock and connect BroadcastChannel
  useEffect(() => {
    let lockRelease: (() => void) | null = null;
    let cancelled = false;
    const objectUrls = objectUrlsRef.current;

    if (!senderIdRef.current) {
      senderIdRef.current = `player-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    }

    acquireNovaRoleLock("PLAYER").then((lock) => {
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

      const lastSessionId = loadLastActiveSessionId() ?? "local-manual-session";
      const existingRun = loadNovaRunForSession(lastSessionId);
      const liveManifest = {
        ...DEFAULT_NOVA_MANIFEST,
        countdownSyncEnabled: true,
      };
      let hydrated = createInitialEngineState({
        sessionId: lastSessionId,
        manifest: liveManifest,
        existingRun,
      });
      if (rawScenesManifestRef.current) {
        hydrated = setAssetsAndAudioReady(hydrated, {
          assetsReady: true,
          manifest: liveManifest,
          nowMs: Date.now(),
        }).state;
      }
      engineStateRef.current = hydrated;
      setEngineState(hydrated);

      const endpoint = createNovaBroadcastEndpoint({
        role: "PLAYER",
        senderId: senderIdRef.current,
        onPeerPresenceChange: (connected) => {
          setPeerConnected(connected);
          if (!connected) {
            const next = updateHoldReason(
              engineStateRef.current,
              "CONTROLLER_MISSING",
              true,
              Date.now()
            );
            engineStateRef.current = next;
            setEngineState(next);
          } else {
            const next = updateHoldReason(
              engineStateRef.current,
              "CONTROLLER_MISSING",
              false,
              Date.now()
            );
            engineStateRef.current = next;
            setEngineState(next);
          }
        },
        onMessage: (msg) => {
          const current = engineStateRef.current;

          if (msg.type === "HELLO" || msg.type === "ATTACH") {
            if (current.localControlOverride && msg.type === "ATTACH") {
              const withPending: NovaEngineState = {
                ...current,
                pendingRemoteAttachControllerId: msg.senderId,
              };
              engineStateRef.current = withPending;
              setEngineState(withPending);
              broadcastState(withPending);
              return;
            }
            broadcastState(current);
            return;
          }

          if (msg.type === "SERVER_SNAPSHOT") {
            const snapRes = applyServerSnapshot(current, msg.snapshot, {
              isInitialOrReconnectedSync: msg.isInitialOrReconnectedSync,
              nowMs: Date.now(),
            });
            engineStateRef.current = snapRes.state;
            setEngineState(snapRes.state);
            executeEffectsRef.current(snapRes.effects, snapRes.state);
            broadcastState(snapRes.state);
            return;
          }

          if (msg.type === "SERVER_HOLD_UPDATE") {
            const held = updateHoldReason(
              current,
              msg.reason,
              msg.active,
              Date.now()
            );
            engineStateRef.current = held;
            setEngineState(held);
            broadcastState(held);
            return;
          }

          if (msg.type === "INTENT") {
            if (msg.envelope.intent.kind === "TIMER_CONTROL") {
              handleTimerControlAction(
                msg.envelope.intent.action,
                msg.envelope.intent.deltaSec
              );
              endpointRef.current?.send({
                type: "COMMAND_RESULT",
                role: "PLAYER",
                result: {
                  commandId: msg.envelope.commandId,
                  accepted: true,
                  revision: current.run.revision,
                },
              });
              return;
            }

            if (current.localControlOverride) {
              endpointRef.current?.send({
                type: "COMMAND_RESULT",
                role: "PLAYER",
                result: {
                  commandId: msg.envelope.commandId,
                  accepted: false,
                  revision: current.run.revision,
                  reason:
                    "上映画面がローカル緊急操作モード中のため、操作画面からの指示を保留しました。",
                },
              });
              return;
            }

            if (msg.envelope.intent.kind === "SWITCH_SESSION") {
              const { sessionId, mode } = msg.envelope.intent;
              const restored =
                mode === "RESTORE_EXISTING"
                  ? loadNovaRunForSession(sessionId)
                  : null;
              const switched = switchEngineSession(current, {
                newSessionId: sessionId,
                restoredRun: restored,
                nowMs: Date.now(),
              });
              lastCompletedCueIdRef.current = null;
              engineStateRef.current = switched.state;
              setEngineState(switched.state);
              executeEffectsRef.current(switched.effects, switched.state);
              endpointRef.current?.send({
                type: "COMMAND_RESULT",
                role: "PLAYER",
                result: {
                  commandId: msg.envelope.commandId,
                  accepted: true,
                  revision: switched.state.run.revision,
                },
              });
              broadcastState(switched.state);
              return;
            }

            const cmdRes = handleCommandEnvelope(
              current,
              msg.envelope,
              Date.now()
            );
            engineStateRef.current = cmdRes.state;
            setEngineState(cmdRes.state);
            executeEffectsRef.current(cmdRes.effects, cmdRes.state);
            endpointRef.current?.send({
              type: "COMMAND_RESULT",
              role: "PLAYER",
              result: cmdRes.result,
            });
            broadcastState(cmdRes.state);
          }
        },
      });

      endpointRef.current = endpoint;
      broadcastState(engineStateRef.current);
    });

    return () => {
      cancelled = true;
      clearFixtureTimer();
      stopLiveAudio();
      endpointRef.current?.close();
      lockRelease?.();
      for (const u of objectUrls.values()) {
        URL.revokeObjectURL(u);
      }
      objectUrls.clear();
    };
  }, [
    broadcastState,
    clearFixtureTimer,
    handleTimerControlAction,
    stopLiveAudio,
  ]);

  // Auto-unlock `<audio>` element on the very first click/tap/keypress anywhere on `/staff/nova/output`,
  // and if a cue is already playing with blocked audio, immediately resume audio at the current timestamp!
  useEffect(() => {
    const onUserGesture = () => {
      const activePlan = liveActivePlanRef.current;
      const audioPausedWhilePlaying = Boolean(
        activePlan &&
          activePlan.sceneData.audio &&
          engineStateRef.current.mediaState === "PLAYING" &&
          (!liveAudioRef.current || liveAudioRef.current.paused)
      );
      if (!engineStateRef.current.audioUnlocked || audioPausedWhilePlaying) {
        void unlockLiveAudioElement(false);
      }
    };
    window.addEventListener("pointerdown", onUserGesture, { passive: true });
    window.addEventListener("keydown", onUserGesture);
    return () => {
      window.removeEventListener("pointerdown", onUserGesture);
      window.removeEventListener("keydown", onUserGesture);
    };
  }, [unlockLiveAudioElement]);

  // Staff keyboard shortcuts on Output window:
  // Shift+S: toggle Setup drawer (never auto-opened to audience!)
  // Shift+O: toggle Emergency local control drawer
  // Esc: immediate stop to idle + disarm AUTO
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.shiftKey && (e.key === "S" || e.key === "s")) {
        e.preventDefault();
        setSetupDrawerOpen((v) => !v);
        return;
      }
      if (e.shiftKey && (e.key === "O" || e.key === "o")) {
        e.preventDefault();
        setEmergencyDrawerOpen((v) => {
          const nextOpen = !v;
          const nextState: NovaEngineState = {
            ...engineStateRef.current,
            localControlOverride: nextOpen,
          };
          engineStateRef.current = nextState;
          setEngineState(nextState);
          broadcastState(nextState);
          return nextOpen;
        });
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        dispatchLocalIntent({ kind: "EMERGENCY_ESC" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [broadcastState, dispatchLocalIntent]);

  // Periodically broadcast PLAYER_STATE so any newly opened or backgrounded Control window stays synchronized
  useEffect(() => {
    const timer = setInterval(() => {
      broadcastState(engineStateRef.current);
    }, 1000);
    return () => clearInterval(timer);
  }, [broadcastState]);

  // Handle local folder / file selection for MP4s and optional manifest.json
  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);

    let activeManifest = DEFAULT_NOVA_MANIFEST;
    const manifestFile = files.find(
      (f) => f.name.toLowerCase() === "manifest.json"
    );
    if (manifestFile) {
      try {
        const text = await manifestFile.text();
        const validated = validateManifestJson(JSON.parse(text));
        if (!validated.ok) {
          setStatusNote(`manifest.json エラー: ${validated.error}`);
          return;
        }
        activeManifest = validated.manifest;
      } catch (err) {
        setStatusNote(
          `manifest.json の読み込みに失敗しました: ${
            err instanceof Error ? err.message : "parse error"
          }`
        );
        return;
      }
    }

    const { report, fileMap } = await inspectSelectedAssets(
      activeManifest,
      files,
      (f) => probeVideoFileInBrowser(f),
      { verifySha256: true }
    );
    setInspectionReport(report);

    for (const oldUrl of objectUrlsRef.current.values()) {
      URL.revokeObjectURL(oldUrl);
    }
    objectUrlsRef.current.clear();

    for (const [name, f] of fileMap.entries()) {
      objectUrlsRef.current.set(name, URL.createObjectURL(f));
    }
    setHasLocalMp4Loaded(objectUrlsRef.current.size > 0);

    setUsingTestFixtures(false);
    usingTestFixturesRef.current = false;

    const readyRes = setAssetsAndAudioReady(engineStateRef.current, {
      assetsReady: report.ready,
      manifest: activeManifest,
      nowMs: Date.now(),
    });
    engineStateRef.current = readyRes.state;
    setEngineState(readyRes.state);
    executeEffects(readyRes.effects, readyRes.state);
    broadcastState(readyRes.state);
  };

  // Enable synthetic test-fixture assets (`[試験用素材 / NOT FOR PRODUCTION]`)
  const handleEnableTestFixtureMode = async () => {
    const testManifest = createTestFixtureManifest();
    await unlockLiveAudioElement(true);
    setUsingTestFixtures(true);
    usingTestFixturesRef.current = true;
    setInspectionReport({
      manifestVersion: testManifest.manifestVersion,
      isProductionAsset: false,
      ready: true,
      checkedAt: Date.now(),
      items: [],
      errors: [],
    });

    const readyRes = setAssetsAndAudioReady(engineStateRef.current, {
      assetsReady: true,
      audioUnlocked: true,
      manifest: testManifest,
      nowMs: Date.now(),
    });
    engineStateRef.current = readyRes.state;
    setEngineState(readyRes.state);
    executeEffects(readyRes.effects, readyRes.state);
    broadcastState(readyRes.state);
    setSetupDrawerOpen(false);
  };

  // Enable / Restore Live 3D VRM Mode
  const handleEnableLive3dStudioMode = async () => {
    await unlockLiveAudioElement(true);
    setUsingTestFixtures(false);
    usingTestFixturesRef.current = false;
    setUsingLive3dStudio(true);
    usingLive3dStudioRef.current = true;

    const liveManifest = {
      ...DEFAULT_NOVA_MANIFEST,
      countdownSyncEnabled: true,
    };
    const readyRes = setAssetsAndAudioReady(engineStateRef.current, {
      assetsReady: true,
      audioUnlocked: true,
      manifest: liveManifest,
      nowMs: Date.now(),
    });
    engineStateRef.current = readyRes.state;
    setEngineState(readyRes.state);
    executeEffects(readyRes.effects, readyRes.state);
    broadcastState(readyRes.state);
    setSetupDrawerOpen(false);
  };

  const handleAudioTestClick = async () => {
    await unlockLiveAudioElement(true);
    setStatusNote("音声ロック解放・テストトーン再生に成功しました。");
  };

  if (lockDenied) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-black p-8 text-center text-white">
        <div className="max-w-lg rounded-lg border border-red-500/60 bg-red-950/40 p-6">
          <h1 className="mb-2 text-xl font-bold text-red-300">
            上映画面（Output）が既に別タブで開かれています
          </h1>
          <p className="text-sm text-gray-300">
            二重音声・競合を防ぐため、2つ目の上映画面は待機モードで停止しました（Web Locks: machikane-nova-player）。
            既存の /staff/nova/output タブを使用してください。
          </p>
        </div>
      </div>
    );
  }

  const activeCueItem = engineState.activeCueId
    ? findCueManifestItem(engineState.manifest, engineState.activeCueId)
    : null;

  return (
    <div
      className="relative h-screen w-screen overflow-hidden bg-[#02050d] select-none flex items-center justify-center"
      data-testid="nova-output-root"
      data-media-state={engineState.mediaState}
      data-active-cue={engineState.activeCueId ?? "NONE"}
      data-active-idle={engineState.activeIdleId}
      data-vrm-ready={vrmLoaded ? "true" : "false"}
    >
      {/* Layer 1: Real-Time 60fps 3D VRM NOVA + Sci-Fi Observation Monitor + Live Comm Header + 18:00 Timer (`#out` 1920x1080 Canvas) */}
      <div
        id="stage"
        style={{
          width: 1920,
          height: 1080,
          transform: `scale(${stageScale})`,
          transformOrigin: "center center",
        }}
        className="relative shrink-0 shadow-[0_0_60px_rgba(0,0,0,0.9)]"
      >
        <canvas
          id="out"
          width={1920}
          height={1080}
          className="block h-[1080px] w-[1920px]"
        />
      </div>

      {/* Audio Unlock Prompt Pill (shown until the user clicks anywhere on `/staff/nova/output` once) */}
      {!engineState.audioUnlocked && !usingTestFixtures && (
        <button
          type="button"
          onClick={() => void unlockLiveAudioElement(true)}
          data-testid="output-audio-unlock-pill"
          className="absolute top-3 left-1/2 z-30 -translate-x-1/2 cursor-pointer rounded-full border border-cyan-400/70 bg-slate-950/90 px-4 py-1.5 font-mono text-xs font-semibold text-cyan-200 shadow-lg backdrop-blur transition hover:border-cyan-300 hover:bg-cyan-950/90"
        >
          🔊 画面を1回クリックして上映スピーカー音声を有効化 (Click anywhere to unlock audio)
        </button>
      )}

      {/* When running in synthetic Test-Fixture Mode, show clear non-production badge & script caption for test verification */}
      {usingTestFixtures && (
        <div
          className="pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 text-center"
          data-testid="output-test-fixture-overlay"
        >
          <div className="inline-block rounded border border-amber-400/60 bg-amber-950/80 px-3 py-1 font-mono text-xs text-amber-200">
            [試験用素材モード / NOT FOR PRODUCTION]
          </div>
          {activeCueItem ? (
            <div className="sr-only" data-testid="output-active-script">
              {activeCueItem.scriptExcerpt}
            </div>
          ) : (
            <div className="sr-only" data-testid="output-idle-indicator">
              待機ループ表示中: {engineState.activeIdleId}
            </div>
          )}
        </div>
      )}

      {/* Layer 2: Dual <video> elements when local MP4 overrides are loaded */}
      <video
        ref={videoARef}
        playsInline
        className={`pointer-events-none absolute inset-0 h-full w-full object-contain transition-opacity duration-150 ${
          !usingTestFixtures &&
          hasLocalMp4Loaded &&
          engineState.assetsReady &&
          activeVideoSlot === 0
            ? "opacity-100"
            : "opacity-0"
        }`}
      />
      <video
        ref={videoBRef}
        playsInline
        className={`pointer-events-none absolute inset-0 h-full w-full object-contain transition-opacity duration-150 ${
          !usingTestFixtures &&
          hasLocalMp4Loaded &&
          engineState.assetsReady &&
          activeVideoSlot === 1
            ? "opacity-100"
            : "opacity-0"
        }`}
      />

      {/* Corner discrete staff trigger hotspot (invisible to audience unless hovered, or opened before show via Shift+S) */}
      <div className="group absolute top-2 right-2 z-30 flex gap-2 opacity-0 transition-opacity hover:opacity-100 focus-within:opacity-100">
        <button
          type="button"
          onClick={() => setSetupDrawerOpen((v) => !v)}
          data-testid="open-output-setup-btn"
          className="rounded bg-slate-900/90 px-2.5 py-1 font-mono text-xs text-slate-200 border border-slate-700"
        >
          素材・音声設定 (Shift+S)
        </button>
        <button
          type="button"
          onClick={() => {
            const nextOpen = !emergencyDrawerOpen;
            setEmergencyDrawerOpen(nextOpen);
            const nextState: NovaEngineState = {
              ...engineStateRef.current,
              localControlOverride: nextOpen,
            };
            engineStateRef.current = nextState;
            setEngineState(nextState);
            broadcastState(nextState);
          }}
          data-testid="open-output-emergency-btn"
          className="rounded bg-amber-950/90 px-2.5 py-1 font-mono text-xs text-amber-200 border border-amber-700"
        >
          緊急ローカル操作 (Shift+O)
        </button>
      </div>

      {/* Staff Setup Drawer (Only shown when explicitly toggled by staff via Shift+S or top-right button; never auto-opened on reload/error T17) */}
      {setupDrawerOpen && (
        <div
          className="absolute inset-y-0 right-0 z-40 w-full max-w-xl overflow-y-auto border-l border-slate-700 bg-slate-950/95 p-6 text-slate-100 shadow-2xl backdrop-blur-md"
          data-testid="output-setup-drawer"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-bold text-white">
                開場前セットアップ（上映画面 / Output）
              </h2>
              <p className="text-xs text-slate-400">
                ※本番中は Shift+S でこのパネルを閉じてプロジェクターへ全画面（F11）表示してください
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSetupDrawerOpen(false)}
              className="rounded border border-slate-700 bg-slate-800 px-3 py-1 text-xs hover:bg-slate-700"
            >
              閉じる (Shift+S)
            </button>
          </div>

          <div className="mt-4 space-y-5 text-sm">
            {/* 1. Live 3D VRM Mode (Default) vs Local MP4 Override */}
            <div className="rounded-lg border border-cyan-500/40 bg-cyan-950/30 p-4">
              <div className="font-semibold text-cyan-300">
                1. リアルタイム3D VRM ノヴァ通信システム（標準・待機モーション付）
              </div>
              <p className="mt-1 text-xs text-slate-300">
                待機中もノヴァがリアルタイムに呼吸・まばたきし、左側の観測モニター・音声リップシンク・18分自動遮断タイマーが連動します。
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleEnableLive3dStudioMode}
                  className="rounded bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400"
                >
                  3Dライブ通信モードで音声ロック解除＆準備完了にする
                </button>
                <button
                  type="button"
                  onClick={handleEnableTestFixtureMode}
                  data-testid="enable-test-fixture-btn"
                  className="rounded border border-amber-500/60 bg-amber-950/60 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-900/60"
                >
                  試験用素材モードで準備完了にする (高速受入検証用)
                </button>
              </div>
            </div>

            {/* 2. Optional Local MP4 Folder Picker */}
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
              <div className="font-semibold text-slate-300">
                2. （任意）ローカルMP4動画ファイルで上書きする場合
              </div>
              <p className="mt-1 text-xs text-slate-400">
                事前レンダリング済みのMP4動画フォルダ（Q01_INTRO.mp4〜Q06_ENDING.mp4等）を使用したい場合のみ選択してください。
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <label className="cursor-pointer rounded bg-slate-800 border border-slate-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700">
                  MP4動画ファイル群を選択 (複数可)
                  <input
                    type="file"
                    multiple
                    accept="video/mp4,video/webm,application/json"
                    onChange={(e) => handleFilesSelected(e.target.files)}
                    className="hidden"
                    data-testid="output-file-input"
                  />
                </label>
              </div>
            </div>

            {/* 3. Audio Unlock & Test Chime */}
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
              <div className="font-semibold text-cyan-300">
                3. 音声ロック解放・スピーカー出力確認
              </div>
              <p className="mt-1 text-xs text-slate-400">
                ブラウザの自動再生制限を解除し、会場スピーカーからテストチャイムが鳴るか確認します。
              </p>
              <div className="mt-3 flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleAudioTestClick}
                  data-testid="output-audio-unlock-btn"
                  className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  音声テスト音を鳴らす (Unlock Audio)
                </button>
                <span className="font-mono text-xs">
                  状態:{" "}
                  {engineState.audioUnlocked ? (
                    <span className="text-emerald-400">UNLOCKED</span>
                  ) : (
                    <span className="text-amber-400">未確認</span>
                  )}
                </span>
              </div>
            </div>

            {/* 4. Asset Inspection Report */}
            {inspectionReport && (
              <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-cyan-300">
                    素材検査レポート ({inspectionReport.manifestVersion})
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-xs ${
                      inspectionReport.ready
                        ? "bg-emerald-950 text-emerald-300"
                        : "bg-red-950 text-red-300"
                    }`}
                  >
                    {inspectionReport.ready ? "READY" : "ERROR"}
                  </span>
                </div>
                {inspectionReport.errors.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-red-300">
                    {inspectionReport.errors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {statusNote && (
              <div className="rounded border border-amber-500/40 bg-amber-950/40 p-3 text-xs text-amber-200">
                {statusNote}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Emergency Local Control Drawer (T11: Only when staff presses Shift+O on Output window) */}
      {emergencyDrawerOpen && (
        <div
          className="absolute bottom-4 left-4 z-40 max-w-xl rounded-lg border border-amber-500/70 bg-slate-950/95 p-4 text-xs text-slate-100 shadow-2xl"
          data-testid="output-emergency-drawer"
        >
          <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-2">
            <span className="font-bold text-amber-300">
              緊急ローカル操作モード (Shift+O で解除)
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              Control接続: {peerConnected ? "ONLINE" : "OFFLINE"} | 遮断タイマー:{" "}
              {shutdownTimer.formatted}
            </span>
          </div>

          {engineState.pendingRemoteAttachControllerId && (
            <div className="mt-2 flex items-center justify-between rounded bg-cyan-950/70 p-2 text-cyan-200">
              <span>操作画面 (Control) からの再接続要求があります</span>
              <button
                type="button"
                onClick={() => {
                  setEmergencyDrawerOpen(false);
                  const nextState: NovaEngineState = {
                    ...engineStateRef.current,
                    localControlOverride: false,
                    pendingRemoteAttachControllerId: null,
                  };
                  engineStateRef.current = nextState;
                  setEngineState(nextState);
                  broadcastState(nextState);
                }}
                className="rounded bg-cyan-600 px-2 py-1 font-semibold text-white"
              >
                操作画面へ権限を戻す
              </button>
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            {engineState.nextCandidateCueId && (
              <button
                type="button"
                onClick={() =>
                  dispatchLocalIntent({
                    kind: "PLAY",
                    cueId: engineState.nextCandidateCueId!,
                  })
                }
                className="rounded bg-cyan-600 px-3 py-1.5 font-semibold text-white"
              >
                次を再生: {engineState.nextCandidateCueId}
              </button>
            )}
            <button
              type="button"
              onClick={() => dispatchLocalIntent({ kind: "PAUSE" })}
              className="rounded bg-slate-800 px-2.5 py-1.5"
            >
              一時停止
            </button>
            <button
              type="button"
              onClick={() => dispatchLocalIntent({ kind: "RESUME" })}
              className="rounded bg-slate-800 px-2.5 py-1.5"
            >
              再開
            </button>
            <button
              type="button"
              onClick={() => dispatchLocalIntent({ kind: "STOP_TO_IDLE" })}
              className="rounded bg-red-800 px-2.5 py-1.5 text-white"
            >
              待機へ戻す (Esc)
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select
              value={engineState.run.selectedCueId ?? "Q01_INTRO"}
              onChange={(e) =>
                dispatchLocalIntent({
                  kind: "SELECT_CUE",
                  cueId: e.target.value as NovaCueId,
                })
              }
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs"
            >
              {NOVA_CUE_IDS.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                dispatchLocalIntent({
                  kind: "PLAY",
                  cueId: engineState.run.selectedCueId ?? "Q01_INTRO",
                  interruptCurrent: true,
                })
              }
              className="rounded border border-slate-600 bg-slate-800 px-2.5 py-1"
            >
              選択キューを強制再生
            </button>
            <button
              type="button"
              onClick={() =>
                dispatchLocalIntent({
                  kind: "TIMER_CONTROL",
                  action: "TOGGLE",
                })
              }
              className="rounded border border-rose-500/60 bg-rose-950/70 px-2.5 py-1 text-rose-200"
            >
              18分タイマー開始/停止
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
