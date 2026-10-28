"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  SelectableGrid,
  type SelectOption,
} from "@/app/(participant)/_components/selectable";
import { resetLocalProgress } from "@/app/(participant)/_components/reset-progress";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { ActionButton, SubButton, SunkenPanel } from "@/app/(participant)/_components/ui";
import {
  emptySetup,
  isSetupComplete,
  storageKeys,
  type SetupInput,
} from "@/content/participant/inputs";
import { teamRoutes, teamSegment, type TeamId } from "@/content/participant/routes";

export function SetupForm({
  team,
  submitLabel,
  incompleteLabel,
  confirm,
}: {
  team: { label: string; options: readonly SelectOption[] };
  submitLabel: string;
  incompleteLabel: string;
  confirm: {
    heading: string;
    warning: string;
    accept: string;
    cancel: string;
    /** 確認画面で、選んだチームの横に出す見出し */
    teamLabel: string;
  };
}) {
  const router = useRouter();
  const [input, setInput] = useSessionState<SetupInput>(
    storageKeys.setup,
    emptySetup,
  );
  const [confirming, setConfirming] = useState(false);

  const complete = isSetupComplete(input);

  const start = () => {
    const teamId = input.teamId as TeamId;
    // 登録し直したら、この端末に残っている前回の入力・残り時間・（モックの）進行を消して最初から始める
    resetLocalProgress(teamId);
    router.push(teamRoutes(teamSegment(teamId)).standby);
  };

  if (confirming) {
    return (
      <div role="alertdialog" aria-label={confirm.heading} className="flex flex-col gap-3">
        <div className="rounded-chip border border-warning/50 bg-warning/10 px-3 py-2.5 text-center">
          <p className="text-caption font-bold tracking-[0.12em] text-warning">
            CONFIRM
          </p>
          <p className="mt-1 text-body font-bold text-white">{confirm.heading}</p>
          <p className="mt-1 text-pretty text-caption font-medium text-warning">
            {confirm.warning}
          </p>
        </div>

        <SunkenPanel className="flex items-center justify-between px-3 py-2">
          <span className="text-caption font-medium text-text-muted">
            {confirm.teamLabel}
          </span>
          <span className="text-h2 font-extrabold text-text-strong">
            チーム {input.teamId}
          </span>
        </SunkenPanel>

        <ActionButton state="ready" onClick={start}>
          {confirm.accept}
        </ActionButton>

        <SubButton back onClick={() => setConfirming(false)}>
          {confirm.cancel}
        </SubButton>
      </div>
    );
  }

  return (
    <>
      {/* 選ぶボタンと決定ボタンがくっついて見えないよう、カード内の通常の間隔より広く空ける */}
      <div className="mb-[clamp(0.5rem,2vh,1.25rem)]">
        <p className="text-caption font-bold tracking-[0.08em] text-text-muted">
          {team.label}
        </p>
        <div className="mt-1.5">
          <SelectableGrid
            label={team.label}
            options={team.options}
            columns={4}
            allowDeselect
            value={input.teamId}
            onChange={(next) => setInput({ teamId: next })}
          />
        </div>
      </div>

      {/* カードの下端に詰まって見えないよう、下にも余白を足す */}
      <div className="mb-[clamp(0.25rem,1.4vh,0.875rem)] flex flex-col">
        <ActionButton state={complete ? "ready" : "disabled"} onClick={() => setConfirming(true)}>
          {complete ? submitLabel : incompleteLabel}
        </ActionButton>
      </div>
    </>
  );
}
