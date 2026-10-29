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
  | { kind: "rejected"; yaw: string }
  | { kind: "error"; message: string };

/**
 * 物質がいちばん強く輝く角度（Yaw）を入力して送る（OBSERVATION_SUBMITTED）。
 *
 * 正誤は Server が判定する。正解なら解析が始まるのを待ち（段階の切り替えは StageGuard が行う）、
 * 違っていたら、角度を確かめ直すよう伝える。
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

  // 正解を送ったことは Server が覚えている（STATE_SYNC の observation）。再読み込み・別タブでも送信済みに戻す
  const savedCorrect = snapshot?.observation?.correct ? snapshot.observation : null;
  // 古いセッションに別の形で残っていても文字列として扱う
  const draftYaw = typeof input.yaw === "string" ? input.yaw : "";
  const yaw = savedCorrect && send.kind === "idle" ? String(savedCorrect.yaw) : draftYaw;
  const valid = isYawValid(yaw);
  const alreadySent = send.kind === "sent" || (savedCorrect !== null && send.kind === "idle");
  // 不正解と言われた角度のままなら、入力し直すまで枠を赤くする
  const rejected = send.kind === "rejected" && send.yaw === yaw;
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
      const result = await client.submitObservation(observationPayload(snapshot.teamId, { yaw }));
      setSend(result.correct ? { kind: "sent", yaw } : { kind: "rejected", yaw });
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
          disabled={send.kind === "sending" || alreadySent}
          invalid={rejected}
        />

        {rejected ? (
          <p role="alert" className="text-center text-caption font-bold text-danger-soft">
            まだ、いちばん強く輝く角度ではないようです。角度を変えながら、もう一度探してみよう。
          </p>
        ) : null}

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
          detail="いちばん強く輝く角度が記録されました。画面は自動で切り替わります。"
        />
      ) : null}
    </>
  );
}
