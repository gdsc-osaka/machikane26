import type { TeamId } from "@machikane26/ts-contracts";

export const AFTER_STORY_ACCESS_PATH = "/api/auth/participant/after-story";

export type AfterStoryAccess =
  | { status: "allowed"; availableUntil: string }
  | { status: "not-cleared"; teamId: TeamId }
  | { status: "unregistered" | "expired" | "unavailable" };

export async function readAfterStoryAccess(signal: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<AfterStoryAccess> {
  try {
    const response = await fetchImpl(AFTER_STORY_ACCESS_PATH, { credentials: "same-origin", cache: "no-store", signal });
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null) return { status: "unavailable" };
    const value = body as Record<string, unknown>;
    if (response.ok && typeof value.afterStoryAvailableUntil === "string" && Number.isFinite(Date.parse(value.afterStoryAvailableUntil))) {
      return { status: "allowed", availableUntil: value.afterStoryAvailableUntil };
    }
    if (response.status === 401) return { status: value.error === "EXPIRED" ? "expired" : "unregistered" };
    if (response.status === 403 && value.error === "NOT_CLEARED" && typeof value.teamId === "string" && /^[A-D]$/.test(value.teamId)) {
      return { status: "not-cleared", teamId: value.teamId as TeamId };
    }
  } catch { /* Network failures must never expose the story. */ }
  return { status: "unavailable" };
}
