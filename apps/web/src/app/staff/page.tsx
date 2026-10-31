"use client";

import { useGameState } from "@/features/staff/hooks/useGameState";
import { PhaseBar } from "@/features/staff/components/PhaseBar";
import { TeamCard } from "@/features/staff/components/TeamCard";
import { ConnectionPanel } from "@/features/staff/components/ConnectionPanel";
import { HardwareConnectionPanel } from "@/features/staff/components/HardwareConnectionPanel";
import { isMock } from "@/lib/api";
import { SessionManagementPanel } from "@/features/staff/session-management/SessionManagementPanel";
import { ArDeviceManagementPanel } from "@/features/staff/session-management/ArDeviceManagementPanel";
import { useStaffSession } from "@/features/staff/session-management/StaffSessionProvider";

export default function StaffPage() {
  const { session, stale } = useGameState();
  const { management, fresh, busy } = useStaffSession();
  const disabled = stale || (!isMock && (!fresh || busy || management?.currentSession?.status !== "ACTIVE" || management.currentSession.phase === "FINISHED"));
  const switchIncomplete = management?.deviceSwitch?.devices.some((device) => !device.assigned) ?? false;

  return (
    <div className="min-h-screen bg-base-bg">
      {session && <PhaseBar key={session.global.sessionId} session={session}
        startUnavailable={stale || (!isMock && (!fresh || busy || management?.assignmentConflict || switchIncomplete
          || management?.currentSession?.sessionId !== session.global.sessionId
          || management?.currentSession?.status !== "WAITING" || management?.currentSession?.phase !== "OBSERVATION"))} />}

      {/* いま見ている表示が本物かモックか、生きているか死んでいるかを明示する */}
      {((stale && session) || isMock) && (
        <div className="mx-auto max-w-6xl px-6 pt-4">
          {stale && session && (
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
      )}

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-6">
        {session ? (
          <fieldset disabled={disabled} className="min-w-0 space-y-6">
            <section>
              <h2 className="mb-3 text-sm font-medium text-signal-dim">チーム進行状況</h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {session.teams.map((team) => (
                  <TeamCard key={`${session.global.sessionId}:${team.teamId}`} team={team} session={session} />
                ))}
              </div>
            </section>
          </fieldset>
        ) : (
          <p className="rounded-lg border border-base-line bg-base-panel p-5 text-sm text-signal-dim">セッションの準備と切替後、ゲームの進行状況がここに表示されます。</p>
        )}
        <SessionManagementPanel />
        <ArDeviceManagementPanel />
        <HardwareConnectionPanel />
        {session && <ConnectionPanel connections={session.connections} />}
      </main>
    </div>
  );
}
