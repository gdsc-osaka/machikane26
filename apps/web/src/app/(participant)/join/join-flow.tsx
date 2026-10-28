"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { resetLocalProgress } from "@/app/(participant)/_components/reset-progress";
import { ActionButton, Card, PrimaryButton } from "@/app/(participant)/_components/ui";
import { WaitingNotice } from "@/app/(participant)/_components/waiting-notice";
import {
  isServerMode,
  readJoinedTeam,
  redeemJoinCodeOnce,
  rememberJoinedTeam,
  type JoinFailure,
} from "@/features/participant";
import { teamRoutes, teamSegment } from "@/content/participant/routes";

type Texts = { heading: string; body: string };

export function JoinFlow({
  pending,
  failures,
  retryLabel,
  resumeLabel,
}: {
  pending: { title: string; detail: string };
  failures: Record<JoinFailure | "missing", Texts>;
  retryLabel: string;
  resumeLabel: string;
}) {
  const router = useRouter();
  const code = useSearchParams().get("code")?.trim() ?? "";
  const [failure, setFailure] = useState<JoinFailure | null>(null);
  // Server に届かなかったときの「もう一度登録する」で増やし、交換をやり直す
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!code) return;
    let active = true;
    redeemJoinCodeOnce(code, !isServerMode).then((result) => {
      if (!active) return;
      if (!result.ok) {
        setFailure(result.reason);
        return;
      }
      // 前回この端末で遊んだ入力・残り時間が残っていたら消して、最初から始める
      resetLocalProgress(result.teamId);
      rememberJoinedTeam(result.teamId);
      router.replace(teamRoutes(teamSegment(result.teamId)).standby);
    });
    return () => {
      active = false;
    };
  }, [code, attempt, router]);

  if (code && !failure) {
    return <WaitingNotice title={pending.title} detail={pending.detail} />;
  }

  const reason = failure ?? "missing";
  const texts = failures[reason];
  // 使用済みの QR をもう一度開いた本人なら、この端末に覚えているチームの画面へ戻れる
  const joinedTeam = reason === "used" || reason === "missing" ? readJoinedTeam() : null;

  return (
    <>
      <Card className="flex flex-col gap-1.5 border-warning/40 px-4 py-3">
        <h2 className="text-header font-bold tracking-[0.04em] text-warning">{texts.heading}</h2>
        <p className="text-pretty text-body font-medium text-text">{texts.body}</p>
      </Card>

      {reason === "unavailable" ? (
        <ActionButton
          state="ready"
          onClick={() => {
            setFailure(null);
            setAttempt((value) => value + 1);
          }}
        >
          {retryLabel}
        </ActionButton>
      ) : joinedTeam ? (
        <PrimaryButton href={teamRoutes(teamSegment(joinedTeam)).standby}>
          {resumeLabel.replace("{team}", joinedTeam)}
        </PrimaryButton>
      ) : null}
    </>
  );
}
