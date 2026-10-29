"use client";

import { ConnectionDialog } from "@/app/(participant)/_components/connection-dialog";
import { useParticipantClient, useParticipantState } from "../provider";

/**
 * 接続中・再接続中・別の画面への切り替え・参加登録の失効は、いまの画面の上にダイアログを重ねる。
 * URL を変えないので、つながり直したら STATE_SYNC の内容でそのまま続きから表示できる。
 */
export function ConnectionOverlay() {
  const { connection, snapshot } = useParticipantState();
  const client = useParticipantClient();

  const kind =
    connection === "unreachable" || connection === "replaced" || connection === "revoked" || connection === "unregistered"
      ? connection
      : connection === "reconnecting" || connection === "closed"
        ? "reconnecting"
        : !snapshot
          ? "connecting"
          : null;
  if (!kind) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-center bg-bg-bottom/80 backdrop-blur-sm">
      <div className="flex w-full max-w-[393px] flex-col px-4">
        <ConnectionDialog kind={kind} onResume={() => client.resume()} />
      </div>
    </div>
  );
}
