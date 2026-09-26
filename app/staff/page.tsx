"use client";

import { useGameState } from "@/lib/useGameState";
import { PhaseBar } from "@/components/PhaseBar";
import { TeamCard } from "@/components/TeamCard";
import { ConnectionPanel } from "@/components/ConnectionPanel";
import { EventLogPanel } from "@/components/EventLogPanel";
import { ObservationPanel } from "@/components/ObservationPanel";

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
