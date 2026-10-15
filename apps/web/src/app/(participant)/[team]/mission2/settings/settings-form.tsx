"use client";

import { useRef, useState } from "react";
import { StatusStrip } from "@/app/(participant)/_components/blocks";
import { CheckIcon } from "@/app/(participant)/_components/icons";
import { WaitingDots } from "@/app/(participant)/_components/indicators";
import { SelectableGrid } from "@/app/(participant)/_components/selectable";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import { Card, SunkenPanel } from "@/app/(participant)/_components/ui";
import {
  UnsupportedOperationError,
  useParticipantClient,
  useParticipantState,
} from "@/features/participant";
import {
  emptyInterference,
  teamStorageKey,
  type InterferenceInput,
} from "@/content/participant/inputs";

type SendState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent" }
  | { kind: "unsupported" }
  | { kind: "error"; message: string };

/**
 * 観測波長と感度を選ぶ。両方そろうたびに研究室サーバーへ送り、Server が判定する。
 *
 * 正解すると AR がノイズ除去を表示し、それが終わると Server から FINAL_PUZZLE_UNLOCKED が届いて
 * 大謎の画面へ移る（画面の切り替えは StageGuard が行う）。保存ボタンは置かない。
 */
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
  const client = useParticipantClient();
  const { snapshot } = useParticipantState();
  const [input, setInput] = useSessionState<InterferenceInput>(
    teamStorageKey(team, "interference"),
    emptyInterference,
  );
  const [send, setSend] = useState<SendState>({ kind: "idle" });
  // 連続で選び直したとき、古い送信の結果で表示を上書きしない
  const latest = useRef(0);

  const cleared = Boolean(snapshot?.interferenceCleared || snapshot?.finalPuzzleUnlocked);

  const change = async (next: InterferenceInput) => {
    setInput(next);
    if (!next.wavelength || !next.sensitivity) {
      setSend({ kind: "idle" });
      return;
    }
    const id = ++latest.current;
    setSend({ kind: "sending" });
    try {
      await client.updateInterference({ wavelength: next.wavelength, sync: next.sensitivity });
      if (id === latest.current) setSend({ kind: "sent" });
    } catch (error) {
      if (id !== latest.current) return;
      setSend(
        error instanceof UnsupportedOperationError
          ? { kind: "unsupported" }
          : { kind: "error", message: error instanceof Error ? error.message : "送信できませんでした" },
      );
    }
  };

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
          cleared
            ? { key: "干渉", value: "解除", tone: "success" }
            : { key: "干渉", value: "継続中", tone: "danger" },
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
          onChange={(next) => change({ ...input, wavelength: next })}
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
          onChange={(next) => change({ ...input, sensitivity: next })}
        />

        <SendStatus send={send} cleared={cleared} waitTitle={waitTitle} />
      </Card>
    </>
  );
}

function SendStatus({
  send,
  cleared,
  waitTitle,
}: {
  send: SendState;
  cleared: boolean;
  waitTitle: string;
}) {
  if (cleared) {
    return (
      <SunkenPanel role="status" className="flex items-center gap-2.5 border-success/50 px-3 py-2">
        <CheckIcon className="h-4 w-4 shrink-0 text-success" />
        <p className="text-caption font-bold text-success">
          信号と一致しました。干渉を解除しています…
        </p>
      </SunkenPanel>
    );
  }

  const message = {
    idle: "波長と感度を選ぶと、研究室サーバーに送られます",
    sending: "研究室サーバーに送信中…",
    sent: waitTitle,
    unsupported: "この設定の送信方法がまだ決まっていません。スタッフに知らせてください",
    error: send.kind === "error" ? send.message : "",
  }[send.kind];
  const warn = send.kind === "unsupported" || send.kind === "error";

  return (
    <SunkenPanel
      role={warn ? "alert" : "status"}
      className={`flex items-center gap-2.5 px-3 py-2 ${warn ? "border-danger/50" : ""}`}
    >
      {send.kind === "sending" || send.kind === "sent" ? <WaitingDots /> : null}
      <p className={`text-caption font-bold ${warn ? "text-danger-soft" : "text-white"}`}>
        {message}
      </p>
    </SunkenPanel>
  );
}
