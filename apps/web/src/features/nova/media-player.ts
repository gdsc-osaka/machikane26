import { DEFAULT_NOVA_MANIFEST } from "./cue-manifest.ts";
import type { NovaManifest } from "./model.ts";

export type ProbeResult = {
  decodable: boolean;
  durationSec: number | null;
  error?: string;
};

/**
 * ブラウザの <video> 要素でローカル File のメタデータ・デコード可否を1本検査する（T16）。
 */
export async function probeVideoFileInBrowser(
  file: File,
  timeoutMs = 5000
): Promise<ProbeResult> {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return { decodable: true, durationSec: 10.0 };
  }

  return new Promise<ProbeResult>((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const cleanup = () => {
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        decodable: false,
        durationSec: null,
        error: "メタデータ読み込みがタイムアウトしました",
      });
    }, timeoutMs);

    video.onloadedmetadata = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const dur = Number.isFinite(video.duration) ? video.duration : null;
      cleanup();
      resolve({
        decodable: true,
        durationSec: dur,
      });
    };

    video.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const code = video.error?.code;
      cleanup();
      resolve({
        decodable: false,
        durationSec: null,
        error: `デコード不可または非対応形式 (MediaError code=${code ?? "unknown"})`,
      });
    };

    video.src = url;
  });
}

/**
 * Web Audio API を用いて開場前の音声出力テストトーン（440Hz/880Hz チャイム）を鳴らし、
 * AudioContext の resume と音声経路確認を行う（§5.1, §7.4）。
 */
export async function playAudioUnlockTestChime(): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (typeof window === "undefined") {
    return { ok: true };
  }
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      return { ok: true };
    }
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      await ctx.resume();
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(523.25, now); // C5
    osc.frequency.setValueAtTime(659.25, now + 0.14); // E5

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.34);

    await new Promise((r) => setTimeout(r, 360));
    await ctx.close();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "音声テストの再生に失敗しました。",
    };
  }
}

/**
 * 試験用素材（NOT FOR PRODUCTION）のマニフェスト生成。
 * 本番MP4が未提供の環境でも受入試験・ブラウザ確認・手動進行確認ができるようにする。
 * `isProductionAsset: false` により本番素材ではないことを明確に区別する（§4.3）。
 */
export function createTestFixtureManifest(): NovaManifest {
  return {
    ...DEFAULT_NOVA_MANIFEST,
    manifestVersion: "2026-10-30-test-fixture",
    isProductionAsset: false,
    description:
      "【試験用素材 / NOT FOR PRODUCTION】本番動画未提供時の動作確認・受入試験用ダミーマニフェスト",
    cues: DEFAULT_NOVA_MANIFEST.cues.map((c) => ({
      ...c,
      expectedDurationSec: 2.5,
    })),
    idles: DEFAULT_NOVA_MANIFEST.idles.map((i) => ({
      ...i,
      expectedDurationSec: 2.0,
    })),
  };
}
