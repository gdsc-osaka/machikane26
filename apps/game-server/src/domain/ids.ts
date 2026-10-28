export type TeamId = "A" | "B" | "C" | "D";

export const TEAM_IDS: readonly TeamId[] = ["A", "B", "C", "D"];

export function isTeamId(value: unknown): value is TeamId {
	return value === "A" || value === "B" || value === "C" || value === "D";
}

export function isId(value: unknown): value is string {
	return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}
