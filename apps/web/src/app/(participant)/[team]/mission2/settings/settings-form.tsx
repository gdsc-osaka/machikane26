"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { StatusStrip } from "@/app/(participant)/_components/blocks";
import { ArrowRightIcon, CheckIcon } from "@/app/(participant)/_components/icons";
import { WaitingDots } from "@/app/(participant)/_components/indicators";
import { SelectableGrid } from "@/app/(participant)/_components/selectable";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import { teamRoutes } from "@/content/participant/routes";
import {
  Card,
  SunkenPanel,
  buttonDisabledClass,
  buttonSavedClass,
  primaryButtonClass,
} from "@/app/(participant)/_components/ui";
import {
  emptyInterference,
  teamStorageKey,
  type InterferenceInput,
} from "@/content/participant/answers";


export function SettingsForm({
  wavelength,
  sensitivity,
  waitTitle,
}: {
  wavelength: { heading: string; marks: readonly string[]; note: string };
  sensitivity: { heading: string; options: readonly { label: string }[] };
  waitTitle: string;
}) {
  const team = useTeamSegment();
  const router = useRouter();
  const routes = teamRoutes(team);
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const [input, setInput] = useSessionState<InterferenceInput>(
    teamStorageKey(team, "interference"),
    emptyInterference,
  );

  const bothSet = Boolean(input.wavelength && input.sensitivity);

  return (
    <>
      <StatusStrip
        items={[
          {
            key: "観測波長",
            value: input.wavelength ? `${input.wavelength}nm` : "未設定",
            tone: input.wavelength ? "default" : "muted",
          },
          {
            key: "感度",
            value: input.sensitivity || "未設定",
            tone: input.sensitivity ? "default" : "muted",
          },
          { key: "干渉", value: "継続中", tone: "danger" },
        ]}
      />

      <Card className="flex flex-col gap-3 px-4 py-3">
        <h2 className="text-header font-bold tracking-[0.06em] text-text-strong">
          {wavelength.heading}
        </h2>

        <SelectableGrid
          label={wavelength.heading}
          columns={4}
          allowDeselect
          value={input.wavelength}
          onChange={(next) => setInput({ ...input, wavelength: next })}
          options={wavelength.marks.map((mark) => ({ label: mark, sub: "nm" }))}
        />

        <h2 className="mt-1 text-header font-bold tracking-[0.06em] text-text-strong">
          {sensitivity.heading}
        </h2>

        <SelectableGrid
          label={sensitivity.heading}
          options={sensitivity.options}
          columns={2}
          allowDeselect
          value={input.sensitivity}
          onChange={(next) => setInput({ ...input, sensitivity: next })}
        />

        <SunkenPanel className="flex items-center gap-2.5 px-3 py-2">
          <WaitingDots />
          <p className="text-caption font-bold text-white">{waitTitle}</p>
        </SunkenPanel>
      </Card>

      <button
        type="button"
        disabled={!bothSet || saved}
        aria-live="polite"
        onClick={() => {
          // 押したことが伝わる間を置いてから、そのまま大謎へ進める
          setSaved(true);
          timer.current = setTimeout(() => {
            router.push(routes.mission3);
          }, 900);
        }}
        className={`${saved ? buttonSavedClass : primaryButtonClass} mx-auto w-full max-w-[300px] ${
          bothSet || saved ? "" : buttonDisabledClass
        }`}
      >
        {saved ? (
          <>
            <CheckIcon className="h-4 w-4 shrink-0 animate-select-pop" />
            <span className="flex-1 text-center">保存しました</span>
          </>
        ) : (
          <>
            <span className="flex-1 text-center">
              {bothSet ? "設定を保存する" : "波長と感度を選んでください"}
            </span>
            <ArrowRightIcon className="h-[10px] w-3 shrink-0" />
          </>
        )}
      </button>
    </>
  );
}
