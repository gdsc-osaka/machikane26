"use client";

import { useEffect } from "react";

/**
 * 画面が勝手に消えないようにする。
 *
 * 演出担当はスマホを持ったまま合図を待つので、消えるたびに点け直していると
 * 参加者の目の前で画面を触ることになる。対応していないブラウザでは黙って
 * 何もしない（この画面は点いていなくても操作はできる）。
 */
export function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;

    let sentinel: WakeLockSentinel | null = null;
    let released = false;

    async function acquire() {
      try {
        sentinel = await navigator.wakeLock?.request("screen");
      } catch {
        // 非対応・権限なし。この画面の役目には影響しない
      }
    }

    // 画面を戻したときに取り直す。バックグラウンドへ行くと自動で解除されるため
    function onVisible() {
      if (!released && document.visibilityState === "visible") acquire();
    }

    acquire();
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVisible);
      sentinel?.release().catch(() => {});
    };
  }, [enabled]);
}
