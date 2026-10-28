"use client";

import { useCallback, useState } from "react";

/**
 * サーバーへの要求を実行し、失敗したら画面に出す。
 *
 * ボタンに onClick={() => api.xxx()} と書くと、拒否されても誰も受け取らず
 * 握りつぶされる。押したのに何も起きない状態になり、当日その理由が分からない。
 * ここを通せば、拒否された理由がそのまま画面に出る。
 */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "失敗しました");
    } finally {
      setBusy(false);
    }
  }, []);

  return { run, error, busy, clearError: () => setError(null) };
}
