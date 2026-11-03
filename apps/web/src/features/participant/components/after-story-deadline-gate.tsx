"use client";

import type { ReactNode } from "react";
import { BalancedContent, PageHeading } from "@/app/(participant)/_components/ui";
import { AFTER_STORY_PUBLIC_UNTIL } from "../after-story-deadline";
import { useAfterStoryDeadline } from "../use-after-story-deadline";

/**
 * 後日談は参加者Cookieなしで、URLを知っている人なら誰でも読める（シークレットモードで参加した人も、
 * あとから自宅で読めるように）。閲覧期限だけを見て、開いたまま期限が来たら本文を閉じる。
 * 本番では統合Workerも期限後の配信を止める。
 */
export function AfterStoryDeadlineGate({ children }: { children: ReactNode }) {
  const deadline = useAfterStoryDeadline(AFTER_STORY_PUBLIC_UNTIL);
  if (deadline !== "expired") return children;
  return <BalancedContent>
    <PageHeading tag="AFTER STORY" title="後日談の閲覧期限が終了しました" description={["この後日談を閲覧できる期間は終了しました。"]} />
  </BalancedContent>;
}
