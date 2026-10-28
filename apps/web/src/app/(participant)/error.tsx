"use client";

import { ActionButton, ActionArea, PageHeading } from "@/app/(participant)/_components/ui";

export default function Error({ retry }: { retry: () => void }) {
  return (
    <div className="stack-page flex flex-1 flex-col">
      <PageHeading
        eyebrow="ERROR"
        title="エラーが発生しました"
        description={["もう一度読み込んでください。", "直らないときはスタッフに知らせてください。"]}
      />

      <ActionArea>
        <ActionButton state="ready" onClick={() => retry()}>
          もう一度読み込む
        </ActionButton>
      </ActionArea>
    </div>
  );
}
