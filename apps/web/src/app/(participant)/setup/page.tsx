import type { Metadata } from "next";
import { BalancedContent, Card, PageHeading } from "@/app/(participant)/_components/ui";
import { SetupForm } from "./setup-form";

const screen = {
  tag: "SETUP · 参加登録",
  title: "チームを選択",
  description: ["担当するチームを選んでください。"],
  notes: [
    "チームは、スタッフの指示に合わせて選んでください。",
    "参加者用Webにログインできるのは、",
    "1チームにつき1人だけです。",
  ],
  team: {
    label: "TEAM",
    options: [
      { label: "A" },
      { label: "B" },
      { label: "C" },
      { label: "D" },
    ],
  },
  submitLabel: "このチームで参加する",
  incompleteLabel: "チームを選んでください",
  confirm: {
    heading: "このチームで登録します",
    warning: "登録後はチームを変更できません。",
    accept: "確定して参加する",
    cancel: "選び直す",
    teamLabel: "登録するチーム",
  },
} as const;

export const metadata: Metadata = {
  title: screen.title,
  description: screen.description.join(""),
};

export default function SetupPage() {
  return (
    <div className="stack-page flex flex-1 flex-col">
      <div className="flex flex-col gap-1">
        <PageHeading
          tag={screen.tag}
          title={screen.title}
          description={[...screen.description]}
        />
        {/* 説明の続きとして読ませる。登録の前に必ず目に入るよう、色だけ変えて目立たせる */}
        <div className="text-body font-bold tracking-[0.04em] text-warning">
          {screen.notes.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </div>

      <BalancedContent position="upper">
        <Card className="stack-card pad-card flex flex-col px-4">
          <SetupForm
            team={screen.team}
            submitLabel={screen.submitLabel}
            incompleteLabel={screen.incompleteLabel}
            confirm={screen.confirm}
          />
        </Card>
      </BalancedContent>
    </div>
  );
}
