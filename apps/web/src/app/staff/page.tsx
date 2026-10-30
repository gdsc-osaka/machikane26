"use client";

import { useGameState } from "@/features/staff/hooks/useGameState";
import { PhaseBar } from "@/features/staff/components/PhaseBar";
import { TeamCard } from "@/features/staff/components/TeamCard";
import { ConnectionPanel } from "@/features/staff/components/ConnectionPanel";
import { isMock } from "@/lib/api";
import { WaitingForState } from "@/features/staff/components/WaitingForState";

export default function StaffPage() {
  const { session, stale } = useGameState();

  if (!session) return <WaitingForState />;

  return (
    <div className="min-h-screen bg-base-bg">
      <PhaseBar session={session} stale={stale} />

      {/* いま見ている表示が本物かモックか、生きているか死んでいるかを明示する */}
      {(stale || isMock) && (
        <div className="mx-auto max-w-6xl px-6 pt-4">
          {stale && (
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
        <section>
          <h2 className="mb-3 text-sm font-medium text-signal-dim">チーム進行状況</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {session.teams.map((t) => (
              <TeamCard key={t.teamId} team={t} session={session} />
            ))}
          </div>
        </section>

        <ConnectionPanel connections={session.connections} />
      </main>
    </div>
  );
}
