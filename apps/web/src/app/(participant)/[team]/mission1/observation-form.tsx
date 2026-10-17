"use client";

import { useState } from "react";
import { SelectableGrid } from "@/app/(participant)/_components/selectable";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import { ActionButton, Card, type ActionButtonState } from "@/app/(participant)/_components/ui";
import { WaitingNotice } from "@/app/(participant)/_components/waiting-notice";
import {
  describeRequestError,
  useParticipantClient,
  useParticipantState,
} from "@/features/participant";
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
  const button: { state: ActionButtonState; label: string } = alreadySent
    ? { state: "done", label: "送信しました" }
    : send.kind === "sending"
      ? { state: "busy", label: "送信中…" }
      : !snapshot
        ? { state: "disabled", label: "研究室サーバーとの接続を待っています" }
        : selected
          ? { state: "ready", label: "観測結果を送信する" }
          : { state: "disabled", label: "見えた星座を選んでください" };

  const submit = async () => {
    if (!snapshot) return;
    setSend({ kind: "sending" });
    try {
      await client.submitObservation(observationPayload(snapshot.teamId, input));
      setSend({ kind: "sent", constellation: input.constellation });
    } catch (error) {
      setSend({
        kind: "error",
        message: describeRequestError(error),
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
          allowDeselect
          value={input.constellation}
          onChange={(next) => setInput({ ...input, constellation: next })}
          options={constellationOptions.map((label) => ({ label }))}
        />

        {send.kind === "error" ? (
          <p role="alert" className="text-center text-caption font-bold text-danger-soft">
            {send.message}
          </p>
        ) : null}
      </Card>

      <ActionButton state={button.state} onClick={submit}>
        {button.label}
      </ActionButton>

      {alreadySent ? (
        <WaitingNotice
          title="研究室で解析が始まるのを待っています"
          detail="観測結果は記録されました。選び直すと、送り直すこともできます。"
        />
      ) : null}
    </>
  );
}
