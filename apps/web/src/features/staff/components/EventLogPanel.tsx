import { GameEvent } from "@machikane/core";
import { Badge } from "@/components/ui/Badge";
import { EVENT_TONE, formatTime } from "@/lib/labels";

export function EventLogPanel({ events }: { events: GameEvent[] }) {
  return (
    <div className="rounded-lg border border-base-line bg-base-panel">
      <div className="flex items-center justify-between border-b border-base-line px-4 py-3">
        <h2 className="text-sm font-medium text-white">イベントログ</h2>
        <span className="text-xs text-signal-dim">直近{events.length}件</span>
      </div>
      <div className="max-h-72 overflow-y-auto px-4 py-3">
        {events.length === 0 ? (
          <p className="py-6 text-center text-xs text-signal-dim">まだイベントがありません</p>
        ) : (
          <ul className="space-y-2">
            {events.map((e) => (
              <li key={e.eventId} className="flex items-center gap-3 text-xs">
                <span className="w-16 shrink-0 font-mono text-signal-dim">{formatTime(e.timestamp)}</span>
                <Badge tone={EVENT_TONE[e.type]}>{e.type}</Badge>
                <span className="font-mono text-signal-dim">{e.teamId ?? "全体"}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
