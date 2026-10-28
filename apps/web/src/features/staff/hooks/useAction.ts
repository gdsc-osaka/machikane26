"use client";

import { useCallback, useState } from "react";
import { ProtocolRejection } from "@/lib/GameApi";

/**
 * 失敗したときに画面へ出すもの。
 *
 * 理由と「もう一度押せば通るか」は必ず同時に決まるので、1つにまとめる。
 * 別々の state にすると、片方だけ古い値が残る隙ができる。
 */
type Failure = {
  message: string;
  /** null は「サーバーが retryable を返さなかったので分からない」 */
  retryable: boolean | null;
};

/**
 * サーバーへの要求を実行し、失敗したら画面に出す。
 *
 * ボタンに onClick={() => api.xxx()} と書くと、拒否されても誰も受け取らず
 * 握りつぶされる。押したのに何も起きない状態になり、当日その理由が分からない。
 * ここを通せば、拒否された理由がそのまま画面に出る。
 */
export function useAction() {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true);
    setFailure(null);
    try {
      await fn();
    } catch (e) {
      setFailure({
        message: e instanceof Error ? e.message : "失敗しました",
        retryable: e instanceof ProtocolRejection ? e.retryable : null,
      });
    } finally {
      setBusy(false);
    }
  }, []);

  const clearError = useCallback(() => setFailure(null), []);

  return {
    run,
    error: failure?.message ?? null,
    retryable: failure?.retryable ?? null,
    busy,
    clearError,
  };
}
