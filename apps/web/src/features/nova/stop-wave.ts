import type { NovaSnapshot } from "./model.ts";
import { stopWaveTime } from "../participant/stop-wave-clock.ts";

/** Shared monotonic epoch is comparable across same-origin Control / Output windows. */
export function novaServerNow(
  anchor: NovaSnapshot["serverClock"],
  browserTimeMs: number,
  wallTimeMs: number,
): number {
  return anchor && Number.isFinite(anchor.serverTimeMs) && Number.isFinite(anchor.browserTimeMs)
    ? anchor.serverTimeMs + browserTimeMs - anchor.browserTimeMs
    : wallTimeMs;
}

/** Projection is a silent Server-time lane, independent of speech AUTO and local MP4s. */
export function novaStopWaveSessionEligible(snapshot: NovaSnapshot | null, selectedSessionId: string | null) {
  return !!snapshot && !!selectedSessionId && snapshot.sessionId === selectedSessionId &&
    ((snapshot.phase === "FINAL_TRANSMISSION" && snapshot.sessionStatus !== "FINISHED") ||
      (snapshot.phase === "FINISHED" && !!snapshot.gameClearedAt));
}

export function novaStopWaveFrame(snapshot: NovaSnapshot | null, selectedSessionId: string | null, nowMs: number) {
  const eligible = novaStopWaveSessionEligible(snapshot, selectedSessionId);
  const time = stopWaveTime(snapshot?.stopWaveEffectStartedAt ?? null, snapshot?.stopWaveEffectEndsAt ?? null, nowMs);
  const scheduled = eligible && snapshot?.stopWaveEffectStarted && time.phase !== "invalid";
  return {
    preload: !!eligible && time.phase !== "ended",
    visible: !!scheduled && time.phase === "playing",
    key: scheduled && snapshot ? `${snapshot.sessionId}:${snapshot.stopWaveEffectStartedAt}:${snapshot.stopWaveEffectEndsAt}` : null,
    phase: time.phase,
    elapsed: time.elapsed,
  };
}
