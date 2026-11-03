import type { Phase } from "@machikane26/ts-contracts";
import { NOVA_CUE_IDS, type NovaCueId, type NovaRun, type NovaRunEntry, type NovaServerRewind } from "./model.ts";

const PHASES: readonly Phase[] = ["OBSERVATION", "ANALYSIS", "INTERFERENCE", "FINAL_TRANSMISSION", "FINISHED"];
const isPhase = (value: unknown): value is Phase => PHASES.includes(value as Phase);

const STORAGE_KEY_PREFIX = "machikane26:nova:run:v1:";
const ACTIVE_SESSION_KEY = "machikane26:nova:active-session:v1";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function getBrowserStorage(customStorage?: StorageLike): StorageLike | null {
  if (customStorage) return customStorage;
  if (typeof window !== "undefined" && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function createNewNovaRun(params: {
  sessionId: string;
  manifestVersion: string;
  uuid?: string;
}): NovaRun {
  const suffix = params.uuid ?? (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : String(Date.now()));
  return {
    formatVersion: 1,
    runId: `${params.sessionId}:${suffix}`,
    sessionId: params.sessionId,
    manifestVersion: params.manifestVersion,
    revision: 1,
    selectedCueId: "Q01_INTRO",
    localShowStartedAt: null,
    entries: [],
  };
}

export function saveNovaRun(
  run: NovaRun,
  customStorage?: StorageLike
): { ok: true } | { ok: false; error: string } {
  const storage = getBrowserStorage(customStorage);
  if (!storage) {
    return { ok: false, error: "localStorage が利用できません。" };
  }
  try {
    const sanitized: NovaRun = {
      formatVersion: 1,
      runId: run.runId,
      sessionId: run.sessionId,
      manifestVersion: run.manifestVersion,
      revision: run.revision,
      selectedCueId: run.selectedCueId,
      localShowStartedAt: run.localShowStartedAt,
      entries: run.entries.map((e) => ({
        cueId: e.cueId,
        playbackId: e.playbackId,
        status: e.status,
        cause: e.cause,
        startedAt: e.startedAt,
        endedAt: e.endedAt,
        ...(typeof e.lastPositionSec === "number" ? { lastPositionSec: Math.round(e.lastPositionSec * 10) / 10 } : {}),
        ...(typeof e.note === "string" ? { note: e.note } : {}),
      })),
      ...(run.lastServerPhase ? { lastServerPhase: run.lastServerPhase } : {}),
      ...(run.serverRewinds?.length ? { serverRewinds: run.serverRewinds } : {}),
    };
    storage.setItem(`${STORAGE_KEY_PREFIX}${run.sessionId}`, JSON.stringify(sanitized));
    storage.setItem(ACTIVE_SESSION_KEY, run.sessionId);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "localStorage への保存に失敗しました。",
    };
  }
}

export function loadNovaRunForSession(
  sessionId: string,
  customStorage?: StorageLike
): NovaRun | null {
  const storage = getBrowserStorage(customStorage);
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${STORAGE_KEY_PREFIX}${sessionId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NovaRun>;
    if (
      parsed.formatVersion !== 1 ||
      typeof parsed.runId !== "string" ||
      parsed.sessionId !== sessionId ||
      typeof parsed.manifestVersion !== "string" ||
      typeof parsed.revision !== "number" ||
      !Array.isArray(parsed.entries)
    ) {
      return null;
    }
    const validEntries: NovaRunEntry[] = parsed.entries.filter(
      (e): e is NovaRunEntry =>
        Boolean(e) &&
        typeof e.cueId === "string" &&
        NOVA_CUE_IDS.includes(e.cueId as NovaCueId) &&
        typeof e.playbackId === "string" &&
        typeof e.status === "string"
    );
    return {
      formatVersion: 1,
      runId: parsed.runId,
      sessionId: parsed.sessionId,
      manifestVersion: parsed.manifestVersion,
      revision: parsed.revision,
      selectedCueId:
        typeof parsed.selectedCueId === "string" && NOVA_CUE_IDS.includes(parsed.selectedCueId as NovaCueId)
          ? (parsed.selectedCueId as NovaCueId)
          : null,
      localShowStartedAt: typeof parsed.localShowStartedAt === "number" ? parsed.localShowStartedAt : null,
      entries: validEntries,
      ...(isPhase(parsed.lastServerPhase) ? { lastServerPhase: parsed.lastServerPhase } : {}),
      ...(Array.isArray(parsed.serverRewinds) ? {
        serverRewinds: parsed.serverRewinds.filter((r): r is NovaServerRewind =>
          Boolean(r) && isPhase(r.fromPhase) && isPhase(r.toPhase) && typeof r.at === "number"),
      } : {}),
    };
  } catch {
    return null;
  }
}

export function loadLastActiveSessionId(customStorage?: StorageLike): string | null {
  const storage = getBrowserStorage(customStorage);
  if (!storage) return null;
  try {
    return storage.getItem(ACTIVE_SESSION_KEY);
  } catch {
    return null;
  }
}

/**
 * 再読み込み時に RESERVED または STARTED のまま残っている未確定entryを検出する（T12）。
 * 自動で先頭から再演せず、RECOVERY状態に入れてスタッフ判断を仰ぐ。
 */
export function findUnfinishedEntryOnReload(run: NovaRun): NovaRunEntry | null {
  for (let i = run.entries.length - 1; i >= 0; i--) {
    const entry = run.entries[i];
    if (entry.status === "RESERVED" || entry.status === "STARTED") {
      return entry;
    }
  }
  return null;
}

export function exportRunHistoryJson(run: NovaRun): string {
  return JSON.stringify(run, null, 2);
}
