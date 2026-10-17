"use client";

import { useRef, useState } from "react";
import { Spinner } from "@/app/(participant)/_components/indicators";
import { SelectableGrid } from "@/app/(participant)/_components/selectable";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import { Card, StatusChip, SunkenPanel } from "@/app/(participant)/_components/ui";
import { WaitingNotice } from "@/app/(participant)/_components/waiting-notice";
import {
  describeRequestError,
  UnsupportedOperationError,
  useParticipantClient,
  useParticipantState,
} from "@/features/participant";
import {
  emptyInterference,
  interferenceValues,
  normalizeInterference,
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
  wavelength: { heading: string; marks: readonly string[] };
  sensitivity: { heading: string; options: readonly { label: string }[] };
  waitTitle: string;
}) {
  const team = useTeamSegment();
  const client = useParticipantClient();
  const { snapshot } = useParticipantState();
  const [stored, setInput] = useSessionState<InterferenceInput>(
    teamStorageKey(team, "interference"),
    emptyInterference,
  );
  const input = normalizeInterference(stored);
  const [send, setSend] = useState<SendState>({ kind: "idle" });
  // 連続で選び直したとき、古い送信の結果で表示を上書きしない
  const latest = useRef(0);

  const cleared = Boolean(snapshot?.interferenceCleared || snapshot?.finalPuzzleUnlocked);

  const change = async (next: InterferenceInput) => {
    setInput(next);
    const values = interferenceValues(next);
    if (!values) {
      setSend({ kind: "idle" });
      return;
    }
    const id = ++latest.current;
    setSend({ kind: "sending" });
    try {
      await client.updateInterference(values);
      if (id === latest.current) setSend({ kind: "sent" });
    } catch (error) {
      if (id !== latest.current) return;
      setSend(
        error instanceof UnsupportedOperationError
          ? { kind: "unsupported" }
          : { kind: "error", message: describeRequestError(error) },
      );
    }
  };

  return (
    <>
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
  // 正解のあとは AR のノイズ除去が終わるまで待つ。参加者の操作はいらない
  if (cleared) {
    return (
      <WaitingNotice
        tone="success"
        title="信号と一致しました。干渉を解除しています"
        detail="解除が終わると、次の調査へ自動で進みます。"
      />
    );
  }

  // 解除されるまでは、どの表示にも「干渉 継続中」を添えて、まだ終わっていないことを伝える
  const warn = send.kind === "unsupported" || send.kind === "error";
  const body =
    send.kind === "sending" ? (
      <p className="flex items-center gap-2 text-caption font-bold text-white">
        <Spinner className="h-4 w-4 shrink-0 text-accent" />
        研究室サーバーに送信中…
      </p>
    ) : send.kind === "sent" ? (
      // 一致しなければ Server からは何も届かない。待たせ続けず、選び直せることを伝える
      <>
        <p className="text-caption font-bold text-white">{waitTitle}</p>
        <p className="text-caption font-medium text-text-muted">
          一致すれば、すぐに干渉が解除されます。変化がなければ、研究資料を見直して選び直してください。
        </p>
      </>
    ) : (
      <p className={`text-caption font-bold ${warn ? "text-danger-soft" : "text-text-muted"}`}>
        {
          {
            idle: "波長と感度を両方選ぶと、研究室サーバーに送られます",
            unsupported: "この設定の送信方法がまだ決まっていません。スタッフに知らせてください",
            error: send.kind === "error" ? send.message : "",
          }[send.kind]
        }
      </p>
    );

  return (
    <SunkenPanel
      role={warn ? "alert" : "status"}
      className={`flex items-start gap-2.5 px-3 py-2 ${warn ? "border-danger/50" : ""}`}
    >
      <StatusChip tone="danger">干渉 継続中</StatusChip>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">{body}</div>
    </SunkenPanel>
  );
}
