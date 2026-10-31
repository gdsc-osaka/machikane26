// 枠内のチーム編成を決める純関数。I/Oを持たないので単体でテストできる。
// 仕様: docs/superpowers/specs/2026-10-31-reservation-design.md

import { MERGE_MAX_PARTY, TEAM_CAPACITY, TEAM_SEATS, type Difficulty } from "./timetable";

export interface TeamView {
	readonly seatIndex: number;
	readonly difficulty: Difficulty;
	/** true = 相席を受け入れる(3名以下の予約で作られたチーム) */
	readonly open: boolean;
	/** キャンセル済みを除いた現在人数 */
	readonly filled: number;
}

export interface SlotView {
	readonly closed: boolean;
	readonly teams: readonly TeamView[];
}

export type RejectReason = "PARTY_SIZE" | "FULL" | "CLOSED";

export type AssignResult =
	| { readonly kind: "join"; readonly seatIndex: number }
	| { readonly kind: "create"; readonly seatIndex: number; readonly open: boolean }
	| { readonly kind: "reject"; readonly reason: RejectReason };

function isValidPartySize(partySize: number): boolean {
	return Number.isInteger(partySize) && partySize >= 1 && partySize <= TEAM_CAPACITY;
}

function freeSeatIndex(slot: SlotView): number | null {
	const taken = new Set(slot.teams.map((team) => team.seatIndex));
	for (let index = 0; index < TEAM_SEATS; index += 1) {
		if (!taken.has(index)) return index;
	}
	return null;
}

/**
 * 合流先をbest-fitで選ぶ。入れる中で残席が最も少ないチームへ寄せることで席が詰まり、
 * 空きチーム席が温存される。「不人気な時間帯は4人程度にまとまる」はこの挙動の帰結で、
 * 別ルールは持たない。
 */
function bestFitTeam(slot: SlotView, partySize: number, difficulty: Difficulty): TeamView | null {
	let best: TeamView | null = null;
	for (const team of slot.teams) {
		if (!team.open || team.difficulty !== difficulty) continue;
		const room = TEAM_CAPACITY - team.filled;
		if (room < partySize) continue;
		if (best === null || room < TEAM_CAPACITY - best.filled) best = team;
	}
	return best;
}

export function assignTeam(slot: SlotView, partySize: number, difficulty: Difficulty): AssignResult {
	if (slot.closed) return { kind: "reject", reason: "CLOSED" };
	if (!isValidPartySize(partySize)) return { kind: "reject", reason: "PARTY_SIZE" };

	if (partySize <= MERGE_MAX_PARTY) {
		const joinable = bestFitTeam(slot, partySize, difficulty);
		if (joinable !== null) return { kind: "join", seatIndex: joinable.seatIndex };
	}

	const seatIndex = freeSeatIndex(slot);
	if (seatIndex === null) return { kind: "reject", reason: "FULL" };
	return { kind: "create", seatIndex, open: partySize <= MERGE_MAX_PARTY };
}

export type AvailabilityState = "open" | "few" | "full" | "closed" | "past";

export interface Availability {
	readonly state: AvailabilityState;
	/** その条件で今から受け入れられる人数の上限。枠全体の物理的な空席数ではない。 */
	readonly remainingSeats: number;
}

export function slotAvailability(
	slot: SlotView, partySize: number, difficulty: Difficulty, past: boolean,
): Availability {
	if (past) return { state: "past", remainingSeats: 0 };
	if (slot.closed) return { state: "closed", remainingSeats: 0 };

	const result = assignTeam(slot, partySize, difficulty);
	if (result.kind === "reject") return { state: "full", remainingSeats: 0 };

	// 空きチーム席が残っているかで判断する。3名以下は空き席があっても先に合流するので、
	// 「合流で決まったこと」自体は枠が埋まりかけている印にはならない。
	if (freeSeatIndex(slot) !== null) return { state: "open", remainingSeats: TEAM_CAPACITY };

	// 空きチーム席が無く、合流でしか入れない。次の予約で埋まりうることを示す。
	const joined = result.kind === "join"
		? slot.teams.find((team) => team.seatIndex === result.seatIndex)
		: undefined;
	return { state: "few", remainingSeats: joined === undefined ? 0 : TEAM_CAPACITY - joined.filled };
}
