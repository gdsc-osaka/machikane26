"use client";

import { useGameState } from "@/features/staff/hooks/useGameState";
import { PhaseBar } from "@/features/staff/components/PhaseBar";
import { HardwareConnectionPanel } from "@/features/staff/components/HardwareConnectionPanel";
import { StaffNotices } from "@/features/staff/components/StaffNotices";
import { SessionManagementPanel } from "@/features/staff/session-management/SessionManagementPanel";
import { ArDeviceManagementPanel } from "@/features/staff/session-management/ArDeviceManagementPanel";
import { ArTabletGuide } from "@/features/staff/session-management/ArTabletGuide";

/**
 * 開場前の準備に使う画面。セッションの用意、AR端末、Hardware の接続を扱う。
 *
 * 本番中の操作は「進行」(/staff/cue)、チームの様子は「チーム状況」(/staff/teams)。
 * 本番中に読み飛ばすものをこちらへ寄せ、進行の画面を静かに保つ。
 */
export default function StaffPage() {
  const { session, stale } = useGameState();

  return (
    <div className="min-h-screen bg-base-bg">
      {session && <PhaseBar key={session.global.sessionId} session={session} />}
      <StaffNotices stale={stale} hasSession={session !== null} />

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-6">
        <SessionManagementPanel />
        <ArTabletGuide />
        <details className="rounded-xl border border-base-line bg-base-panel p-4">
          <summary className="cursor-pointer text-sm text-signal-dim">旧方式の端末設定</summary>
          <ArDeviceManagementPanel />
        </details>
        <HardwareConnectionPanel />
      </main>
    </div>
  );
}
