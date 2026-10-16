"use client";

import { useCallback, useSyncExternalStore } from "react";

const KEY = "cue-stealth";

/**
 * 暗転表示の設定。端末ごとに覚える。
 *
 * localStorage は React の外にある値なので、effect で読んで state に写すと
 * 読み込みのたびに再描画が走る。外部ストアとして直接購読する。
 *
 * プライベートウィンドウでは localStorage が使えないことがあるので、その時は
 * メモリだけで切り替える（保存はされないが、その場の操作は効く）。
 */
let fallback = false;
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  // 同じ端末で別タブを開いた時のため
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function read(): boolean {
  try {
    const v = localStorage.getItem(KEY);
    if (v !== null) return v === "1";
  } catch {
    // 使えない端末では fallback を見る
  }
  return fallback;
}

/** サーバー側に端末の設定は無いので、必ず通常表示から始める */
function readOnServer(): boolean {
  return false;
}

export function useStealth(): [boolean, () => void] {
  const stealth = useSyncExternalStore(subscribe, read, readOnServer);

  const toggle = useCallback(() => {
    const next = !stealth;
    fallback = next;
    try {
      localStorage.setItem(KEY, next ? "1" : "0");
    } catch {
      // 保存できなくても画面は動く
    }
    listeners.forEach((l) => l());
  }, [stealth]);

  return [stealth, toggle];
}
