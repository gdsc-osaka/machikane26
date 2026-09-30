"use client";

import { useGameState } from "@/features/staff/hooks/useGameState";
import { PhaseBar } from "@/features/staff/components/PhaseBar";
import { TeamCard } from "@/features/staff/components/TeamCard";
import { ConnectionPanel } from "@/features/staff/components/ConnectionPanel";
import { EventLogPanel } from "@/features/staff/components/EventLogPanel";
import { ObservationPanel } from "@/features/staff/components/ObservationPanel";

export default function StaffPage() {
  const { session } = useGameState();

  if (!session) return null;

  return (
    <div className="min-h-screen bg-base-bg">
      <PhaseBar session={session} />

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-6">
        <section>
          <h2 className="mb-3 text-sm font-medium text-signal-dim">チーム進行状況</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {session.teams.map((t) => (
              <TeamCard key={t.teamId} team={t} session={session} />
            ))}
          </div>
        </section>

        <ObservationPanel session={session} />

        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ConnectionPanel connections={session.connections} />
          <EventLogPanel events={session.events} />
        </section>
      </main>
    </div>
  );
}
