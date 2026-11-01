// 予約枠の固定タイムテーブル。開催日・時間帯は運用で決まった値で、DBには持たない。
// 時刻はJST(UTC+9、サマータイム無し)の壁時計として定義し、比較はUTCエポックへ直してから行う。

export type Difficulty = "EASY" | "NORMAL" | "HARD";

export const DIFFICULTIES: readonly Difficulty[] = ["EASY", "NORMAL", "HARD"];

export function isDifficulty(value: unknown): value is Difficulty {
	return typeof value === "string" && (DIFFICULTIES as readonly string[]).includes(value);
}

/** 1枠あたりの同時進行チーム数。 */
export const TEAM_SEATS = 4;
/** 1チームの最大人数。 */
export const TEAM_CAPACITY = 6;
/** これ以下の人数の予約だけが既存チームへ合流できる。 */
export const MERGE_MAX_PARTY = 3;

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const CUTOFF_MS = 5 * 60 * 1000;
/** 予約が有効なまま扱われるのは、枠の開始からこの時間まで。遅れて来た組を受け入れる余裕。 */
export const EXPIRY_GRACE_MS = 10 * 60 * 1000;
const SLOT_INTERVAL_MINUTES = 30;
const FIRST_SLOT_MINUTES = 10 * 60;
const LAST_SLOT_MINUTES = 17 * 60 + 30;

/** [年, 月(1-12), 日] */
const DAYS: readonly (readonly [number, number, number])[] = [
	[2026, 11, 1],
	[2026, 11, 2],
	[2026, 11, 3],
];

export interface Slot {
	readonly slotId: string;
	/** `YYYY-MM-DD` */
	readonly day: string;
	/** 枠の開始時刻(UTCエポックミリ秒) */
	readonly startAtMs: number;
}

function pad(value: number, length: number): string {
	return String(value).padStart(length, "0");
}

function buildSlots(): Slot[] {
	const slots: Slot[] = [];
	for (const [year, month, date] of DAYS) {
		for (let minutes = FIRST_SLOT_MINUTES; minutes <= LAST_SLOT_MINUTES; minutes += SLOT_INTERVAL_MINUTES) {
			const hour = Math.floor(minutes / 60);
			const minute = minutes % 60;
			slots.push({
				slotId: `${year}${pad(month, 2)}${pad(date, 2)}-${pad(hour, 2)}${pad(minute, 2)}`,
				day: `${year}-${pad(month, 2)}-${pad(date, 2)}`,
				startAtMs: Date.UTC(year, month - 1, date, hour, minute) - JST_OFFSET_MS,
			});
		}
	}
	return slots;
}

const SLOTS: readonly Slot[] = buildSlots();
const BY_ID = new Map(SLOTS.map((slot) => [slot.slotId, slot]));

export function allSlots(): Slot[] {
	return [...SLOTS];
}

/** 開催日を時系列で返す。画面側で日付を二重に持たないための正本。 */
export function eventDays(): string[] {
	return [...new Set(SLOTS.map((slot) => slot.day))];
}

export function findSlot(slotId: unknown): Slot | null {
	if (typeof slotId !== "string") return null;
	return BY_ID.get(slotId) ?? null;
}

/** その日に属する枠を時刻順で返す。`day` は `YYYY-MM-DD`。 */
export function slotsOfDay(day: string): Slot[] {
	return SLOTS.filter((slot) => slot.day === day);
}

/** 受付終了。枠の開始5分前を過ぎていれば true。 */
export function isPastCutoff(slot: Slot, nowMs: number): boolean {
	return nowMs >= slot.startAtMs - CUTOFF_MS;
}

/**
 * 予約の期限切れ。枠の開始から10分を過ぎていれば true。
 * 期限内の予約は端末ごとに1件までで、期限切れになれば次の予約の妨げにならない。
 */
export function isExpired(slot: Slot, nowMs: number): boolean {
	return nowMs >= slot.startAtMs + EXPIRY_GRACE_MS;
}
