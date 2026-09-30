"use client";

import { useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";
import { GameSession } from "@machikane/core";

/**
 * スタッフ画面全体で使う状態。
 *
 * サーバーから届くのは「セッション状態の全体」1つだけで、差分は扱わない
 * （アーキテクチャ設計 02）。本物の Game Server に繋ぐ段階では、この
 * フックの中身を STATE_SYNC の受信に差し替えるだけでよい。
 */
export function useGameState() {
  const [session, setSession] = useState<GameSession | null>(null);

  const refresh = useCallback(async () => {
    setSession(await api.getSnapshot());
  }, []);

  useEffect(() => {
    refresh();
    return api.subscribe(refresh);
  }, [refresh]);

  return { session, refresh };
}
