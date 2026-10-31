"use client";

import { isMock } from "@/lib/api";

/**
 * いま見ている表示が本物か、生きているかを示す帯。
 *
 * 準備とチーム状況の両方で要るので切り出してある。古い状態を本物と思って
 * 操作されるのが一番こわいので、どちらの画面でも同じ文面で出す。
 */
export function StaffNotices({ stale, hasSession }: { stale: boolean; hasSession: boolean }) {
  if (!((stale && hasSession) || isMock)) return null;

  return (
    <div className="mx-auto max-w-6xl px-6 pt-4">
      {stale && hasSession && (
        <div className="rounded border border-signal-red/40 bg-signal-red/10 px-3 py-2 text-xs text-signal-red">
          サーバーと繋がっていません。表示は最後に届いた状態です
        </div>
      )}
      {isMock && (
        <div className="mt-2 rounded border border-signal-amber/40 bg-signal-amber/10 px-3 py-2 text-xs text-signal-amber">
          モックで動いています。操作はこの画面の中だけで完結し、どこにも届きません
        </div>
      )}
    </div>
  );
}
