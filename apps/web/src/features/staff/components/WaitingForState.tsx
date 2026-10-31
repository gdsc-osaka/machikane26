"use client";

import { isMock } from "@/lib/api";
import Link from "next/link";
import { useStaffSession } from "@/features/staff/session-management/StaffSessionProvider";

/**
 * まだサーバーから状態が届いていないときの画面。
 *
 * ここを null にすると画面が真っ白になる。当日それを見ても、繋がっていない
 * のか画面が壊れたのか分からない。接続先まで出しておけば、その場で原因を
 * 絞れる。
 */
export function WaitingForState() {
  const { management, fresh } = useStaffSession();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-base-bg px-6 text-center">
      <p className="text-sm text-white">{fresh && !management?.currentSession ? "現在のセッションは未設定です" : "サーバーの状態を待っています"}</p>
      {isMock ? (
        <p className="text-xs text-signal-dim">モックの準備中です。すぐに表示されます。</p>
      ) : (
        <>
          <p className="text-xs text-signal-amber">
            ダッシュボードでセッションの準備・切替と接続状態を確認してください。
          </p>
          <Link href="/staff" className="min-h-11 rounded border border-base-line px-5 py-3 text-sm text-white">ダッシュボードへ</Link>
        </>
      )}
    </div>
  );
}
