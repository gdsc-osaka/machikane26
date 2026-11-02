import type { Metadata } from "next";
import { Suspense } from "react";
import { BalancedContent, PageHeading } from "@/app/(participant)/_components/ui";
import { WaitingNotice } from "@/app/(participant)/_components/waiting-notice";
import { JoinFlow } from "./join-flow";

const screen = {
  tag: "JOIN · 参加登録",
  title: "参加登録",
  description: ["QRコードのチームで、研究端末として登録します。"],
  pending: {
    title: "研究室サーバーに参加登録しています",
    detail: "登録が終わると、チームの画面に自動で切り替わります。",
  },
  failures: {
    missing: {
      heading: "QRコードを読み取ってください",
      body: "チームごとに配られたQRコードを、スマートフォンのカメラで読み取ってください。",
    },
    invalid: {
      heading: "このQRコードは使えません",
      body: "近くのスタッフに声をかけて、QRコードを発行し直してもらってください。",
    },
    expired: {
      heading: "QRコードの有効期限が切れています",
      body: "QRコードは発行から25分で使えなくなります。近くのスタッフに声をかけて、発行し直してもらってください。",
    },
    used: {
      heading: "このQRコードは登録に使われています",
      body: "参加登録できるのは1チームにつき1台です。ブラウザを閉じてしまった・別の端末で続けたいときは、近くのスタッフに声をかけてください。登録し直すためのQRコードを出します。",
    },
    unavailable: {
      heading: "研究室サーバーにつながりません",
      body: "少し待ってから、もう一度登録してください。続くときは近くのスタッフに声をかけてください。",
    },
  },
  retryLabel: "もう一度登録する",
  /** {team} をチーム名に置き換える（Client Component へは関数を渡せないため） */
  resumeLabel: "チーム {team} の画面に戻る",
} as const;

export const metadata: Metadata = {
  title: screen.title,
  description: screen.description.join(""),
};

/**
 * QR コードから開く参加登録。`/join?code=<join code>`
 *
 * join code を参加者セッション Cookie に交換し、Server が決めたチームの待機画面へ移る。
 * チームは QR（join code）で決まるので、画面では選ばない（protocol-design 3.2）。
 */
export default function JoinPage() {
  return (
    <div className="stack-page flex flex-1 flex-col">
      <PageHeading tag={screen.tag} title={screen.title} description={[...screen.description]} />

      <BalancedContent position="upper">
        {/* code は URL のクエリから読むので、読めるまで（静的な HTML の段階）は登録中として見せる */}
        <Suspense fallback={<WaitingNotice title={screen.pending.title} detail={screen.pending.detail} />}>
          <JoinFlow
            pending={screen.pending}
            failures={screen.failures}
            retryLabel={screen.retryLabel}
            resumeLabel={screen.resumeLabel}
          />
        </Suspense>
      </BalancedContent>
    </div>
  );
}
