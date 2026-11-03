"use client";

import { BookIcon } from "@/app/(participant)/_components/icons";
import { PrimaryButton } from "@/app/(participant)/_components/ui";
import { routes } from "@/content/participant/routes";
import { resolveStage, useAfterStoryDeadline, useParticipantState } from "@/features/participant";

/**
 * 後日談への入口。全 team が CLEARED になってから出す。
 * 停止波の演出中（transmission）はまだクリアが確定していないので出さない。
 * 後日談のページ自体は参加者Cookieなしで読めるので、URLを残しておけばあとからでも開ける。
 */
export function AfterStoryLink() {
  const { snapshot } = useParticipantState();
  const deadline = useAfterStoryDeadline(snapshot?.afterStoryAvailableUntil ?? null);

  if (resolveStage(snapshot) !== "clear" || deadline !== "valid") return null;

  return (
    <div className="flex flex-col items-center gap-2">
      <PrimaryButton href={routes.afterStory} icon={<BookIcon className="h-[18px] w-[18px]" />}>
        後日談を読む
      </PrimaryButton>
      <p className="text-caption text-center text-text-muted">
        後日談のページのURLを保存・共有すれば、あとからでも読めます。
      </p>
    </div>
  );
}
