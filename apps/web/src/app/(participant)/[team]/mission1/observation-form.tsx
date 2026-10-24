"use client";

import { useState } from "react";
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
  emptyObservation,
  observationPayload,
  teamStorageKey,
  type ObservationInput,
} from "@/content/participant/inputs";
import { YawField, isYawValid } from "./yaw-field";

type SendState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; yaw: string }
  | { kind: "error"; message: string };

/**
 * 物質がいちばん強く輝く角度（Yaw）を入力して送る（OBSERVATION_SUBMITTED）。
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

  // 古いセッションに別の形で残っていても文字列として扱う
  const yaw = typeof input.yaw === "string" ? input.yaw : "";
  const valid = isYawValid(yaw);
  const alreadySent = send.kind === "sent" && send.yaw === yaw;
  const button: { state: ActionButtonState; label: string } = alreadySent
    ? { state: "done", label: "送信しました" }
    : send.kind === "sending"
      ? { state: "busy", label: "送信中…" }
      : !snapshot
        ? { state: "disabled", label: "研究室サーバーとの接続を待っています" }
        : valid
          ? { state: "ready", label: "観測結果を送信する" }
          : { state: "disabled", label: "輝く角度を入力してください" };

  const submit = async () => {
    if (!snapshot || !valid) return;
    setSend({ kind: "sending" });
    try {
      await client.submitObservation(observationPayload(snapshot.teamId, { yaw }));
      setSend({ kind: "sent", yaw });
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

        <YawField
          value={yaw}
          onChange={(next) => setInput({ ...input, yaw: next })}
          disabled={send.kind === "sending"}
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
          detail="観測結果は記録されました。角度を入れ直すと、送り直すこともできます。"
        />
      ) : null}
    </>
  );
}
