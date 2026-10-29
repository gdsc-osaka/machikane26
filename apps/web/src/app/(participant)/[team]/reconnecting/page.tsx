import type { Metadata } from "next";
import {
  ConnectionDialog,
  connectionDialogs,
} from "@/app/(participant)/_components/connection-dialog";

/**
 * 接続まわりのダイアログの確認用ページ。
 * 実際の接続断では URL を変えず、どの画面の上にも同じダイアログを重ねて出す（ConnectionOverlay）。
 *
 * ?kind= で種類を切り替える（既定は reconnecting）:
 *   reconnecting 接続が切れて、つなぎ直している
 *   connecting   最初の接続中
 *   unreachable  何度つなぎ直しても開けない
 *   replaced     同じ参加登録で別の画面がつないだ（ボタンはこの確認用ページでは動かない）
 *   revoked      QR の再登録で、この端末の参加登録が失効した
 *   unregistered つながらず、この端末の参加登録が無い・期限切れだった
 */
type DialogKind = keyof typeof connectionDialogs;

function parseKind(value: string | string[] | undefined): DialogKind {
  return typeof value === "string" && value in connectionDialogs
    ? (value as DialogKind)
    : "reconnecting";
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string | string[] }>;
}): Promise<Metadata> {
  const dialog = connectionDialogs[parseKind((await searchParams).kind)];
  return {
    title: dialog.title,
    description: dialog.texts.join(""),
  };
}

export default async function ReconnectingPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string | string[] }>;
}) {
  return <ConnectionDialog kind={parseKind((await searchParams).kind)} />;
}
