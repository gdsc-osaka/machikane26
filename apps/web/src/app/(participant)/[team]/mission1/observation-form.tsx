"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import { ActionButton, Card, type ActionButtonState } from "@/app/(participant)/_components/ui";
import { teamRoutes } from "@/content/participant/routes";
import {
  emptyObservation,
  isObservationCorrect,
  teamStorageKey,
  type ObservationInput,
} from "@/content/participant/answers";
import { YawField, isYawValid } from "./yaw-field";

/**
 * 物質がいちばん強く輝く角度（Yaw）を入力して送る。
 * 正解と一致したら、押したことが伝わる間を置いて解析結果へ進む。違っていたら、角度を確かめ直すよう伝える。
 */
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

  // 古いセッションに別の形で残っていても文字列として扱う
  const yaw = typeof input.yaw === "string" ? input.yaw : "";
  const valid = isYawValid(yaw);

  const button: { state: ActionButtonState; label: string } = saved
    ? { state: "done", label: "送信しました" }
    : valid
      ? { state: "ready", label: "観測結果を送信する" }
      : { state: "disabled", label: "輝く角度を入力してください" };

  const submit = () => {
    if (!valid) return;
    if (!isObservationCorrect({ yaw })) {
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

        <YawField
          value={yaw}
          onChange={(next) => {
            setRejected(false);
            setInput({ ...input, yaw: next });
          }}
          disabled={saved}
          invalid={rejected}
        />

        {rejected ? (
          <p role="alert" className="text-center text-caption font-bold text-danger-soft">
            まだ、いちばん強く輝く角度ではないようです。角度を変えながら、もう一度探してみよう。
          </p>
        ) : null}
      </Card>

      <ActionButton state={button.state} onClick={submit}>
        {button.label}
      </ActionButton>
    </>
  );
}
