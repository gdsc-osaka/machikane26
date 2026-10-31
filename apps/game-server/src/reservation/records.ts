// DO storage に入れるレコードと、その導出値。
import type { SlotView, TeamView } from "./assign";
import type { Difficulty } from "./timetable";

export type ReservationStatus = "booked" | "checked_in" | "cancelled";

export interface MemberRecord {
	reservationId: string;
	partySize: number;
	status: ReservationStatus;
	/** sha256Hexのハッシュのみを保存し、生のトークンは残さない。 */
	cancelTokenHash: string;
	createdAt: number;
	updatedAt: number;
}

export interface TeamRecord {
	teamId: string;
	seatIndex: number;
	difficulty: Difficulty;
	open: boolean;
	members: MemberRecord[];
}

export interface SlotRecord {
	closed: boolean;
	teams: TeamRecord[];
}

export const SLOT_KEY_PREFIX = "slot:";
export const RESERVATION_KEY_PREFIX = "res:";

export function slotKey(slotId: string): string {
	return `${SLOT_KEY_PREFIX}${slotId}`;
}

export function reservationKey(reservationId: string): string {
	return `${RESERVATION_KEY_PREFIX}${reservationId}`;
}

export function emptySlotRecord(): SlotRecord {
	return { closed: false, teams: [] };
}

/** キャンセル済みを除いた現在人数。チーム側に人数を二重に持たない。 */
export function teamFilled(team: TeamRecord): number {
	return team.members.reduce((total, member) => (member.status === "cancelled" ? total : total + member.partySize), 0);
}

export function toTeamView(team: TeamRecord): TeamView {
	return { seatIndex: team.seatIndex, difficulty: team.difficulty, open: team.open, filled: teamFilled(team) };
}

export function toSlotView(record: SlotRecord | undefined): SlotView {
	if (record === undefined) return { closed: false, teams: [] };
	return { closed: record.closed, teams: record.teams.map(toTeamView) };
}

// 読み上げと手入力に耐えるよう、0/O・1/I/l のような紛らわしい文字を外す。
const ID_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const ID_LENGTH = 6;

export function newReservationId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
	let id = "";
	for (const byte of bytes) id += ID_ALPHABET[byte % ID_ALPHABET.length];
	return id;
}

/** 予約番号から推測できない、キャンセル用の秘密値。 */
export function newToken(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
