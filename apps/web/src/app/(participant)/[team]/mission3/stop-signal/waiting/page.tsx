import type { Metadata } from "next";
import { NoteBox } from "@/app/(participant)/_components/blocks";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import { StopWaveStatus } from "./stop-wave-status";

const screen = {
  title: "停止波を送信しました",
  description: "研究室の合図を待っています。",
  note: "このままお待ちください。画面は閉じないでください。",
  timerLabel: "残り時間",
} as const;

export const metadata: Metadata = {
  title: screen.title,
  description: screen.description,
};

export default function StopSignalWaitingPage() {
  return (
    <div className="stack-page flex flex-1 flex-col">
      <StopWaveStatus />

      <NoteBox>{screen.note}</NoteBox>

      <div className="stack-bottom mt-auto flex flex-col">
        <MissionTimer label={screen.timerLabel} stopped />
      </div>
    </div>
  );
}
