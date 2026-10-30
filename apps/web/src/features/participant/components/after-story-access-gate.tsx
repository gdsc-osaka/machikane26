"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { BalancedContent, PageHeading, SubButton, ActionButton } from "@/app/(participant)/_components/ui";
import { WaitingNotice } from "@/app/(participant)/_components/waiting-notice";
import { routes, teamRoutes, teamSegment } from "@/content/participant/routes";
import { readAfterStoryAccess, type AfterStoryAccess } from "../after-story-access";
import { useAfterStoryDeadline } from "../use-after-story-deadline";

/** The unified Worker also checks access before delivering any story HTML or RSC. */
export function AfterStoryAccessGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [attempt, setAttempt] = useState(0);
  const [checked, setChecked] = useState<{ pathname: string; access: AfterStoryAccess } | null>(null);
  const access = checked?.pathname === pathname ? checked.access : null;
  const deadline = useAfterStoryDeadline(access?.status === "allowed" ? access.availableUntil : null);

  useEffect(() => {
    let active = true;
    let generation = 0;
    let pending: AbortController | null = null;
    async function verify() {
      const version = ++generation;
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      const timeout = setTimeout(() => controller.abort(), 10_000);
      try {
        const result = await readAfterStoryAccess(controller.signal);
        if (active && version === generation) setChecked({ pathname, access: result });
      } finally { clearTimeout(timeout); }
    }
    const onFocus = () => { void verify(); };
    const onVisible = () => { if (document.visibilityState === "visible") void verify(); };
    const initial = setTimeout(onFocus, 0);
    const poll = setInterval(onFocus, 30_000);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      pending?.abort();
      clearTimeout(initial);
      clearInterval(poll);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pathname, attempt]);

  if (access?.status === "allowed" && deadline === "valid") return children;
  if (!access || (access.status === "allowed" && deadline === "checking")) {
    return <BalancedContent><WaitingNotice title="後日談の閲覧状況を確認しています" detail="そのままお待ちください。" /></BalancedContent>;
  }

  const expired = access.status === "expired" || (access.status === "allowed" && deadline === "expired");
  const unavailable = access.status === "unavailable";
  const title = expired ? "後日談の閲覧期限が終了しました"
    : access.status === "not-cleared" ? "後日談はクリア後に読めます"
      : unavailable ? "閲覧状況を確認できません" : "参加登録を確認できません";
  const detail = expired ? "この後日談を閲覧できる期間は終了しました。"
    : access.status === "not-cleared" ? "ゲーム画面に戻って、続きからお楽しみください。"
      : unavailable ? "通信状態を確認して、もう一度お試しください。" : "参加登録したスマートフォン・ブラウザで開いてください。";
  const back = access.status === "not-cleared" ? teamRoutes(teamSegment(access.teamId)).standby : routes.setup;
  return <BalancedContent>
    <PageHeading tag="AFTER STORY" title={title} description={[detail]} />
    {unavailable
      ? <ActionButton state="ready" onClick={() => { setChecked(null); setAttempt((value) => value + 1); }}>再確認する</ActionButton>
      : <SubButton href={back} back>{access.status === "not-cleared" ? "ゲーム画面へ戻る" : "参加者Webへ戻る"}</SubButton>}
  </BalancedContent>;
}
