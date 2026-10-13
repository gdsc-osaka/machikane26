import type { Metadata } from "next";
import { NoteBox } from "@/app/(participant)/_components/blocks";
import { Card, PageHeading } from "@/app/(participant)/_components/ui";
import { SetupForm } from "./setup-form";

const screen = {
  tag: "SETUP · 参加登録",
  eyebrow: "QR CODE VERIFIED",
  title: "チームを選択",
  description: ["研究室システムに接続しました。", "担当するチームを選んでください。"],
  team: {
    label: "チーム  TEAM",
    options: [
      { label: "A" },
      { label: "B" },
      { label: "C" },
      { label: "D" },
    ],
  },
  submitLabel: "このチームで参加する",
  incompleteLabel: "チームを選んでください",
  note: "チームは、スタッフの指示に合わせて選んでください。",
  confirm: {
    heading: "このチームで登録します",
    warning: "登録後はチームを変更できません。スタッフの指示と合っているか確認してください。",
    accept: "確定して参加する",
    cancel: "選び直す",
  },
} as const;

export const metadata: Metadata = {
  title: screen.title,
  description: screen.description.join(""),
};

export default function SetupPage() {
  return (
    <div className="stack-page flex flex-1 flex-col">
      <PageHeading
        tag={screen.tag}
        eyebrow={screen.eyebrow}
        title={screen.title}
        description={[...screen.description]}
      />

      <Card className="stack-card pad-card flex flex-col px-4">
        <SetupForm
          team={screen.team}
          submitLabel={screen.submitLabel}
          incompleteLabel={screen.incompleteLabel}
          confirm={screen.confirm}
        />
      </Card>

      <NoteBox>{screen.note}</NoteBox>
    </div>
  );
}
