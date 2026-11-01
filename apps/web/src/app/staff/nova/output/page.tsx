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
  type NovaCommandResult,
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
import { useStaffSession } from "@/features/staff/session-management/StaffSessionProvider";
import { LiveNovaAudio } from "@/features/nova/live-audio";
import { ScheduledNovaAudio } from "@/features/nova/scheduled-audio";
import { serverClock } from "@/lib/game-server/server-clock";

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
  const { management, fresh, busy } = useStaffSession();
  const selectedSessionId = fresh && !busy ? management?.currentSession?.sessionId ?? null : null;
  const selectedSessionRef = useRef<string | null>(selectedSessionId);
  useEffect(() => { selectedSessionRef.current = selectedSessionId; }, [selectedSessionId]);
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
  const switchResultsRef = useRef<Map<string, NovaCommandResult>>(new Map());
  const usingTestFixturesRef = useRef(usingTestFixtures);
  const usingLive3dStudioRef = useRef(usingLive3dStudio);
  const rawScenesManifestRef = useRef<LiveStudioSceneData[] | null>(null);
  const liveAudioRef = useRef<HTMLAudioElement | null>(null);
  const [liveAudio] = useState(() => new LiveNovaAudio());
  const [scheduledAudio] = useState(() => new ScheduledNovaAudio({ now: () => serverClock.now() }));
  const liveActivePlanRef = useRef<{
    playerEpoch: string;
    playbackId: string;
    cueId: NovaCueId;
    sceneData: LiveStudioSceneData;
    audioUrl?: string | null;
    audioStartSec: number;
    audioEndSec: number;
    durationSec: number;
    secondSegmentTriggered: boolean;
    secondSegment?: { audioUrl: string; switchAtSec: number };
    elapsedSec: number;
    scheduledStartAtMs?: number;
    /** Scene held during the warning sound, before the first spoken subtitle. */
    holdSceneData?: LiveStudioSceneData;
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

  useEffect(() => {
    const current = engineStateRef.current;
    const next = updateHoldReason(
      current,
      "SESSION_SWITCH_PENDING",
      !selectedSessionId || current.run.sessionId !== selectedSessionId,
      Date.now()
    );
    engineStateRef.current = next;
    setEngineState(next);
    broadcastState(next);
  }, [selectedSessionId, engineState.run.sessionId, broadcastState]);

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
    scheduledAudio.stop();
    liveAudio.stop();
    liveActivePlanRef.current = null;
  }, [scheduledAudio, liveAudio]);

  useEffect(() => {
    const unlock = () => { void scheduledAudio.unlock().catch(() => {}); };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      scheduledAudio.dispose();
    };
  }, [scheduledAudio]);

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

  const finishLiveCue = useCallback((plan: NonNullable<typeof liveActivePlanRef.current>) => {
    if (liveActivePlanRef.current !== plan) return;
    lastCompletedCueIdRef.current = plan.cueId;
    stopLiveAudio();
    dispatchMediaEvent({ kind: "MEDIA_ENDED", playerEpoch: plan.playerEpoch,
      playbackId: plan.playbackId, nowMs: Date.now() });
  }, [stopLiveAudio, dispatchMediaEvent]);

  const startLiveAudio = useCallback((plan: NonNullable<typeof liveActivePlanRef.current>, url: string, startSec: number) => {
    const isCurrent = () => liveActivePlanRef.current === plan;
    const playSegment = (segmentUrl: string, offset: number) => {
      if (!isCurrent()) return;
      const audio = liveAudioRef.current ?? new Audio();
      liveAudioRef.current = audio;
      audio.preload = "auto";
      liveAudio.play({ audio, url: segmentUrl, startSec: offset,
        onStarted: () => {
          if (!isCurrent() || engineStateRef.current.mediaState !== "PREPARING") return;
          dispatchMediaEvent({ kind: "MEDIA_PLAYING", playerEpoch: plan.playerEpoch,
            playbackId: plan.playbackId, durationSec: plan.durationSec, nowMs: Date.now() });
        },
        onBlocked: (reason) => {
          if (!isCurrent()) return;
          stopLiveAudio();
          dispatchMediaEvent({ kind: "MEDIA_BLOCKED", playerEpoch: plan.playerEpoch,
            playbackId: plan.playbackId, reason, nowMs: Date.now() });
        },
        onEnded: () => {
          if (!isCurrent()) return;
          if (plan.secondSegment && !plan.secondSegmentTriggered) {
            plan.secondSegmentTriggered = true;
            plan.elapsedSec = plan.secondSegment.switchAtSec;
            playSegment(plan.secondSegment.audioUrl, 0);
          } else {
            finishLiveCue(plan);
          }
        },
      });
    };
    playSegment(url, startSec);
  }, [dispatchMediaEvent, finishLiveCue, liveAudio, stopLiveAudio]);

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
                  audioUrl: plan.audioUrl,
                  audioStartSec: plan.audioStartSec,
                  audioEndSec: plan.audioEndSec,
                  durationSec: totalDurationSec,
                  secondSegmentTriggered: false,
                  secondSegment: plan.secondSegment,
                  elapsedSec: elapsed,
                };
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
                liveActivePlanRef.current = null;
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
            (!hasLocalMp4 || eff.scheduledStartAtMs !== undefined) &&
            (usingLive3dStudioRef.current || eff.scheduledStartAtMs !== undefined) &&
            rawScenesManifestRef.current
          ) {
            const plan = buildLiveCuePlayPlan(
              rawScenesManifestRef.current,
              eff.cueId
            );
            if (plan) {
              const startOffset = eff.startPositionSec ?? 0;
              liveActivePlanRef.current = {
                playerEpoch: eff.playerEpoch,
                playbackId: eff.playbackId,
                cueId: eff.cueId,
                sceneData: plan.sceneData,
                audioUrl: plan.audioUrl,
                audioStartSec: plan.audioStartSec,
                audioEndSec: plan.audioEndSec,
                durationSec: plan.durationSec,
                secondSegmentTriggered: false,
                secondSegment: plan.secondSegment,
                elapsedSec: startOffset,
                scheduledStartAtMs: eff.scheduledStartAtMs,
              };

              if (plan.audioUrl && eff.scheduledStartAtMs !== undefined) {
                const isCurrent = () => engineStateRef.current.playerEpoch === eff.playerEpoch &&
                  engineStateRef.current.activePlaybackId === eff.playbackId;
                void scheduledAudio.play({
                  url: plan.audioUrl, startAtMs: eff.scheduledStartAtMs,
                  audioStartSec: plan.audioStartSec, durationSec: plan.durationSec,
                  onInterrupted: (reason) => {
                    if (!isCurrent()) return;
                    stopLiveAudio();
                    dispatchMediaEvent({ kind: "MEDIA_BLOCKED", playerEpoch: eff.playerEpoch,
                      playbackId: eff.playbackId, reason, nowMs: serverClock.now() });
                  },
                  onEnded: () => {
                    if (!isCurrent()) return;
                    lastCompletedCueIdRef.current = eff.cueId;
                    liveActivePlanRef.current = null;
                    dispatchMediaEvent({ kind: "MEDIA_ENDED", playerEpoch: eff.playerEpoch,
                      playbackId: eff.playbackId, nowMs: serverClock.now() });
                  },
                }).then((started) => {
                  if (!started || !isCurrent()) return;
                  dispatchMediaEvent({ kind: "MEDIA_PLAYING", playerEpoch: eff.playerEpoch,
                    playbackId: eff.playbackId, durationSec: plan.durationSec, nowMs: serverClock.now() });
                }).catch((error: unknown) => {
                  if (!isCurrent()) return;
                  stopLiveAudio();
                  dispatchMediaEvent({ kind: "MEDIA_BLOCKED", playerEpoch: eff.playerEpoch,
                    playbackId: eff.playbackId, reason: error instanceof Error ? error.message : "カウントダウン音声を再生できません。",
                    nowMs: serverClock.now() });
                });
                continue;
              }

              const activePlan = liveActivePlanRef.current;
              if (!activePlan) continue;
              const startPlayback = () => {
                if (liveActivePlanRef.current !== activePlan) return;
                activePlan.holdSceneData = undefined;
                if (plan.audioUrl) {
                  if (plan.secondSegment && startOffset >= plan.secondSegment.switchAtSec) {
                    activePlan.secondSegmentTriggered = true;
                    startLiveAudio(activePlan, plan.secondSegment.audioUrl, startOffset - plan.secondSegment.switchAtSec);
                  } else {
                    startLiveAudio(activePlan, plan.audioUrl, plan.audioStartSec + startOffset);
                  }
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
              };
              // Preserve main's warning sound lead-in without allowing a stopped
              // or replaced preparation to start speaking later.
              const startDelayMs = startOffset === 0 ? plan.startDelayMs ?? 0 : 0;
              if (startDelayMs > 0) {
                activePlan.holdSceneData = {
                  ...plan.sceneData,
                  chunks: plan.sceneData.chunks.map((chunk, index) =>
                    index === 0 ? { ...chunk, caption: "" } : chunk
                  ),
                };
                setTimeout(startPlayback, startDelayMs);
              } else {
                startPlayback();
              }
              continue;
            }
          }

          // 3. Real local MP4 playback on standby <video> element
          if (eff.scheduledStartAtMs !== undefined) {
            dispatchMediaEvent({ kind: "MEDIA_BLOCKED", playerEpoch: eff.playerEpoch,
              playbackId: eff.playbackId, reason: "同期カウントダウンの音声素材が未準備です。停止波はServerの予約時刻に従います。",
              nowMs: serverClock.now() });
            continue;
          }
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
          liveAudio.stop();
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
          const plan = liveActivePlanRef.current;
          if (plan?.audioUrl) {
            const second = plan.secondSegmentTriggered ? plan.secondSegment : undefined;
            startLiveAudio(plan, second?.audioUrl ?? plan.audioUrl,
              second ? plan.elapsedSec - second.switchAtSec : plan.audioStartSec + plan.elapsedSec);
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
      stopLiveAudio,
      scheduledAudio,
      liveAudio,
      startLiveAudio,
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
        const countdown = buildLiveCuePlayPlan(manifestData, "Q05_COUNTDOWN");
        if (countdown?.audioUrl) void scheduledAudio.preload(countdown.audioUrl).catch(() => {});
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

    let lastFrameTime = performance.now();
    let lastTickTime = lastFrameTime;
    let lastProgressDispatch = 0;

    const tickTimeline = (now: number) => {
      const dt = Math.max(0, (now - lastTickTime) / 1000);
      lastTickTime = now;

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
        if (activePlan.scheduledStartAtMs !== undefined) {
          activePlan.elapsedSec = scheduledAudio.positionSec() ?? activePlan.elapsedSec;
        } else if (activePlan.audioUrl) {
          // Loading, seeking and blocked playback must never advance a silent timeline.
          if (!audio || !liveAudio.ready || audio.paused || audio.seeking) return;
          if (
            activePlan.secondSegment &&
            activePlan.secondSegmentTriggered
          ) {
            activePlan.elapsedSec =
              activePlan.secondSegment.switchAtSec + audio.currentTime;
          } else {
            activePlan.elapsedSec = Math.max(
              0,
              audio.currentTime - activePlan.audioStartSec
            );
          }
        } else {
          activePlan.elapsedSec = Math.min(
            activePlan.durationSec,
            activePlan.elapsedSec + dt
          );
        }

        // Check if Q01_FILTER needs to switch from 2a audio to 2b audio
        if (
          activePlan.secondSegment &&
          !activePlan.secondSegmentTriggered &&
          activePlan.elapsedSec >= activePlan.secondSegment.switchAtSec - 0.05
        ) {
          activePlan.secondSegmentTriggered = true;
          activePlan.elapsedSec = activePlan.secondSegment.switchAtSec;
          startLiveAudio(activePlan, activePlan.secondSegment.audioUrl, 0);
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
          finishLiveCue(activePlan);
        }
      }

    };

    // Background tabs may stop animation frames while their audio keeps playing.
    const timelineTimer = setInterval(() => tickTimeline(performance.now()), 80);
    const animate = (now: number) => {
      if (cancelled) return;
      rafId = requestAnimationFrame(animate);
      tickTimeline(performance.now());
      const dt = Math.min(0.1, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      const animT = now / 1000;
      const liveEngine = engineStateRef.current;
      if (window.vrmReady && !vrmLoaded) setVrmLoaded(true);

      // 3. Render 60fps 3D VRM NOVA + Sci-Fi Monitor + Subtitles onto `#out` canvas!
      if (
        typeof window.renderSceneFrame === "function" &&
        rawScenesManifestRef.current
      ) {
        const currentPlan = liveActivePlanRef.current;
        if (currentPlan) {
          window.renderSceneFrame(
            currentPlan.holdSceneData ?? currentPlan.sceneData,
            currentPlan.elapsedSec,
            animT,
            dt
          );
        } else {
          const idleScene = buildLiveIdleSceneData({
            rawManifest: rawScenesManifestRef.current,
            idleId: liveEngine.activeIdleId,
            lastCompletedCueId: lastCompletedCueIdRef.current,
          });
          window.renderSceneFrame(idleScene, 0, animT, dt);
        }
      }
    };

    rafId = requestAnimationFrame(animate);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      clearInterval(timelineTimer);
    };
  }, [
    broadcastState,
    dispatchMediaEvent,
    stopLiveAudio,
    syncShutdownTimerToWindow,
    vrmLoaded,
    scheduledAudio,
    liveAudio,
    startLiveAudio,
    finishLiveCue,
  ]);

  const dispatchLocalIntent = useCallback(
    (intent: NovaIntentPayload) => {
      if (intent.kind !== "STOP_TO_IDLE" && intent.kind !== "EMERGENCY_ESC"
        && (!selectedSessionRef.current || engineStateRef.current.run.sessionId !== selectedSessionRef.current)) {
        setStatusNote("Staff Webの対象セッションとNOVA Runが一致するまで緊急操作できません。");
        return;
      }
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
            if (!selectedSessionRef.current || msg.snapshot.sessionId !== selectedSessionRef.current) {
              const held = updateHoldReason(current, "SESSION_SWITCH_PENDING", true, Date.now());
              engineStateRef.current = held;
              setEngineState(held);
              broadcastState(held);
              return;
            }
            const snapRes = applyServerSnapshot(current, msg.snapshot, {
              isInitialOrReconnectedSync: msg.isInitialOrReconnectedSync,
              nowMs: serverClock.now(),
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
              msg.reason === "SESSION_SWITCH_PENDING"
                ? msg.active || !selectedSessionRef.current || current.run.sessionId !== selectedSessionRef.current
                : msg.active,
              Date.now()
            );
            engineStateRef.current = held;
            setEngineState(held);
            broadcastState(held);
            return;
          }

          if (msg.type === "INTENT") {
            const priorSwitch = switchResultsRef.current.get(msg.envelope.commandId);
            if (priorSwitch) {
              endpointRef.current?.send({ type: "COMMAND_RESULT", role: "PLAYER", result: priorSwitch });
              broadcastState(current);
              return;
            }
            if (msg.envelope.intent.kind !== "SWITCH_SESSION"
              && msg.envelope.intent.kind !== "STOP_TO_IDLE"
              && msg.envelope.intent.kind !== "EMERGENCY_ESC"
              && (!selectedSessionRef.current || current.run.sessionId !== selectedSessionRef.current)) {
              endpointRef.current?.send({
                type: "COMMAND_RESULT", role: "PLAYER",
                result: { commandId: msg.envelope.commandId, accepted: false, revision: current.run.revision,
                  reason: "上映画面のStaff Web対象セッションとNOVA Runが一致しません。" },
              });
              return;
            }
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
              if (!selectedSessionRef.current || sessionId !== selectedSessionRef.current) {
                endpointRef.current?.send({
                  type: "COMMAND_RESULT", role: "PLAYER",
                  result: { commandId: msg.envelope.commandId, accepted: false, revision: current.run.revision,
                    reason: selectedSessionRef.current
                      ? "上映画面のStaff Web対象セッションと一致しません。状態を確認して再試行してください。"
                      : "上映画面のStaff Web対象セッションを確認中です。" },
                });
                return;
              }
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
              const result: NovaCommandResult = {
                commandId: msg.envelope.commandId,
                accepted: true,
                revision: switched.state.run.revision,
              };
              switchResultsRef.current.set(msg.envelope.commandId, result);
              if (switchResultsRef.current.size > 100) {
                const oldest = switchResultsRef.current.keys().next().value;
                if (oldest) switchResultsRef.current.delete(oldest);
              }
              endpointRef.current?.send({
                type: "COMMAND_RESULT",
                role: "PLAYER",
                result,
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
    const chime = await playAudioUnlockTestChime();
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
      audioUnlocked: chime.ok,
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
    const chime = await playAudioUnlockTestChime();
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
      audioUnlocked: chime.ok,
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
    const res = await playAudioUnlockTestChime();
    if (res.ok) {
      const next = setAssetsAndAudioReady(engineStateRef.current, {
        assetsReady: engineStateRef.current.assetsReady,
        audioUnlocked: true,
        nowMs: Date.now(),
      });
      engineStateRef.current = next.state;
      setEngineState(next.state);
      broadcastState(next.state);
      setStatusNote("音声ロック解放・テストトーン再生に成功しました。");
    } else {
      setStatusNote(res.error ?? "音声テストに失敗しました。");
    }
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
                {process.env.NODE_ENV !== "production" && <button
                  type="button"
                  onClick={handleEnableTestFixtureMode}
                  data-testid="enable-test-fixture-btn"
                  className="rounded border border-amber-500/60 bg-amber-950/60 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-900/60"
                >
                  試験用素材モードで準備完了にする (高速受入検証用)
                </button>}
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
