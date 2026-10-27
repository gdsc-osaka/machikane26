"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * 画面をまたいで入力内容を保持するための簡易ストア。
 * sessionStorage に書くので、タブを閉じるまで残り、リロードしても消えない。
 * 本番でサーバーに保存する形へ移すときは、この1ファイルを差し替えればよい。
 */

const cache = new Map<string, unknown>();
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

function snapshot<T>(key: string, fallback: T): T {
  if (!cache.has(key)) {
    let value: T = fallback;
    try {
      const raw = sessionStorage.getItem(key);
      if (raw !== null) value = JSON.parse(raw) as T;
    } catch {
      value = fallback;
    }
    cache.set(key, value);
  }
  return cache.get(key) as T;
}

export function writeSession<T>(key: string, value: T) {
  cache.set(key, value);
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // プライベートモードなどで書けない場合はメモリ上だけ保持する
  }
  listeners.forEach((listener) => listener());
}

export function clearSession(key: string) {
  cache.delete(key);
  try {
    sessionStorage.removeItem(key);
  } catch {
    // noop
  }
  listeners.forEach((listener) => listener());
}

/** 先頭が prefix の保存内容をまとめて消す（開発用の「最初に戻す」など） */
export function clearSessionPrefix(prefix: string) {
  const keys = new Set([...cache.keys()]);
  try {
    Object.keys(sessionStorage).forEach((key) => keys.add(key));
  } catch {
    // noop
  }
  keys.forEach((key) => {
    if (!key.startsWith(prefix)) return;
    cache.delete(key);
    try {
      sessionStorage.removeItem(key);
    } catch {
      // noop
    }
  });
  listeners.forEach((listener) => listener());
}

export function useSessionState<T>(
  key: string,
  fallback: T,
): [T, (next: T | ((prev: T) => T)) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => snapshot(key, fallback),
    () => fallback,
  );

  // 連打しても取りこぼさないよう、更新関数も受け取れるようにしておく
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      const resolved =
        typeof next === "function"
          ? (next as (prev: T) => T)(snapshot(key, fallback))
          : next;
      writeSession(key, resolved);
    },
    [key, fallback],
  );

  return [value, set];
}
