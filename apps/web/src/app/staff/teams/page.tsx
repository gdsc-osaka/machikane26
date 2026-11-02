"use client";

import { useGameState } from "@/features/staff/hooks/useGameState";
import { PhaseBar } from "@/features/staff/components/PhaseBar";
import { StaffNotices } from "@/features/staff/components/StaffNotices";
import { TeamCard } from "@/features/staff/components/TeamCard";
import { ParticipantRescuePanel } from "@/features/staff/components/ParticipantRescuePanel";
import { isMock } from "@/lib/api";
import { useStaffSession } from "@/features/staff/session-management/StaffSessionProvider";

/**
 * 4チームの進行状況と、チームごとの代理入力・救済操作。
 *
 * 進行の合図は「進行」(/staff/cue) にある。当日は進行担当と復旧担当が別の端末を
 * 持つので、合図を出す画面とチームを見る画面を分けてある。
 */
export default function StaffTeamsPage() {
  const { session, stale } = useGameState();
  const { management, fresh, busy } = useStaffSession();
  const disabled = stale || (!isMock && (!fresh || busy
    || management?.currentSession?.status !== "ACTIVE"
    || management.currentSession.phase === "FINISHED"));

  return (
    <div className="min-h-screen bg-base-bg">
      {session && <PhaseBar key={session.global.sessionId} session={session} />}
      <StaffNotices stale={stale} hasSession={session !== null} />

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
          <p className="rounded-lg border border-base-line bg-base-panel p-5 text-sm text-signal-dim">
            セッションの準備と切替が済むと、チームの進行状況がここに表示されます。準備は「準備」から行います。
          </p>
        )}
        {/* 進行中だけでなく開始前にも使うので、進行中だけ押せる上の操作（fieldset）の外に置く */}
        <ParticipantRescuePanel fallbackSessionId={session?.global.sessionId ?? null} />
      </main>
    </div>
  );
}
