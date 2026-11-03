"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_NOVA_MANIFEST,
  findCueManifestItem,
  inspectSelectedAssets,
  validateManifestJson,
} from "@/features/nova/cue-manifest";
import {
  applyHoldReason,
  applyServerSnapshot,
  applyShutdownRemaining,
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
  isTimeLeftCue,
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
import { useNovaTargetSession } from "@/features/nova/use-nova-target-session";
import { NovaStopWaveProjection } from "@/features/nova/stop-wave-projection";
import { NovaAchievementResultsProjection } from "@/features/nova/achievement-results-projection";
import { isFreshAchievementSnapshot, resolveNovaTeamAchievements } from "@/features/nova/achievement-results";
import {
  checkShouldLatchAchievement,
  clearOtherAchievementSession,
  loadAchievementLatch,
  saveAchievementLatch,
  sanitizeAchievementResolution,
  type SanitizedAchievementPresentation,
} from "@/features/nova/achievement-hold";
import { novaServerNow } from "@/features/nova/stop-wave";
import { evaluateStopWaveSync } from "@/features/nova/conditions";
import {
  freezeNovaShutdownTimer,
  initialNovaShutdownTimer,
  novaRemainingSecForTimeLeft,
  novaTimerDeadline,
  showNovaShutdownTimer,
  toNovaShutdownTimerState,
  type NovaDirectDeadline,
  type NovaShutdownTimerLocal,
} from "@/features/nova/shutdown-timer";
import { api, isConnected } from "@/lib/api";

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

/** 検証用の倍速再生で受け付ける倍率。ブラウザが音を出せる範囲に収める。 */
const MIN_PLAYBACK_RATE = 0.25;
const MAX_PLAYBACK_RATE = 4;
const PLAYBACK_RATE_PRESETS = [1, 1.5, 2, 3] as const;

function parsePlaybackRate(text: string): number | null {
  const value = Number(text.trim());
  if (!Number.isFinite(value)) return null;
  if (value < MIN_PLAYBACK_RATE || value > MAX_PLAYBACK_RATE) return null;
  return value;
}

/** src を入れ替えると playbackRate は defaultPlaybackRate に戻るので、両方そろえる。 */
function applyPlaybackRate(media: HTMLMediaElement | null, rate: number) {
  if (!media) return;
  media.defaultPlaybackRate = rate;
  media.playbackRate = rate;
}

/** NOVAの18分タイマーを数える基準のServer時刻。Controlから届いたTIME_SYNCの推定を使う */
function timerServerNow(state: NovaEngineState): number {
  return novaServerNow(state.snapshot?.serverClock, performance.timeOrigin + performance.now(), Date.now());
}

export default function NovaOutputPage() {
  const { sessionId: selectedSessionId } = useNovaTargetSession();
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
  const peerConnectedRef = useRef(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [stopWaveDismissSignal, setStopWaveDismissSignal] = useState(0);
  const [achievementFresh, setAchievementFresh] = useState(false);
  const achievementFreshRef = useRef(false);
  const [achievementLatched, setAchievementLatched] = useState(false);
  const [achievementSessionId, setAchievementSessionId] = useState<string | null>(null);
  const achievementLatchedRef = useRef(false);
  const [achievementSanitized, setAchievementSanitized] = useState<SanitizedAchievementPresentation | null>(null);
  const achievementSanitizedRef = useRef<SanitizedAchievementPresentation | null>(null);
  const achievementSessionRef = useRef<string | null>(null);
  const confirmedAchievementSessionRef = useRef<string | null>(null);
  const invalidatedAchievementSnapshot = useRef<{ sessionId: string; connectionEpoch: string; receivedSeq: number } | null>(null);
  // 検証用の倍速再生。リロードすると 1 倍に戻る（本番で倍速のまま残さないため保存しない）。
  const [playbackRate, setPlaybackRate] = useState(1);
  const [playbackRateInput, setPlaybackRateInput] = useState("1");
  const playbackRateRef = useRef(1);

  // 18分タイマー。残り時間はServerの締切（snapshot.interferenceEndsAt）から毎フレーム出す。
  // ここで持つのは「映すか」「送信！で止めたか」だけ（features/nova/shutdown-timer.ts）。
  const [shutdownTimer, setShutdownTimer] = useState<NovaShutdownTimerState>(() =>
    toNovaShutdownTimerState(initialNovaShutdownTimer(), null, 0)
  );
  const shutdownTimerRef = useRef<NovaShutdownTimerLocal>(initialNovaShutdownTimer());
  const publishedShutdownTimerRef = useRef<NovaShutdownTimerState | null>(null);
  // 上映画面自身の Staff 接続で受け取った締切。NOVA操作画面を閉じたり、同じタブで「進行」へ
  // 移ったりしても、進行画面での延長・短縮がここへ直接届く。
  const directDeadlineRef = useRef<NovaDirectDeadline | null>(null);
  useEffect(() => {
    let disposed = false;
    const unsubscribe = api.subscribe(() => {
      // 接続先の session が決まる前は同期的に投げ、STATE_SYNC 前は reject する。
      // どちらも NOVA操作画面からの snapshot で数え続ける。
      let pending: ReturnType<typeof api.getSnapshot>;
      try {
        pending = api.getSnapshot();
      } catch {
        return;
      }
      pending.then((session) => {
        if (disposed) return;
        directDeadlineRef.current = {
          sessionId: session.global.sessionId,
          interferenceEndsAt: session.global.interferenceEndsAt,
        };
      }, () => {});
    });
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, []);
  /** タイマーが読む締切。上映画面自身の Staff 接続を先に、なければ NOVA操作画面からの snapshot */
  const timerDeadline = useCallback(
    (state: NovaEngineState) =>
      novaTimerDeadline(directDeadlineRef.current, isConnected(), selectedSessionRef.current, state.snapshot),
    []
  );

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
    /** 喋り出しを待つ間だけ映す場面。背景は赤いまま、まだ喋っていない字幕は出さない。 */
    holdSceneData?: LiveStudioSceneData;
  } | null>(null);
  // 最後に喋り終えた台詞。残り時間のお知らせ（TIME_LEFT_*）は入れない。お知らせの間も、
  // そのあとの待機中も、その前の台詞のモニター（資料の図など）を映し続けるため。
  const lastCompletedCueIdRef = useRef<NovaCueId | null>(null);
  const markCueCompleted = useCallback((cueId: NovaCueId) => {
    if (!isTimeLeftCue(cueId)) lastCompletedCueIdRef.current = cueId;
  }, []);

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

  // 再生中に倍率を変えたら、鳴っている音声・動画にもすぐ反映する
  useEffect(() => {
    playbackRateRef.current = playbackRate;
    applyPlaybackRate(liveAudioRef.current, playbackRate);
    applyPlaybackRate(videoARef.current, playbackRate);
    applyPlaybackRate(videoBRef.current, playbackRate);
  }, [playbackRate]);

  const commitPlaybackRateInput = useCallback((text: string) => {
    const parsed = parsePlaybackRate(text);
    if (parsed === null) return;
    setPlaybackRate(parsed);
  }, []);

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

  /**
   * 今の残り時間を HUD（window.liveTimerState）と画面へ出す。毎フレーム呼ぶ。
   * 表示が変わったとき（秒の切り替わり、表示・停止の切り替え）だけ React の state を更新する。
   */
  const syncShutdownTimerToWindow = useCallback(() => {
    const engine = engineStateRef.current;
    const next = toNovaShutdownTimerState(shutdownTimerRef.current, timerDeadline(engine), timerServerNow(engine));
    if (typeof window !== "undefined") {
      window.liveTimerState = next;
    }
    const prev = publishedShutdownTimerRef.current;
    if (prev && prev.formatted === next.formatted && prev.active === next.active
      && prev.running === next.running && prev.serverSynced === next.serverSynced) return;
    publishedShutdownTimerRef.current = next;
    setShutdownTimer(next);
  }, [timerDeadline]);

  const objectUrlsRef = useRef<Map<string, string>>(new Map());
  const fixtureTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const executeEffectsRef = useRef<
    (effects: NovaMediaEffect[], currentState: NovaEngineState) => void
  >(() => {});

  const broadcastState = useCallback((nextState: NovaEngineState) => {
    const summary = toPlayerRuntimeSummary(nextState);
    summary.stopWaveSync = evaluateStopWaveSync(nextState.snapshot, nextState.manifest, novaServerNow(
      nextState.snapshot?.serverClock, performance.timeOrigin + performance.now(), Date.now(),
    ));
    summary.shutdownTimer = toNovaShutdownTimerState(
      shutdownTimerRef.current, timerDeadline(nextState), timerServerNow(nextState)
    );
    summary.live3dReady = Boolean(
      usingLive3dStudioRef.current && rawScenesManifestRef.current
    );
    endpointRef.current?.send({
      type: "PLAYER_STATE",
      role: "PLAYER",
      state: summary,
    });
  }, [timerDeadline]);

  useEffect(() => {
    const current = engineStateRef.current;
    if (selectedSessionId && confirmedAchievementSessionRef.current !== selectedSessionId) {
      confirmedAchievementSessionRef.current = selectedSessionId;
      achievementLatchedRef.current = false;
      achievementSessionRef.current = null;
      achievementSanitizedRef.current = null;
      setAchievementLatched(false);
      setAchievementSessionId(null);
      setAchievementSanitized(null);
      if (!clearOtherAchievementSession(selectedSessionId).ok) {
        // The warning reflects failure to synchronize the external session record.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setStatusNote("記録を保存できません。画面を再読み込みすると表示が消える場合があります。");
      }
      const saved = loadAchievementLatch(selectedSessionId);
      if (saved) {
        achievementLatchedRef.current = true;
        achievementSessionRef.current = selectedSessionId;
        setAchievementSessionId(selectedSessionId);
        achievementSanitizedRef.current = saved.presentation;
        setAchievementLatched(true);
        setAchievementSanitized(saved.presentation);
      }
    }
    const next = applyHoldReason(
      current,
      "SESSION_SWITCH_PENDING",
      !selectedSessionId || current.run.sessionId !== selectedSessionId,
      Date.now()
    );
    engineStateRef.current = next.state;
    setEngineState(next.state);
    executeEffectsRef.current(next.effects, next.state);
    broadcastState(next.state);
  }, [selectedSessionId, engineState.run.sessionId, broadcastState]);

  // 映す・隠すだけ。残り時間の延長・短縮は Staff 操作で Server の締切を動かす（管理画面・進行画面）。
  const handleTimerControlAction = useCallback(
    (action: "SHOW" | "HIDE") => {
      const t = shutdownTimerRef.current;
      shutdownTimerRef.current = action === "SHOW"
        ? showNovaShutdownTimer(t, timerServerNow(engineStateRef.current))
        : { ...t, active: false };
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
    if (liveAudioRef.current) {
      liveAudioRef.current.onended = null;
      liveAudioRef.current.pause();
    }
    liveActivePlanRef.current = null;
  }, []);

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

          // 18分タイマー: Q01・Q02（新しい回）で初期状態へ戻し、停止波の演出以降は止めて見せる。
          // Server の締切そのものはここでは動かさない。
          if (
            eff.cueId === "Q01_INTRO" ||
            eff.cueId === "Q01_FILTER" ||
            eff.cueId === "Q01_POSITION" ||
            eff.cueId === "Q01_REPORT" ||
            eff.cueId === "Q02_ANALYSIS"
          ) {
            shutdownTimerRef.current = initialNovaShutdownTimer();
            syncShutdownTimerToWindow();
          } else if (
            eff.cueId === "Q05_EFFECT" ||
            eff.cueId === "Q05_SUCCESS" ||
            eff.cueId === "Q06_ENDING"
          ) {
            const frozen = freezeNovaShutdownTimer(
              shutdownTimerRef.current, timerDeadline(currentState), timerServerNow(currentState)
            );
            shutdownTimerRef.current = eff.cueId === "Q05_EFFECT" ? frozen : { ...frozen, active: false };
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
                eff.cueId,
                { previousCueId: lastCompletedCueIdRef.current }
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
              elapsed = Math.min(
                totalDurationSec,
                elapsed + 0.25 * playbackRateRef.current
              );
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
                markCueCompleted(eff.cueId);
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
            !hasLocalMp4 &&
            usingLive3dStudioRef.current &&
            rawScenesManifestRef.current
          ) {
            const plan = buildLiveCuePlayPlan(
              rawScenesManifestRef.current,
              eff.cueId,
              { previousCueId: lastCompletedCueIdRef.current }
            );
            if (plan) {
              const startOffset = eff.startPositionSec ?? 0;
              liveActivePlanRef.current = {
                playerEpoch: eff.playerEpoch,
                playbackId: eff.playbackId,
                cueId: eff.cueId,
                sceneData: plan.sceneData,
                audioStartSec: plan.audioStartSec,
                audioEndSec: plan.audioEndSec,
                durationSec: plan.durationSec,
                secondSegmentTriggered: false,
                secondSegment: plan.secondSegment,
                elapsedSec: startOffset,
              };

              const startPlayback = () => {
                if (liveActivePlanRef.current) liveActivePlanRef.current.holdSceneData = undefined;
                if (plan.audioUrl) {
                  if (!liveAudioRef.current) {
                    liveAudioRef.current = new Audio();
                    liveAudioRef.current.preload = "auto";
                  }
                  const audio = liveAudioRef.current;
                  // 2つ目の音声に入ったあとから再生し直すときは、2つ目の音声から流す
                  const second = plan.secondSegment;
                  if (second && startOffset >= second.switchAtSec) {
                    if (liveActivePlanRef.current) liveActivePlanRef.current.secondSegmentTriggered = true;
                    audio.src = second.audioUrl;
                    audio.currentTime = startOffset - second.switchAtSec;
                  } else {
                    audio.src = plan.audioUrl;
                    audio.currentTime = plan.audioStartSec + startOffset;
                  }
                  applyPlaybackRate(audio, playbackRateRef.current);
                  audio
                    .play()
                    .then(() => {
                      dispatchMediaEvent({
                        kind: "MEDIA_PLAYING",
                        playerEpoch: eff.playerEpoch,
                        playbackId: eff.playbackId,
                        durationSec: plan.durationSec,
                        nowMs: Date.now(),
                      });
                    })
                    .catch(() => {
                      // Even if browser autoplay blocked audio before user gesture, drive the 3D scene timeline smoothly
                      dispatchMediaEvent({
                        kind: "MEDIA_PLAYING",
                        playerEpoch: eff.playerEpoch,
                        playbackId: eff.playbackId,
                        durationSec: plan.durationSec,
                        nowMs: Date.now(),
                      });
                    });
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

              // Q03_WARNING は警告音を先に鳴らすため、喋り出しを遅らせる。待つ間は PREPARING のまま
              // 最初のフレームを映すので、背景は先に赤くなる。最初の字幕だけは喋り出すまで隠す。
              // 待つ間に止められたり別の台詞に替わったりしたら何もしない。
              const startDelayMs =
                startOffset === 0
                  ? (plan.startDelayMs ?? 0) / playbackRateRef.current
                  : 0;
              if (startDelayMs > 0) {
                liveActivePlanRef.current.holdSceneData = {
                  ...plan.sceneData,
                  chunks: plan.sceneData.chunks.map((chunk, i) =>
                    i === 0 ? { ...chunk, caption: "" } : chunk
                  ),
                };
                const playbackId = eff.playbackId;
                setTimeout(() => {
                  if (liveActivePlanRef.current?.playbackId !== playbackId) return;
                  startPlayback();
                }, startDelayMs);
              } else {
                startPlayback();
              }
              continue;
            }
          }

          // 3. Real local MP4 playback on standby <video> element
          const objUrl = objectUrlsRef.current.get(eff.filename);
          if (!objUrl && isTimeLeftCue(eff.cueId)) {
            // 残り時間のお知らせには MP4 が無い。3D を使っていないときは喋らずに済ませ、進行を止めない
            dispatchMediaEvent({
              kind: "MEDIA_PLAYING",
              playerEpoch: eff.playerEpoch,
              playbackId: eff.playbackId,
              durationSec: 0,
              nowMs: Date.now(),
            });
            dispatchMediaEvent({
              kind: "MEDIA_ENDED",
              playerEpoch: eff.playerEpoch,
              playbackId: eff.playbackId,
              nowMs: Date.now(),
            });
            continue;
          }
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
          applyPlaybackRate(targetVideo, playbackRateRef.current);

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
            markCueCompleted(eff.cueId);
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
          if (liveAudioRef.current && !liveAudioRef.current.paused) {
            liveAudioRef.current.pause();
          }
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
          if (
            liveActivePlanRef.current &&
            liveAudioRef.current &&
            liveAudioRef.current.src
          ) {
            liveAudioRef.current.play().catch(() => {});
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
          applyPlaybackRate(targetVideo, playbackRateRef.current);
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
      markCueCompleted,
      stopLiveAudio,
      syncShutdownTimerToWindow,
      timerDeadline,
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
            countdownSyncEnabled: false,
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
    let lastProgressDispatch = 0;

    const animate = (now: number) => {
      if (cancelled) return;
      rafId = requestAnimationFrame(animate);

      const dt = Math.min(0.1, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      const animT = now / 1000;

      if (window.vrmReady && !vrmLoaded) {
        setVrmLoaded(true);
      }

      // 1. 18分タイマー。Serverの締切とServer時刻から残りを出す（自前では数えない）
      syncShutdownTimerToWindow();
      const tState = shutdownTimerRef.current;

      // 残り秒数が変わったらエンジンへ渡す。残り10・5・3・1分のお知らせはここから始まる
      const remainingForTimeLeft = novaRemainingSecForTimeLeft(
        tState, timerDeadline(engineStateRef.current), timerServerNow(engineStateRef.current)
      );
      if (remainingForTimeLeft !== engineStateRef.current.shutdownRemainingSec) {
        const res = applyShutdownRemaining(engineStateRef.current, remainingForTimeLeft, Date.now());
        engineStateRef.current = res.state;
        setEngineState(res.state);
        executeEffectsRef.current(res.effects, res.state);
        broadcastState(res.state);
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
        if (audio && activePlan.sceneData.audio && !audio.paused) {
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
            activePlan.elapsedSec + dt * playbackRateRef.current
          );
        }

        // Check if Q01_FILTER needs to switch from 2a audio to 2b audio
        if (
          activePlan.secondSegment &&
          !activePlan.secondSegmentTriggered &&
          activePlan.elapsedSec >= activePlan.secondSegment.switchAtSec - 0.05
        ) {
          activePlan.secondSegmentTriggered = true;
          if (audio) {
            audio.src = activePlan.secondSegment.audioUrl;
            audio.currentTime = 0;
            applyPlaybackRate(audio, playbackRateRef.current);
            audio.play().catch(() => {});
          }
        }

        // Auto-start 18:00 countdown timer when Q03_WARNING reaches "保護機構が作動しました。18分後..."
        if (
          activePlan.cueId === "Q03_WARNING" &&
          !tState.autoTriggeredInQ03
        ) {
          const timerStart =
            activePlan.sceneData.chunks.find(
              (c) => c.monitor_stage === "PRISM_SHUTDOWN_TIMER_18M"
            )?.start ?? 24.0;
          if (activePlan.elapsedSec >= timerStart) {
            // 映すだけ。残り時間は Server の締切なので、警告の開始から少し減った値で出る
            shutdownTimerRef.current = {
              ...showNovaShutdownTimer(tState, timerServerNow(liveEngine)),
              autoTriggeredInQ03: true,
            };
            syncShutdownTimerToWindow();
          }
        }

        // Auto-stop 18:00 countdown timer when the countdown reaches TRANSMIT_FIRE ("送信！")
        if (
          (activePlan.cueId === "Q05_SEND_GUIDE" || activePlan.cueId === "Q05_COUNTDOWN") &&
          !tState.autoStoppedInQ05
        ) {
          const fireStart =
            activePlan.sceneData.chunks.find((c) => c.monitor_stage === "TRANSMIT_FIRE")?.start ??
            Number.POSITIVE_INFINITY;
          if (activePlan.elapsedSec >= fireStart) {
            shutdownTimerRef.current = {
              ...freezeNovaShutdownTimer(tState, timerDeadline(liveEngine), timerServerNow(liveEngine)),
              autoStoppedInQ05: true,
            };
            syncShutdownTimerToWindow();
          }
        }

        // Auto-latch achievement display when real 3D Q06_ENDING reaches 16.684 sec
        if (
          !achievementLatchedRef.current &&
          selectedSessionRef.current &&
          liveEngine.run.sessionId === selectedSessionRef.current &&
          liveEngine.activeCueId === activePlan.cueId &&
          liveEngine.activePlaybackId === activePlan.playbackId &&
          liveEngine.playerEpoch === activePlan.playerEpoch &&
          checkShouldLatchAchievement({
            cueId: activePlan.cueId,
            playbackTimeSec: activePlan.elapsedSec,
            isLive3d: true,
          })
        ) {
          achievementLatchedRef.current = true;
          achievementSessionRef.current = selectedSessionRef.current;
          setAchievementSessionId(selectedSessionRef.current);
          setAchievementLatched(true);
          const usable = achievementFreshRef.current && peerConnectedRef.current &&
            !liveEngine.autoHoldReasons.some(reason => ["DISCONNECTED", "SYNC_TIMEOUT", "AUTH_EXPIRED", "CONTROLLER_MISSING", "SESSION_SWITCH_PENDING"].includes(reason));
          const res = resolveNovaTeamAchievements({
            snapshot: usable ? liveEngine.snapshot : null,
            sessionId: selectedSessionRef.current,
          });
          const sanitized = sanitizeAchievementResolution(res);
          achievementSanitizedRef.current = sanitized;
          setAchievementSanitized(sanitized);
          if (!saveAchievementLatch(selectedSessionRef.current, sanitized).ok) {
            setStatusNote("記録を保存できません。画面を再読み込みすると表示が消える場合があります。");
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
          markCueCompleted(activePlan.cueId);
          stopLiveAudio();
          dispatchMediaEvent({
            kind: "MEDIA_ENDED",
            playerEpoch: finishedEpoch,
            playbackId: finishedPbId,
            nowMs: Date.now(),
          });
        }
      }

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
    };
  }, [
    broadcastState,
    dispatchMediaEvent,
    markCueCompleted,
    stopLiveAudio,
    syncShutdownTimerToWindow,
    timerDeadline,
    vrmLoaded,
  ]);

  const dispatchLocalIntent = useCallback(
    (intent: NovaIntentPayload) => {
      if (intent.kind !== "STOP_TO_IDLE" && intent.kind !== "EMERGENCY_ESC"
        && (!selectedSessionRef.current || engineStateRef.current.run.sessionId !== selectedSessionRef.current)) {
        setStatusNote("Staff Webの対象セッションとNOVA Runが一致するまで緊急操作できません。");
        return;
      }
      if (intent.kind === "TIMER_CONTROL") {
        handleTimerControlAction(intent.action);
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
      if (res.result.accepted && (intent.kind === "STOP_TO_IDLE" || intent.kind === "EMERGENCY_ESC"))
        setStopWaveDismissSignal(value => value + 1);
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
        countdownSyncEnabled: false,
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
          peerConnectedRef.current = connected;
          setPeerConnected(connected);
          if (!connected) {
            invalidatedAchievementSnapshot.current = engineStateRef.current.snapshot;
            achievementFreshRef.current = false;
            setAchievementFresh(false);
            const next = updateHoldReason(
              engineStateRef.current,
              "CONTROLLER_MISSING",
              true,
              Date.now()
            );
            engineStateRef.current = next;
            setEngineState(next);
          } else {
            const next = applyHoldReason(
              engineStateRef.current,
              "CONTROLLER_MISSING",
              false,
              Date.now()
            );
            engineStateRef.current = next.state;
            setEngineState(next.state);
            executeEffectsRef.current(next.effects, next.state);
            broadcastState(next.state);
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
              nowMs: Date.now(),
            });
            const invalidated = invalidatedAchievementSnapshot.current;
            const newlyReceived = isFreshAchievementSnapshot(invalidated, msg.snapshot);
            if (!snapRes.sessionMismatchDetected && newlyReceived) {
              achievementFreshRef.current = true;
              setAchievementFresh(true);
              invalidatedAchievementSnapshot.current = null;
              if (achievementLatchedRef.current && achievementSessionRef.current === selectedSessionRef.current &&
                peerConnectedRef.current && !snapRes.state.autoHoldReasons.some(reason =>
                  ["DISCONNECTED", "SYNC_TIMEOUT", "AUTH_EXPIRED", "CONTROLLER_MISSING", "SESSION_SWITCH_PENDING"].includes(reason))) {
                const res = resolveNovaTeamAchievements({
                  snapshot: msg.snapshot,
                  sessionId: selectedSessionRef.current,
                });
                const sanitized = sanitizeAchievementResolution(res);
                const retainPrevious = sanitized.status === "UNAVAILABLE" && achievementSanitizedRef.current &&
                  achievementSanitizedRef.current.status !== "UNAVAILABLE";
                if (!retainPrevious && JSON.stringify(sanitized) !== JSON.stringify(achievementSanitizedRef.current)) {
                  achievementSanitizedRef.current = sanitized;
                  setAchievementSanitized(sanitized);
                  if (!saveAchievementLatch(selectedSessionRef.current, sanitized).ok) {
                    setStatusNote("記録を保存できません。画面を再読み込みすると表示が消える場合があります。");
                  }
                }
              }
            }
            engineStateRef.current = snapRes.state;
            setEngineState(snapRes.state);
            executeEffectsRef.current(snapRes.effects, snapRes.state);
            broadcastState(snapRes.state);
            return;
          }

          if (msg.type === "SERVER_HOLD_UPDATE") {
            if (msg.active && ["DISCONNECTED", "SYNC_TIMEOUT", "AUTH_EXPIRED", "CONTROLLER_MISSING", "SESSION_SWITCH_PENDING"].includes(msg.reason)) {
              invalidatedAchievementSnapshot.current = current.snapshot;
              achievementFreshRef.current = false;
              setAchievementFresh(false);
            }
            const held = applyHoldReason(
              current,
              msg.reason,
              msg.reason === "SESSION_SWITCH_PENDING"
                ? msg.active || !selectedSessionRef.current || current.run.sessionId !== selectedSessionRef.current
                : msg.active,
              Date.now()
            );
            engineStateRef.current = held.state;
            setEngineState(held.state);
            executeEffectsRef.current(held.effects, held.state);
            broadcastState(held.state);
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
              handleTimerControlAction(msg.envelope.intent.action);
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
            if (cmdRes.result.accepted && (msg.envelope.intent.kind === "STOP_TO_IDLE" || msg.envelope.intent.kind === "EMERGENCY_ESC"))
              setStopWaveDismissSignal(value => value + 1);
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
      countdownSyncEnabled: false,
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
          className="pointer-events-none absolute top-4 left-1/2 z-30 -translate-x-1/2 text-center"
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

      {/* 検証用の倍速再生中は、等倍に戻し忘れないよう画面上に出しておく */}
      {playbackRate !== 1 && (
        <div
          className="pointer-events-none absolute bottom-4 right-4 z-30 rounded border border-fuchsia-400/60 bg-fuchsia-950/80 px-3 py-1 font-mono text-xs text-fuchsia-200"
          data-testid="output-playback-rate-badge"
        >
          [検証用 倍速再生 ×{playbackRate}]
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

      {/* The shared landscape film sits above both VRM and local MP4, below staff controls. */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 z-20"
        style={{ width: 1920, height: 1080, transform: `translate(-50%, -50%) scale(${stageScale})` }}>
        <NovaAchievementResultsProjection
          snapshot={selectedSessionId === achievementSessionId && achievementFresh && peerConnected && !engineState.autoHoldReasons.some((reason) =>
            ["DISCONNECTED", "SYNC_TIMEOUT", "AUTH_EXPIRED", "CONTROLLER_MISSING", "SESSION_SWITCH_PENDING"].includes(reason)
          ) ? engineState.snapshot : null}
          sessionId={achievementSessionId && engineState.run.sessionId === achievementSessionId &&
            (!selectedSessionId || selectedSessionId === achievementSessionId) ? achievementSessionId : null}

          latched={
            achievementLatched &&
            engineState.run.sessionId === achievementSessionId &&
            (!selectedSessionId || selectedSessionId === achievementSessionId)
          }
          isStale={
            !selectedSessionId || !achievementFresh ||
            !peerConnected ||
            engineState.autoHoldReasons.some((reason) =>
              [
                "DISCONNECTED",
                "SYNC_TIMEOUT",
                "AUTH_EXPIRED",
                "CONTROLLER_MISSING",
                "SESSION_SWITCH_PENDING",
              ].includes(reason)
            )
          }
          cachedPresentation={achievementSanitized}
        />
        <NovaStopWaveProjection key={selectedSessionId ?? "none"} snapshot={engineState.snapshot}
          sessionId={
            engineState.run.sessionId === selectedSessionId ? selectedSessionId : null
          }

          dismissSignal={stopWaveDismissSignal} />
      </div>

      {/* Discrete staff controls stay accessible during the film. */}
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

            {/* 3.5 検証用の倍速再生 */}
            <div className="rounded-lg border border-fuchsia-500/40 bg-fuchsia-950/20 p-4">
              <div className="font-semibold text-fuchsia-300">
                検証用 倍速再生
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Novaの台詞・字幕・動画をまとめて倍速で再生します（{MIN_PLAYBACK_RATE}〜{MAX_PLAYBACK_RATE}倍）。再生中に変えてもすぐ反映されます。18分遮断タイマーは実時間のまま進みます。リロードすると1倍に戻ります。
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-xs">
                  倍率
                  <input
                    type="number"
                    inputMode="decimal"
                    min={MIN_PLAYBACK_RATE}
                    max={MAX_PLAYBACK_RATE}
                    step={0.05}
                    value={playbackRateInput}
                    onChange={(e) => {
                      setPlaybackRateInput(e.target.value);
                      commitPlaybackRateInput(e.target.value);
                    }}
                    onBlur={() => setPlaybackRateInput(String(playbackRate))}
                    data-testid="output-playback-rate-input"
                    className="w-20 rounded border border-slate-600 bg-slate-800 px-2 py-1 font-mono text-xs text-white"
                  />
                  倍
                </label>
                {PLAYBACK_RATE_PRESETS.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => {
                      setPlaybackRate(rate);
                      setPlaybackRateInput(String(rate));
                    }}
                    className={`rounded border px-2.5 py-1 font-mono text-xs ${
                      playbackRate === rate
                        ? "border-fuchsia-400 bg-fuchsia-600 text-white"
                        : "border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700"
                    }`}
                  >
                    ×{rate}
                  </button>
                ))}
                <span className="font-mono text-xs text-slate-300">
                  現在: ×{playbackRate}
                </span>
              </div>
              {parsePlaybackRate(playbackRateInput) === null && (
                <p className="mt-2 text-xs text-amber-300">
                  {MIN_PLAYBACK_RATE}〜{MAX_PLAYBACK_RATE} の数値を入力してください（現在の倍率 ×{playbackRate} のまま）。
                </p>
              )}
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
                  action: shutdownTimer.active ? "HIDE" : "SHOW",
                })
              }
              className="rounded border border-rose-500/60 bg-rose-950/70 px-2.5 py-1 text-rose-200"
            >
              18分タイマー{shutdownTimer.active ? "を隠す" : "を表示"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
