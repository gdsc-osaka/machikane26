"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { teamRoutes, teamSegment, type TeamRouteKey } from "@/content/participant/routes";
import { useParticipantState } from "../provider";
import { allowedRoutes, resolveStage, type Stage } from "../stage";

/** 状態の確認だけに使う画面。段階に関係なく開ける */
const UNGUARDED: readonly TeamRouteKey[] = ["reconnecting"];

/**
 * Server の状態に合わせて画面を切り替える。
 *
 * - 段階が変わったら、その段階の最初の画面へ移る（例: 解析が 100% になったら座標入力へ）
 * - いまの段階で開けない画面にいたら、その段階の画面へ戻す
 *
 * 段階は Server の状態だけで決まるので、再接続や再読み込みのあとも STATE_SYNC から
 * 正しい画面に戻る。STATE_SYNC を受け取るまでは移動しない（進行を確定しない）。
 */
export function StageGuard({ segment }: { segment: string }) {
  const state = useParticipantState();
  const pathname = usePathname();
  const router = useRouter();
  const previousStage = useRef<Stage | null>(null);

  useEffect(() => {
    const snapshot = state.snapshot;
    const stage = resolveStage(snapshot);
    if (stage === "connecting" || !snapshot) return;

    const stageChanged = previousStage.current !== null && previousStage.current !== stage;
    previousStage.current = stage;

    // 本物の Server では、チームは Cookie から決まる。URL のチームと違えば Server 側に合わせる
    const serverSegment = teamSegment(snapshot.teamId);
    const routes = teamRoutes(serverSegment);
    const currentKey = (Object.keys(routes) as TeamRouteKey[]).find(
      (key) => routes[key] === pathname,
    );
    if (currentKey && UNGUARDED.includes(currentKey)) return;

    const allowed = allowedRoutes(stage, snapshot);
    const onAllowedRoute =
      serverSegment === segment && currentKey !== undefined && allowed.includes(currentKey);
    if (onAllowedRoute && !stageChanged) return;
    if (currentKey === allowed[0] && serverSegment === segment) return;

    router.replace(routes[allowed[0]]);
  }, [state.snapshot, pathname, router, segment]);

  return null;
}
