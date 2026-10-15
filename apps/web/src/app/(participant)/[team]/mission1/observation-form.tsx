"use client";

import { useState } from "react";
import { ArrowRightIcon, CheckIcon } from "@/app/(participant)/_components/icons";
import { SelectableGrid } from "@/app/(participant)/_components/selectable";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import {
  Card,
  buttonDisabledClass,
  buttonSavedClass,
  primaryButtonClass,
} from "@/app/(participant)/_components/ui";
import { useParticipantClient, useParticipantState } from "@/features/participant";
import {
  constellationOptions,
  emptyObservation,
  observationPayload,
  teamStorageKey,
  type ObservationInput,
} from "@/content/participant/inputs";

type SendState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; constellation: string }
  | { kind: "error"; message: string };

/**
 * 見えた星座を選んで送る（OBSERVATION_SUBMITTED）。
 *
 * Server は観測結果を記録して全チームへ共有するだけで、正誤は判定しない。
 * 送り直すと新しい結果として記録され、最新のものが使われる。
 */
export function ObservationForm({ heading }: { heading: string }) {
  const team = useTeamSegment();
  const client = useParticipantClient();
  const { snapshot } = useParticipantState();
  const [input, setInput] = useSessionState<ObservationInput>(
    teamStorageKey(team, "observation"),
    emptyObservation,
  );
  const [send, setSend] = useState<SendState>({ kind: "idle" });

  const selected = Boolean(input.constellation);
  const alreadySent = send.kind === "sent" && send.constellation === input.constellation;
  const disabled = !selected || !snapshot || send.kind === "sending" || alreadySent;

  const submit = async () => {
    if (!snapshot) return;
    setSend({ kind: "sending" });
    try {
      await client.submitObservation(observationPayload(snapshot.teamId, input));
      setSend({ kind: "sent", constellation: input.constellation });
    } catch (error) {
      setSend({
        kind: "error",
        message: error instanceof Error ? error.message : "送信できませんでした",
      });
    }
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
          value={input.constellation}
          onChange={(next) => setInput({ ...input, constellation: next })}
          options={constellationOptions.map((label) => ({ label }))}
        />

        {send.kind === "error" ? (
          <p role="alert" className="text-center text-caption font-bold text-danger-soft">
            {send.message}
          </p>
        ) : send.kind === "sent" ? (
          <p role="status" className="text-center text-caption font-bold text-success">
            研究室に記録しました。選び直して送り直すこともできます。
          </p>
        ) : null}
      </Card>

      <button
        type="button"
        disabled={disabled}
        aria-live="polite"
        onClick={submit}
        className={`${alreadySent ? buttonSavedClass : primaryButtonClass} mx-auto w-full max-w-[300px] ${
          disabled && !alreadySent ? buttonDisabledClass : ""
        }`}
      >
        {alreadySent ? (
          <>
            <CheckIcon className="h-4 w-4 shrink-0 animate-select-pop" />
            <span className="flex-1 text-center">送信しました</span>
          </>
        ) : (
          <>
            <span className="flex-1 text-center">
              {send.kind === "sending"
                ? "送信中…"
                : selected
                  ? "観測結果を送信する"
                  : "見えた星座を選んでください"}
            </span>
            <ArrowRightIcon className="h-[10px] w-3 shrink-0" />
          </>
        )}
      </button>
    </>
  );
}
