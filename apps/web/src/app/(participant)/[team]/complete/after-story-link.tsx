"use client";

import { BookIcon } from "@/app/(participant)/_components/icons";
import { PrimaryButton } from "@/app/(participant)/_components/ui";
import { routes } from "@/content/participant/routes";
import { resolveStage, useAfterStoryDeadline, useParticipantState } from "@/features/participant";

/**
 * 後日談への入口。全 team が CLEARED になってから出す。
 * 停止波の演出中（transmission）はまだクリアが確定していないので出さない。
 */
export function AfterStoryLink() {
  const { snapshot } = useParticipantState();
  const deadline = useAfterStoryDeadline(snapshot?.afterStoryAvailableUntil ?? null);

  if (resolveStage(snapshot) !== "clear" || deadline !== "valid") return null;

  return (
    <PrimaryButton href={routes.afterStory} icon={<BookIcon className="h-[18px] w-[18px]" />}>
      後日談を読む
    </PrimaryButton>
  );
}
