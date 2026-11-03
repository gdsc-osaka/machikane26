import { DEFAULT_NOVA_MANIFEST, findCueManifestItem } from "./cue-manifest.ts";
import { isTimeLeftCue, type NovaCueId, type NovaIdleId, type NovaTimeLeftCueId } from "./model.ts";

export type LiveStudioChunk = {
  index: number;
  caption: string;
  start: number;
  raw_start?: number;
  speech_end: number;
  end: number;
  emotion: string;
  gesture: string;
  look: string;
  monitor_stage: string;
  comm_sub?: string;
  envelope: number[];
};

export type LiveStudioSceneData = {
  id: string;
  phase: string;
  title: string;
  comm_status?: string;
  cue?: string;
  audio: string | null;
  duration: number;
  events: Array<{ type: string; start: number; end: number }>;
  chunks: LiveStudioChunk[];
};

/**
 * 未知信号を受けた Q03_WARNING は、音響PCの警告音を先に鳴らしてから Nova に喋らせる。
 *
 * 警告音は Server が決めた effectAt（未知信号の発火から 0.5 秒後。game-server の
 * SYNCED_EFFECT_START_DELAY_MS）に始まり、最初の2回が大きく、そのあと小さくなって続く
 * （apps/hardware/Machikane26Sound の Program.cs）。Nova は phase=INTERFERENCE を受けた
 * 時点で自動再生されるので、そのままだと警告音より先に喋り出す。大きい2回が鳴り終わる頃に
 * 喋り出すよう、会場の実機で聞いて調整する。
 *
 * 警告音と警告灯を「……新しい信号を検出しました。」の手前に置くため、この台詞は Q02 の音声に
 * 入っているが Q03_WARNING の頭で喋らせる（Q02_ANALYSIS はその手前で止める）。
 */
export const Q03_WARNING_START_DELAY_MS = 3_000;

export type LiveCuePlayPlan = {
  sceneData: LiveStudioSceneData;
  audioUrl: string | null;
  audioStartSec: number;
  audioEndSec: number;
  durationSec: number;
  /**
   * 頭から再生するとき、Nova が喋り出すまで待つ時間（ミリ秒）。待つ間は最初のフレームのまま止めておく。
   * 途中から再生し直すときは待たない。
   */
  startDelayMs?: number;
  /**
   * Optional second audio segment, played from 0 at switchAtSec: Q01_FILTER (Q01_2a + Q01_2b) and
   * Q03_WARNING (the end of Q02_analysis + Q03_alert).
   */
  secondSegment?: {
    audioUrl: string;
    switchAtSec: number;
  };
};

function findManifestScene(
  manifest: LiveStudioSceneData[],
  id: string
): LiveStudioSceneData | null {
  return manifest.find((s) => s.id === id) ?? null;
}

/**
 * 1つの音声を2つの台詞に分けるときの切れ目。前の台詞の声が終わった直後の無音で切る。
 *
 * 次の台詞の start で切ると、次の声の頭がすぐ後ろ（またはすでに手前）にある。再生は描画ループが
 * 終わりに気づいてから止めるので、その遅れの分だけ次の声の頭が鳴ってしまう。
 */
function silenceSplitSec(source: LiveStudioSceneData, nextChunkIndex: number, fallbackSec: number): number {
  const prev = source.chunks[nextChunkIndex - 1];
  return prev ? prev.speech_end + 0.1 : fallbackSec;
}

/**
 * Shift chunk timestamps when slicing a sub-range [sliceStart, sliceEnd] out of a combined scene (e.g. Q03_alert or Q05_2_transmit).
 */
function sliceSceneData(
  source: LiveStudioSceneData,
  newId: string,
  newTitle: string,
  sliceStartSec: number,
  sliceEndSec: number,
  chunkIndices: number[]
): LiveStudioSceneData {
  const duration = Math.max(0.5, sliceEndSec - sliceStartSec);
  const selectedChunks = source.chunks
    .filter((_, idx) => chunkIndices.includes(idx))
    .map((ch, idx) => ({
      ...ch,
      index: idx,
      start: Math.max(0, ch.start - sliceStartSec),
      raw_start: Math.max(0, (ch.raw_start ?? ch.start) - sliceStartSec),
      speech_end: Math.max(0, ch.speech_end - sliceStartSec),
      end: Math.min(duration, Math.max(0.1, ch.end - sliceStartSec)),
    }));

  const selectedEvents = (source.events ?? [])
    .filter((ev) => ev.end > sliceStartSec && ev.start < sliceEndSec)
    .map((ev) => ({
      ...ev,
      start: Math.max(0, ev.start - sliceStartSec),
      end: Math.min(duration, ev.end - sliceStartSec),
    }));

  return {
    id: newId,
    phase: source.phase,
    title: newTitle,
    comm_status: source.comm_status,
    cue: source.cue,
    audio: source.audio ? `/nova/${source.audio}` : null,
    duration,
    events: selectedEvents,
    chunks: selectedChunks,
  };
}

/** 残り時間のお知らせの表情・身ぶり。残りが少ないほど強くする */
export const TIME_LEFT_LOOK: Record<NovaTimeLeftCueId, { emotion: string; gesture: string }> = {
  TIME_LEFT_10: { emotion: "serious_calm", gesture: "calm_hands" },
  TIME_LEFT_05: { emotion: "serious_calm", gesture: "urgent_address" },
  TIME_LEFT_03: { emotion: "determined", gesture: "urgent_address" },
  TIME_LEFT_01: { emotion: "determined", gesture: "urgent_address" },
};

/** お知らせの音声（scenes_manifest.json の同名の場面）がまだ無いとき、字幕だけ出す長さ */
export const TIME_LEFT_CAPTION_ONLY_SEC = 4.5;

/**
 * 残り時間のお知らせ。モニターは直前の台詞の最後（資料の図や手がかり）を映したままにする。
 * 参加者が見ている手がかりを、お知らせの間だけ消さないため。
 * 音声がまだ無いときは、字幕だけ出して口は動かさない。
 */
function buildTimeLeftPlan(
  rawManifest: LiveStudioSceneData[],
  cueId: NovaTimeLeftCueId,
  previousCueId: NovaCueId | null
): LiveCuePlayPlan {
  const prevChunk =
    previousCueId && !isTimeLeftCue(previousCueId)
      ? buildLiveCuePlayPlan(rawManifest, previousCueId)?.sceneData.chunks.at(-1) ?? null
      : null;
  const monitor = prevChunk
    ? { monitor_stage: prevChunk.monitor_stage, comm_sub: prevChunk.comm_sub }
    : { monitor_stage: "PRISM_SHUTDOWN_TIMER_18M", comm_sub: "PROTECTION ACTIVE // AUTO-SHUTDOWN: 18:00" };

  const s = findManifestScene(rawManifest, cueId);
  if (s) {
    return {
      sceneData: { ...s, chunks: s.chunks.map((c) => ({ ...c, ...monitor })) },
      audioUrl: s.audio ? `/nova/${s.audio}` : null,
      audioStartSec: 0,
      audioEndSec: s.duration,
      durationSec: s.duration,
    };
  }

  const item = findCueManifestItem(DEFAULT_NOVA_MANIFEST, cueId);
  const duration = TIME_LEFT_CAPTION_ONLY_SEC;
  return {
    sceneData: {
      id: cueId,
      phase: "TIME_LEFT",
      title: item?.title ?? cueId,
      audio: null,
      duration,
      events: [],
      chunks: [
        {
          index: 0,
          caption: `「${item?.scriptExcerpt ?? ""}」`,
          start: 0,
          raw_start: 0,
          speech_end: 0,
          end: duration,
          ...TIME_LEFT_LOOK[cueId],
          look: "camera",
          ...monitor,
          envelope: [0],
        },
      ],
    },
    audioUrl: null,
    audioStartSec: 0,
    audioEndSec: duration,
    durationSec: duration,
  };
}

/**
 * Build the 3D Live Studio playback plan for each canonical `NovaCueId`.
 * `previousCueId` is the last completed cue; the time-left announcements keep its monitor on screen.
 */
export function buildLiveCuePlayPlan(
  rawManifest: LiveStudioSceneData[],
  cueId: NovaCueId,
  options?: { previousCueId?: NovaCueId | null }
): LiveCuePlayPlan | null {
  switch (cueId) {
    case "Q01_INTRO": {
      const s = findManifestScene(rawManifest, "Q01_1_intro");
      if (!s) return null;
      return {
        sceneData: s,
        audioUrl: `/nova/${s.audio}`,
        audioStartSec: 0,
        audioEndSec: s.duration,
        durationSec: s.duration,
      };
    }

    case "Q01_FILTER": {
      const sA = findManifestScene(rawManifest, "Q01_2a_filter_select");
      const sB = findManifestScene(rawManifest, "Q01_2b_filter_confirm");
      if (!sA || !sB) return null;
      const offsetB = sA.duration;
      const combinedDuration = sA.duration + sB.duration;
      const chunksB: LiveStudioChunk[] = sB.chunks.map((c, i) => ({
        ...c,
        index: sA.chunks.length + i,
        start: c.start + offsetB,
        raw_start: (c.raw_start ?? c.start) + offsetB,
        speech_end: c.speech_end + offsetB,
        end: c.end + offsetB,
      }));
      return {
        sceneData: {
          id: "Q01_FILTER",
          phase: "Q01",
          title: "初回観測① 赤いフィルターの選択案内",
          audio: `/nova/${sA.audio}`,
          duration: combinedDuration,
          events: [...(sA.events ?? []), ...(sB.events ?? [])],
          chunks: [...sA.chunks, ...chunksB],
        },
        audioUrl: `/nova/${sA.audio}`,
        audioStartSec: 0,
        audioEndSec: sA.duration,
        durationSec: combinedDuration,
        secondSegment: {
          audioUrl: `/nova/${sB.audio}`,
          switchAtSec: sA.duration,
        },
      };
    }

    case "Q01_POSITION": {
      const s = findManifestScene(rawManifest, "Q01_3_position");
      if (!s) return null;
      return {
        sceneData: s,
        audioUrl: `/nova/${s.audio}`,
        audioStartSec: 0,
        audioEndSec: s.duration,
        durationSec: s.duration,
      };
    }

    case "Q01_REPORT": {
      const s = findManifestScene(rawManifest, "Q01_4_register");
      if (!s) return null;
      return {
        sceneData: s,
        audioUrl: `/nova/${s.audio}`,
        audioStartSec: 0,
        audioEndSec: s.duration,
        durationSec: s.duration,
      };
    }

    case "Q02_ANALYSIS": {
      const s = findManifestScene(rawManifest, "Q02_analysis");
      if (!s) return null;
      // 「……新しい信号を検出しました。」は Q03_WARNING で喋るので、その手前で止める
      const signalSec = silenceSplitSec(s, 2, 17.011);
      const sliced = sliceSceneData(
        s,
        "Q02_ANALYSIS",
        s.title,
        0,
        signalSec,
        [0, 1]
      );
      return {
        sceneData: sliced,
        audioUrl: `/nova/${s.audio}`,
        audioStartSec: 0,
        audioEndSec: signalSec,
        durationSec: sliced.duration,
      };
    }

    case "Q03_WARNING": {
      const sQ02 = findManifestScene(rawManifest, "Q02_analysis");
      const s = findManifestScene(rawManifest, "Q03_alert");
      if (!sQ02 || !s) return null;
      // Q02 の音声の「……新しい信号を検出しました。」を喋ってから、Q03 の音声へ切り替える
      const signalSec = silenceSplitSec(sQ02, 2, 17.011);
      const lead = sliceSceneData(
        sQ02,
        "Q03_WARNING",
        "未知信号の受信・18分自動遮断の警告",
        signalSec,
        sQ02.duration,
        [2]
      );
      const splitSec = silenceSplitSec(s, 7, 40.579);
      const warning = sliceSceneData(
        s,
        "Q03_WARNING",
        "未知信号の受信・18分自動遮断の警告",
        0,
        splitSec,
        [0, 1, 2, 3, 4, 5, 6]
      );
      const offset = lead.duration;
      const warningChunks: LiveStudioChunk[] = warning.chunks.map((c, i) => ({
        ...c,
        index: lead.chunks.length + i,
        start: c.start + offset,
        raw_start: (c.raw_start ?? c.start) + offset,
        speech_end: c.speech_end + offset,
        end: c.end + offset,
      }));
      const warningEvents = warning.events.map((ev) => ({
        ...ev,
        start: ev.start + offset,
        end: ev.end + offset,
      }));
      const duration = offset + warning.duration;
      return {
        sceneData: {
          ...warning,
          audio: lead.audio,
          duration,
          events: [...lead.events, ...warningEvents],
          chunks: [...lead.chunks, ...warningChunks],
        },
        audioUrl: `/nova/${sQ02.audio}`,
        audioStartSec: signalSec,
        audioEndSec: sQ02.duration,
        durationSec: duration,
        startDelayMs: Q03_WARNING_START_DELAY_MS,
        secondSegment: {
          audioUrl: `/nova/${s.audio}`,
          switchAtSec: offset,
        },
      };
    }

    case "Q03_REPAIR": {
      const s = findManifestScene(rawManifest, "Q03_alert");
      if (!s) return null;
      const splitSec = silenceSplitSec(s, 7, 40.579);
      const sliced = sliceSceneData(
        s,
        "Q03_REPAIR",
        "マル秘資料・波長と感度の設定復旧案内",
        splitSec,
        s.duration,
        [7, 8, 9, 10, 11, 12, 13]
      );
      return {
        sceneData: sliced,
        audioUrl: `/nova/${s.audio}`,
        audioStartSec: splitSec,
        audioEndSec: s.duration,
        durationSec: sliced.duration,
      };
    }

    case "Q04_TRACE": {
      const s = findManifestScene(rawManifest, "Q04_trace");
      if (!s) return null;
      return {
        sceneData: s,
        audioUrl: `/nova/${s.audio}`,
        audioStartSec: 0,
        audioEndSec: s.duration,
        durationSec: s.duration,
      };
    }

    case "TIME_LEFT_10":
    case "TIME_LEFT_05":
    case "TIME_LEFT_03":
    case "TIME_LEFT_01":
      return buildTimeLeftPlan(rawManifest, cueId, options?.previousCueId ?? null);

    case "Q05_SOURCE": {
      const s = findManifestScene(rawManifest, "Q05_1_discovery");
      if (!s) return null;
      return {
        sceneData: s,
        audioUrl: `/nova/${s.audio}`,
        audioStartSec: 0,
        audioEndSec: s.duration,
        durationSec: s.duration,
      };
    }

    case "Q05_SEND_GUIDE": {
      const s = findManifestScene(rawManifest, "Q05_2_transmit");
      if (!s) return null;
      // 停止波の開始時刻とは同期させず、送信案内の続きで「3、2、1……送信！」まで喋る。
      // スタッフは「送信！」を聞いてから停止波を送信する。
      return {
        sceneData: { ...s, id: "Q05_SEND_GUIDE", title: "停止波送信の案内・カウントダウン" },
        audioUrl: `/nova/${s.audio}`,
        audioStartSec: 0,
        audioEndSec: s.duration,
        durationSec: s.duration,
      };
    }

    case "Q05_COUNTDOWN": {
      const s = findManifestScene(rawManifest, "Q05_2_transmit");
      if (!s) return null;
      const splitSec = s.chunks[2]?.start ?? 10.286;
      const sliced = sliceSceneData(
        s,
        "Q05_COUNTDOWN",
        "停止波同時送信カウントダウン",
        splitSec,
        s.duration,
        [2, 3, 4, 5]
      );
      return {
        sceneData: sliced,
        audioUrl: `/nova/${s.audio}`,
        audioStartSec: splitSec,
        audioEndSec: s.duration,
        durationSec: sliced.duration,
      };
    }

    case "Q05_EFFECT": {
      const duration = 15.0;
      return {
        sceneData: {
          id: "Q05_EFFECT",
          phase: "Q05",
          title: "停止波送信中演出",
          audio: null,
          duration,
          events: [],
          chunks: [
            {
              index: 0,
              caption:
                "（ 停止波 送信中 // プロキシマ・ケンタウリb方向へ出力しています ）",
              start: 0,
              raw_start: 0,
              speech_end: 0,
              end: duration,
              emotion: "determined",
              gesture: "transmit_cue",
              look: "camera",
              monitor_stage: "TRANSMIT_FIRE",
              comm_sub: "STOP WAVE // TRANSMITTING TO PROXIMA CENTAURI b",
              envelope: [0],
            },
          ],
        },
        audioUrl: null,
        audioStartSec: 0,
        audioEndSec: duration,
        durationSec: duration,
      };
    }

    case "Q05_SUCCESS": {
      const s = findManifestScene(rawManifest, "Q05_3_complete");
      if (!s) return null;
      return {
        sceneData: s,
        audioUrl: `/nova/${s.audio}`,
        audioStartSec: 0,
        audioEndSec: s.duration,
        durationSec: s.duration,
      };
    }

    case "Q06_ENDING": {
      const s = findManifestScene(rawManifest, "Q06_ending");
      if (!s) return null;
      return {
        sceneData: s,
        audioUrl: `/nova/${s.audio}`,
        audioStartSec: 0,
        audioEndSec: s.duration,
        durationSec: s.duration,
      };
    }
  }
}

/**
 * Build the continuous 3D Live Studio scene when NOVA is in IDLE / SETUP waiting state between cues.
 * Preserves the last completed cue's final monitor diagram (e.g., red filter, recovery params, non-spoiler lattice, or Centaurus)
 * so the players can keep looking at the reference diagram on the projector while NOVA breathes and blinks!
 */
export function buildLiveIdleSceneData(params: {
  rawManifest: LiveStudioSceneData[];
  idleId: NovaIdleId;
  lastCompletedCueId: NovaCueId | null;
}): LiveStudioSceneData {
  const { rawManifest, idleId, lastCompletedCueId } = params;

  if (lastCompletedCueId) {
    const prevPlan = buildLiveCuePlayPlan(rawManifest, lastCompletedCueId);
    const lastChunk =
      prevPlan?.sceneData.chunks[prevPlan.sceneData.chunks.length - 1];
    if (lastChunk) {
      return {
        id: `IDLE_AFTER_${lastCompletedCueId}`,
        phase: prevPlan.sceneData.phase,
        title: `待機中 (${lastCompletedCueId} 完了後)`,
        audio: null,
        duration: 8.0,
        events: [],
        chunks: [
          {
            ...lastChunk,
            index: 0,
            start: 0,
            raw_start: 0,
            speech_end: 0,
            end: 8.0,
            gesture: "calm_hands",
            look: "camera",
            envelope: [0],
          },
        ],
      };
    }
  }

  const monitorStage =
    idleId === "IDLE_WAVE_END"
      ? "COMPLETE_CONSTELLATION"
      : idleId === "IDLE_POST_EFFECT"
        ? "TRANSMIT_FIRE"
        : idleId === "IDLE_ALERT"
          ? "PRISM_RECOVERY_PARAMS_HINT"
          : "WAITING_STANDBY";

  const caption =
    idleId === "IDLE_WAVE_END"
      ? "「本日はアステリア・ラボの調査にご参加いただき、ありがとうございました。\n足元に気をつけてご退出ください。」"
      : idleId === "IDLE_ALERT"
        ? "（ 緊急保護タイマー作動中 — 資料と操作画面を確認して復旧を進めてください ）"
        : "「アステリア・ラボ 通信システム接続完了。\n研究員の皆さんの入場・観測スコープの準備を待っています。」";

  return {
    id: idleId,
    phase: "WAIT",
    title: "待機中（リアルタイム3Dモーション継続中）",
    audio: null,
    duration: 8.0,
    events: [],
    chunks: [
      {
        index: 0,
        caption,
        start: 0,
        raw_start: 0,
        speech_end: 0,
        end: 8.0,
        emotion: idleId === "IDLE_ALERT" ? "serious_calm" : "welcome",
        gesture: "calm_hands",
        look: "camera",
        monitor_stage: monitorStage,
        comm_sub:
          idleId === "IDLE_ALERT"
            ? "EMERGENCY // AUTO-SHUTDOWN TIMER ACTIVE"
            : "STANDBY // WAITING FOR RESEARCH TEAMS",
        envelope: [0],
      },
    ],
  };
}
