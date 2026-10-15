import type { Metadata } from "next";
import {
  ConnectionDialog,
  connectionDialogs,
} from "@/app/(participant)/_components/connection-dialog";

/**
 * 接続断ダイアログの確認用ページ。
 * 実際の接続断では URL を変えず、どの画面の上にも同じダイアログを重ねて出す（ConnectionOverlay）。
 */
const dialog = connectionDialogs.reconnecting;

export const metadata: Metadata = {
  title: dialog.title,
  description: dialog.texts.join(""),
};

export default function ReconnectingPage() {
  return <ConnectionDialog kind="reconnecting" />;
}
