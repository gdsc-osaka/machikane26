"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SelectableGrid } from "@/app/(participant)/_components/selectable";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import { ActionButton, Card, type ActionButtonState } from "@/app/(participant)/_components/ui";
import { teamRoutes } from "@/content/participant/routes";
import {
  constellationOptions,
  emptyObservation,
  isObservationCorrect,
  teamStorageKey,
  type ObservationInput,
} from "@/content/participant/answers";

/** 見えた星座を選んで送る。一致したら、押したことが伝わる間を置いてから解析結果へ進む。 */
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
  const button: { state: ActionButtonState; label: string } = saved
    ? { state: "done", label: "送信しました" }
    : selected
      ? { state: "ready", label: "観測結果を送信する" }
      : { state: "disabled", label: "見えた星座を選んでください" };

  const submit = () => {
    if (!isObservationCorrect(input)) {
      setRejected(true);
      return;
    }
    setSaved(true);
    timer.current = setTimeout(() => {
      router.push(routes.mission1Summary);
    }, 900);
  };

  return (
    <>
      <Card className="flex flex-col gap-2.5 px-4 py-2.5">
        <h2 className="text-header font-bold tracking-[0.06em] text-text-strong">
          {heading}
        </h2>

        <SelectableGrid
          label={heading}
          columns={2}
          allowDeselect
          value={input.constellation}
          onChange={(next) => {
            setRejected(false);
            setInput({ ...input, constellation: next });
          }}
          options={constellationOptions.map((label) => ({ label }))}
        />

        {rejected ? (
          <p role="alert" className="text-center text-caption font-bold text-danger-soft">
            観測結果と一致しません。もう一度模様を確かめよう。
          </p>
        ) : null}
      </Card>

      <ActionButton state={button.state} onClick={submit}>
        {button.label}
      </ActionButton>
    </>
  );
}
