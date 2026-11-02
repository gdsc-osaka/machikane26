import { WaitingDots } from "./indicators";
import { ActionButton, Card } from "./ui";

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
  // 同じ参加登録で別のタブ・端末がつないだ（close 4000）。自動では取り返さない
  replaced: {
    title: "別の画面に切り替わりました",
    texts: [
      "このチームの参加登録は、別のタブまたは別の端末で開かれています。",
      "この画面で続けるときは、下のボタンを押してください。もう一方の画面はつながらなくなります。",
    ],
  },
  // QR からチームの参加登録がし直され、この端末の登録が失効した（close 4001）。つなぎ直しても通らない
  revoked: {
    title: "参加登録が切り替わりました",
    texts: [
      "このチームは、別の端末で登録し直されました。",
      "この画面で続けるときは、近くのスタッフに声をかけてください。登録し直すためのQRコードを出します。",
    ],
  },
  // つながらず、確かめたらこの端末の参加登録（Cookie）が無い・期限切れ・失効していた
  unregistered: {
    title: "参加登録を確認できません",
    texts: [
      "この端末の参加登録が見つからないか、有効期限が切れています。ブラウザ（シークレットモードなど）を閉じると、登録は消えてしまいます。",
      "近くのスタッフに声をかけてください。登録し直すためのQRコードを出します。進み具合はそのまま引き継がれます。",
    ],
  },
} as const;

/** 自動の再接続を待つ種類。ほかは参加者に戻り方を選んでもらう */
const waitingKinds: ReadonlySet<keyof typeof connectionDialogs> = new Set(["reconnecting", "connecting", "unreachable"]);

/**
 * 接続断・接続中のダイアログ。全フェーズ共通。
 * 通常の切断は研究室サーバーへの自動再接続に任せるので、押せる要素は置かない。
 * 別の画面に切り替わったとき（replaced）だけ、この画面で続けるボタンを出す。
 */
export function ConnectionDialog({
  kind,
  onResume,
}: {
  kind: keyof typeof connectionDialogs;
  /** replaced のときに出す「この画面で続ける」 */
  onResume?: () => void;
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
        {waitingKinds.has(kind) ? (
          <div className="mb-3 flex justify-center">
            <WaitingDots tone="warning" label={dialog.title} />
          </div>
        ) : null}

        <h1 className="text-header font-bold text-white">{dialog.title}</h1>
        <p className="mt-2 text-body font-medium text-text">{dialog.texts[0]}</p>
        <p className="mt-1 text-caption text-text-muted">{dialog.texts[1]}</p>

        {kind === "replaced" && onResume ? (
          <div className="mt-5 flex justify-center">
            <ActionButton state="ready" onClick={onResume}>
              この画面で続ける
            </ActionButton>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
