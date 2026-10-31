"use client";

import type { ReactNode } from "react";
import { WaitingNotice } from "@/app/(participant)/_components/waiting-notice";
import { BalancedContent, PageHeading } from "@/app/(participant)/_components/ui";
import { useParticipantState } from "@/features/participant";
import { completionKind } from "@/features/participant/stage";

/** A session ended by Staff must not be presented as a successful game clear. */
export function CompletionState({ children }: { children: ReactNode }) {
  const { snapshot } = useParticipantState();
  const completion = completionKind(snapshot);

  if (!snapshot) {
    return (
      <BalancedContent>
        <PageHeading
          eyebrow="SESSION STATUS"
          title="セッション状況を確認しています"
          description={["そのままお待ちください。"]}
          align="center"
        />
        <WaitingNotice title="サーバーから状態を受信しています" />
      </BalancedContent>
    );
  }

  if (completion === "ended") {
    return (
      <BalancedContent>
        <PageHeading
          eyebrow="SESSION ENDED"
          title="このセッションは終了しました"
          description={["ゲームはここで終了です。"]}
          align="center"
        />
        <WaitingNotice
          title="スタッフの案内をお待ちください"
          detail="操作は不要です。そのままお待ちください。"
        />
      </BalancedContent>
    );
  }

  if (completion === "clear") return children;

  return (
    <BalancedContent>
      <PageHeading
        eyebrow="SESSION STATUS"
        title="セッション状況を確認しています"
        description={["そのままお待ちください。"]}
        align="center"
      />
      <WaitingNotice title="ゲーム結果を確認しています" />
    </BalancedContent>
  );
}
