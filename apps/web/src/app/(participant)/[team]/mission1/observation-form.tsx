"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRightIcon, CheckIcon } from "@/app/(participant)/_components/icons";
import { SelectableGrid } from "@/app/(participant)/_components/selectable";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import { teamRoutes } from "@/content/participant/routes";
import {
  Card,
  buttonDisabledClass,
  buttonSavedClass,
  primaryButtonClass,
} from "@/app/(participant)/_components/ui";
import {
  constellationOptions,
  emptyObservation,
  isObservationCorrect,
  teamStorageKey,
  type ObservationInput,
} from "@/content/participant/answers";

export function ObservationForm({ heading }: { heading: string }) {
  const team = useTeamSegment();
  const router = useRouter();
  const routes = teamRoutes(team);
  const [saved, setSaved] = useState(false);
  const [rejected, setRejected] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const [input, setInput] = useSessionState<ObservationInput>(
    teamStorageKey(team, "observation"),
    emptyObservation,
  );

  const selected = Boolean(input.constellation);

  return (
    <>
      <Card className="flex flex-col gap-2.5 px-4 py-2.5">
        <h2 className="text-header font-bold tracking-[0.06em] text-text-strong">
          {heading}
        </h2>

        <SelectableGrid
          label={heading}
          columns={2}
          value={input.constellation}
          onChange={(next) => {
            setRejected(false);
            setInput({ ...input, constellation: next });
          }}
          options={constellationOptions.map((label) => ({ label }))}
        />

        {rejected ? (
          <p
            role="alert"
            className="text-center text-caption font-bold text-danger-soft"
          >
            観測結果と一致しません。もう一度模様を確かめよう。
          </p>
        ) : null}
      </Card>

      <button
        type="button"
        disabled={!selected || saved}
        aria-live="polite"
        onClick={() => {
          if (!isObservationCorrect(input)) {
            setRejected(true);
            return;
          }
          // 押したことが伝わる間を置いてから解析結果へ送る
          setSaved(true);
          timer.current = setTimeout(() => {
            router.push(routes.mission1Summary);
          }, 900);
        }}
        className={`${saved ? buttonSavedClass : primaryButtonClass} mx-auto w-full max-w-[300px] ${
          selected || saved ? "" : buttonDisabledClass
        }`}
      >
        {saved ? (
          <>
            <CheckIcon className="h-4 w-4 shrink-0 animate-select-pop" />
            <span className="flex-1 text-center">送信しました</span>
          </>
        ) : (
          <>
            <span className="flex-1 text-center">
              {selected ? "観測結果を送信する" : "見えた星座を選んでください"}
            </span>
            <ArrowRightIcon className="h-[10px] w-3 shrink-0" />
          </>
        )}
      </button>
    </>
  );
}
