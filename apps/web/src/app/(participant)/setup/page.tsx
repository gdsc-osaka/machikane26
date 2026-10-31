import type { Metadata } from "next";
import { BalancedContent, Card, PageHeading } from "@/app/(participant)/_components/ui";
import { isServerMode } from "@/features/participant";
import { ResumeJoinedTeam } from "./resume-joined-team";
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

/**
 * 本物の Game Server につなぐときの表示。チームは QR の join code で決まるので、ここでは選ばせない。
 * QR を読み取ると /join?code=... が開き、参加登録してチームの画面へ移る。
 */
const qrScreen = {
  tag: "SETUP · 参加登録",
  title: "参加者Webへ戻る",
  description: [
    "参加登録済みの方は、下のボタンからゲーム画面へ戻れます。",
    "初めて参加する方は、チームに配布されたQRコードを読み取ってください。",
  ],
  notes: [
    "参加者用Webにログインできるのは、",
    "1チームにつき1人だけです。",
  ],
  resumeLabel: "チーム {team} の画面に戻る",
} as const;

export const metadata: Metadata = isServerMode
  ? { title: qrScreen.title, description: qrScreen.description.join("") }
  : { title: screen.title, description: screen.description.join("") };

function QrSetup() {
  return (
    <div className="stack-page flex flex-1 flex-col">
      <div className="flex flex-col gap-1">
        <PageHeading
          tag={qrScreen.tag}
          title={qrScreen.title}
          description={[...qrScreen.description]}
        />
        <div className="text-body font-bold tracking-[0.04em] text-warning">
          {qrScreen.notes.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </div>

      <BalancedContent position="upper">
        <ResumeJoinedTeam label={qrScreen.resumeLabel} />
      </BalancedContent>
    </div>
  );
}

/** モックで動かすときは、チームを選んで始める（Server がないので QR の join code を交換できない） */
export default function SetupPage() {
  if (isServerMode) return <QrSetup />;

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
