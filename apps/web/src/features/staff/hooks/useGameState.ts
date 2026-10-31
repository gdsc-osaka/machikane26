"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { api, isConnected } from "@/lib/api";
import { GameSession } from "@machikane/core";

/**
 * スタッフ画面全体で使う状態。
 *
 * サーバーから届くのは「セッション状態の全体」1つだけで、差分は扱わない
 * （アーキテクチャ設計 02）。本物の Game Server に繋ぐ段階では、この
 * フックの中身を STATE_SYNC の受信に差し替えるだけでよい。
 *
 * stale は「いま画面に出ている状態が信用できるか」。取得に失敗したときと、
 * WebSocket が切れている間は true になる。演出画面はこれを見てボタンを
 * 止める。接続が切れたまま古い状態を信じて押すと、意図しない合図が飛ぶため。
 */
export function useGameState() {
  const [session, setSession] = useState<GameSession | null>(null);
  const [stale, setStale] = useState(false);
  const version = useRef(0);

  const refresh = useCallback(async () => {
    const current = ++version.current;
    try {
      const snapshot = await api.getSnapshot();
      if (current !== version.current) return;
      setSession(snapshot);
      // 届いた状態は残したまま、信用できないことだけを伝える
      setStale(!isConnected());
    } catch {
      if (current !== version.current) return;
      setSession(null);
      setStale(true);
    }
  }, []);

  // 購読すると直後に1回届くので、初回の取得をここで別に呼ぶ必要はない
  useEffect(() => {
    const unsubscribe = api.subscribe(refresh);
    return () => { version.current += 1; unsubscribe(); };
  }, [refresh]);

  return { session, stale, refresh };
}
