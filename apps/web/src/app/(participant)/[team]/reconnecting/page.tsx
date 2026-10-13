import type { Metadata } from "next";
import { WaitingDots } from "@/app/(participant)/_components/indicators";
import { Card } from "@/app/(participant)/_components/ui";

/**
 * 接続断ダイアログ。全フェーズ共通で、どの画面からでもここへ飛ばせる。
 * 復帰は研究室サーバー側の再接続に任せる想定なので、押せる要素は置かない。
 */
const dialog = {
  title: "接続が切れました",
  texts: [
    "研究室サーバーに再接続しています…",
    "つながると、自動で最新の状態に戻ります。",
  ],
} as const;

export const metadata: Metadata = {
  title: dialog.title,
  description: dialog.texts.join(""),
};

export default function ReconnectingPage() {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={dialog.title}
      className="flex flex-1 items-center justify-center"
    >
      <Card className="w-full border-warning/40 px-4 py-6 text-center">
        <div className="flex justify-center">
          <WaitingDots tone="warning" label={dialog.title} />
        </div>

        <h1 className="mt-3 text-header font-bold text-white">{dialog.title}</h1>
        <p className="mt-2 text-body font-medium text-text">{dialog.texts[0]}</p>
        <p className="mt-1 text-caption text-text-muted">{dialog.texts[1]}</p>
      </Card>
    </div>
  );
}
