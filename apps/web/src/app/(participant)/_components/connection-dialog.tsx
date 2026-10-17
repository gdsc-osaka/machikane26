import { WaitingDots } from "./indicators";
import { Card } from "./ui";

export const connectionDialogs = {
  reconnecting: {
    title: "接続が切れました",
    texts: [
      "研究室サーバーに再接続しています…",
      "つながると、自動で最新の状態に戻ります。",
    ],
  },
  connecting: {
    title: "研究室サーバーに接続中",
    texts: ["最新の状態を受け取っています…", "このままお待ちください。"],
  },
  // 何度つなぎ直しても開けないとき。Server 停止と参加登録切れ（Cookie）をブラウザでは区別できない
  unreachable: {
    title: "研究室サーバーにつながりません",
    texts: [
      "近くのスタッフに声をかけてください。",
      "接続は自動で試し続けます。つながると最新の状態に戻ります。",
    ],
  },
} as const;

/**
 * 接続断・接続中のダイアログ。全フェーズ共通。
 * 復帰は研究室サーバーへの自動再接続に任せるので、押せる要素は置かない。
 */
export function ConnectionDialog({
  kind,
}: {
  kind: keyof typeof connectionDialogs;
}) {
  const dialog = connectionDialogs[kind];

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
