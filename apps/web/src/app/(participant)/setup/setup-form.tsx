"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRightIcon } from "@/app/(participant)/_components/icons";
import {
  SelectableGrid,
  type SelectOption,
} from "@/app/(participant)/_components/selectable";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import {
  SunkenPanel,
  buttonDisabledClass,
  primaryButtonClass,
  subButtonClass,
} from "@/app/(participant)/_components/ui";
import {
  emptySetup,
  isSetupComplete,
  storageKeys,
  type SetupInput,
} from "@/content/participant/answers";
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
    const segment = teamSegment(input.teamId as TeamId);
    router.push(teamRoutes(segment).standby);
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
            {team.label}
          </span>
          <span className="text-h2 font-extrabold text-text-strong">
            {input.teamId}
          </span>
        </SunkenPanel>

        <button
          type="button"
          onClick={start}
          className={`${primaryButtonClass} mx-auto w-full max-w-[300px]`}
        >
          <span className="flex-1 text-center">{confirm.accept}</span>
          <ArrowRightIcon className="h-[10px] w-3 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => setConfirming(false)}
          className={`${subButtonClass} mx-auto w-fit`}
        >
          {confirm.cancel}
        </button>
      </div>
    );
  }

  return (
    <>
      <div>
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

      <button
        type="button"
        onClick={() => setConfirming(true)}
        disabled={!complete}
        className={`${primaryButtonClass} mx-auto w-full max-w-[300px] ${
          complete ? "" : buttonDisabledClass
        }`}
      >
        <span className="flex-1 text-center">
          {complete ? submitLabel : incompleteLabel}
        </span>
        <ArrowRightIcon className="h-[10px] w-3 shrink-0" />
      </button>
    </>
  );
}
