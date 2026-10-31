/** The source film is 15s. Server times remain authoritative: never stretch it. */
export function stopWaveTime(startedAt: string | null, endsAt: string | null, now: number) {
  const start = startedAt ? Date.parse(startedAt) : NaN;
  const end = endsAt ? Date.parse(endsAt) : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return { phase: "invalid" as const, elapsed: 0 };
  if (now < start) return { phase: "waiting" as const, elapsed: 0 };
  if (now >= end) return { phase: "ended" as const, elapsed: Math.min(end - start, 15000) };
  return { phase: "playing" as const, elapsed: Math.min(now - start, 15000) };
}
