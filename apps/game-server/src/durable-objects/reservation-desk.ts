import { DurableObject } from "cloudflare:workers";
import { sha256Hex } from "../auth/tokens";
import type { RuntimeEnv } from "../env";
import { assignTeam, slotAvailability, type AvailabilityState } from "../reservation/assign";
import {
	emptySlotRecord, newReservationId, newToken, reservationKey, slotKey, SLOT_KEY_PREFIX,
	teamFilled, toSlotView, type MemberRecord, type ReservationStatus, type SlotRecord, type TeamRecord,
} from "../reservation/records";
import { allSlots, findSlot, isExpired, isPastCutoff, slotsOfDay, type Difficulty } from "../reservation/timetable";

export interface BookInput {
	slotId: string;
	partySize: number;
	difficulty: Difficulty;
	nowMs: number;
	/** スタッフの代理予約だけが受付終了を越えられる。 */
	ignoreCutoff?: boolean;
	/**
	 * 予約する端末に残っていた控え。予約は端末ごとに期限内1件までで、その判定に使う。
	 * 期限内で受付前なら新しい予約と入れ替えてキャンセルし、受付済みなら予約を断る。
	 * 期限切れ・キャンセル済み・照合できない控えは無視する。ログインが無いので、
	 * 控えを送らなければ2件目も取れる。うっかりの二重予約を防ぐためのもの。
	 */
	replaces?: { reservationId: string; cancelToken: string };
}

export type BookResult =
	| {
		ok: true; reservationId: string; cancelToken: string; slotId: string;
		difficulty: Difficulty; partySize: number;
		/** 入れ替えでキャンセルした前の予約。入れ替えが無ければ付けない。 */
		replacedReservationId?: string;
	}
	| { ok: false; reason: "PARTY_SIZE" | "FULL" | "CLOSED" | "PAST" | "UNKNOWN_SLOT" | "CHECKED_IN" };

/**
 * 予約番号から枠を引くポインタ。`cancelled` はチームごと席を解放したあとに残す控えで、
 * 本人の照会に「キャンセル済み」と答えるためだけに使う。
 */
interface ReservationPointer {
	slotId: string;
	cancelled?: {
		partySize: number;
		difficulty: Difficulty;
		cancelTokenHash: string;
	};
}

export interface ReservationDetail {
	reservationId: string;
	slotId: string;
	partySize: number;
	difficulty: Difficulty;
	status: ReservationStatus;
	/** 枠の開始から10分を過ぎた。サーバーの時刻で判定し、端末の時計のずれに左右されない。 */
	expired: boolean;
}

/** 予約台から引いた1件の予約。枠のレコードごと持ち、書き換えてから put する。 */
interface FoundMember {
	slotId: string;
	record: SlotRecord;
	team: TeamRecord;
	index: number;
}

export interface SlotAvailability {
	slotId: string;
	day: string;
	startAtMs: number;
	state: AvailabilityState;
	remainingSeats: number;
}

export interface DayTeamView {
	seatIndex: number;
	difficulty: Difficulty;
	open: boolean;
	filled: number;
	members: { reservationId: string; partySize: number; status: ReservationStatus }[];
}

export interface DaySlotView {
	slotId: string;
	startAtMs: number;
	closed: boolean;
	teams: DayTeamView[];
}

/**
 * 会場の予約台。インスタンスは `desk` の1つだけで、DOの直列化によって枠確保の競合が
 * 起きない。ロックや楽観的並行制御を書かずに済ませるための構成。
 */
export class ReservationDesk extends DurableObject<RuntimeEnv> {
	/**
	 * 読み書きを直列化する。blockConcurrencyWhile は callback が例外を投げると
	 * Durable Object ごと終了・リセットするので（公式ドキュメント）、進行中の他の予約まで
	 * 巻き込まれないよう中で捕まえ、gate を抜けてから投げ直す。呼び出し側のHTTP層が
	 * 503 に変える。
	 */
	private async exclusive<T>(callback: () => Promise<T>): Promise<T> {
		type Outcome = { ok: true; value: T } | { ok: false; error: unknown };
		const outcome = await this.ctx.blockConcurrencyWhile<Outcome>(async () => {
			try {
				return { ok: true, value: await callback() };
			} catch (error) {
				return { ok: false, error };
			}
		});
		if (!outcome.ok) throw outcome.error;
		return outcome.value;
	}

	private async readSlot(slotId: string): Promise<SlotRecord> {
		return (await this.ctx.storage.get<SlotRecord>(slotKey(slotId))) ?? emptySlotRecord();
	}

	private async readPointer(reservationId: string): Promise<ReservationPointer | undefined> {
		return this.ctx.storage.get<ReservationPointer>(reservationKey(reservationId));
	}

	private async findMember(reservationId: string): Promise<FoundMember | null> {
		const pointer = await this.readPointer(reservationId);
		if (pointer === undefined) return null;
		const record = await this.readSlot(pointer.slotId);
		for (const team of record.teams) {
			const index = team.members.findIndex((member) => member.reservationId === reservationId);
			if (index !== -1) return { slotId: pointer.slotId, record, team, index };
		}
		return null;
	}

	/**
	 * 予約をキャンセル済みにし、書き込む内容を `writes` へ足す。最後の1人ならチームごと
	 * 席を解放する。本体のレコードはチーム解散とともに消えるので、本人へ「キャンセル済み」と
	 * 返せるだけの控えをポインタ側へ常に残す。枠とポインタは呼び出し側が1回のputで書く。
	 */
	private releaseMember(found: FoundMember, nowMs: number, writes: Record<string, unknown>): void {
		const member = found.team.members[found.index];
		member.status = "cancelled";
		member.updatedAt = nowMs;
		writes[reservationKey(member.reservationId)] = {
			slotId: found.slotId,
			cancelled: {
				partySize: member.partySize,
				difficulty: found.team.difficulty,
				cancelTokenHash: member.cancelTokenHash,
			},
		} satisfies ReservationPointer;
		if (teamFilled(found.team) === 0) {
			found.record.teams = found.record.teams.filter((team) => team.teamId !== found.team.teamId);
		}
		writes[slotKey(found.slotId)] = found.record;
	}

	/**
	 * 端末の控えが、まだ期限内の予約を指しているか。照合できない・キャンセル済み・
	 * 期限切れの控えは「無いもの」として null を返す。
	 */
	private async activeMember(
		reservationId: string, tokenHash: string, nowMs: number,
	): Promise<(FoundMember & { member: MemberRecord }) | null> {
		const found = await this.findMember(reservationId);
		if (found === null) return null;
		const member = found.team.members[found.index];
		if (member.cancelTokenHash !== tokenHash || member.status === "cancelled") return null;
		if (expiredAt(found.slotId, nowMs)) return null;
		return { ...found, member };
	}

	async book(input: BookInput): Promise<BookResult> {
		const slot = findSlot(input.slotId);
		if (slot === null) return { ok: false, reason: "UNKNOWN_SLOT" };
		if (input.ignoreCutoff !== true && isPastCutoff(slot, input.nowMs)) return { ok: false, reason: "PAST" };

		// ハッシュ計算は枠を読む前に済ませる。DOのinput gateが閉じるのはストレージ操作の
		// 最中だけなので、読みと書きの間に非ストレージのawaitを挟むとgateが開き、別の予約が
		// 割り込んで同じ席を取る。確保そのものも blockConcurrencyWhile で囲う。
		const cancelToken = newToken();
		const cancelTokenHash = await sha256Hex(cancelToken);
		const replaces = input.replaces;
		const replacesHash = replaces === undefined ? null : await sha256Hex(replaces.cancelToken);

		return this.exclusive(async (): Promise<BookResult> => {
			// 失敗で返るまでは何も書かない。入れ替えでも、新しい席が取れなければ前の予約は残る。
			const writes: Record<string, unknown> = {};
			const previous = replaces === undefined || replacesHash === null
				? null
				: await this.activeMember(replaces.reservationId, replacesHash, input.nowMs);
			if (previous?.member.status === "checked_in") {
				// 受付済みは本人の端末から取り消せない。期限が過ぎるまでは、この端末の1件として数える。
				return { ok: false, reason: "CHECKED_IN" };
			}
			const replacedReservationId = previous?.member.reservationId;

			// 同じ枠での入れ替えは、前の席を先に空けてから割り当てる。満席の枠でも
			// 自分の席を手放せば入り直せる。
			const record = previous !== null && previous.slotId === slot.slotId
				? previous.record
				: await this.readSlot(slot.slotId);
			if (previous !== null) this.releaseMember(previous, input.nowMs, writes);

			const decision = assignTeam(toSlotView(record), input.partySize, input.difficulty);
			if (decision.kind === "reject") return { ok: false, reason: decision.reason };

			let reservationId = newReservationId();
			while ((await this.ctx.storage.get(reservationKey(reservationId))) !== undefined) {
				reservationId = newReservationId();
			}
			const member = {
				reservationId,
				partySize: input.partySize,
				status: "booked" as const,
				cancelTokenHash,
				createdAt: input.nowMs,
				updatedAt: input.nowMs,
			};

			if (decision.kind === "join") {
				const team = record.teams.find((entry) => entry.seatIndex === decision.seatIndex);
				if (team === undefined) return { ok: false, reason: "FULL" };
				team.members.push(member);
			} else {
				record.teams.push({
					teamId: `${slot.slotId}-${decision.seatIndex}-${reservationId}`,
					seatIndex: decision.seatIndex,
					difficulty: input.difficulty,
					open: decision.open,
					members: [member],
				});
				record.teams.sort((left, right) => left.seatIndex - right.seatIndex);
			}

			writes[slotKey(slot.slotId)] = record;
			writes[reservationKey(reservationId)] = { slotId: slot.slotId } satisfies ReservationPointer;
			await this.ctx.storage.put(writes);
			return {
				ok: true, reservationId, cancelToken, slotId: slot.slotId,
				difficulty: input.difficulty, partySize: input.partySize,
				...(replacedReservationId === undefined ? {} : { replacedReservationId }),
			};
		});
	}

	async lookup(reservationId: string, cancelToken: string, nowMs: number): Promise<ReservationDetail | null> {
		const found = await this.findMember(reservationId);
		if (found === null) {
			// 最後の1人がキャンセルするとチームごと席を解放するため、本体のレコードは残らない。
			// 控えだけはポインタ側に残し、「キャンセル済み」を本人に返せるようにする。
			const pointer = await this.readPointer(reservationId);
			if (pointer === undefined || pointer.cancelled === undefined) return null;
			if (pointer.cancelled.cancelTokenHash !== (await sha256Hex(cancelToken))) return null;
			return {
				reservationId, slotId: pointer.slotId, partySize: pointer.cancelled.partySize,
				difficulty: pointer.cancelled.difficulty, status: "cancelled",
				expired: expiredAt(pointer.slotId, nowMs),
			};
		}
		const member = found.team.members[found.index];
		if (member.cancelTokenHash !== (await sha256Hex(cancelToken))) return null;
		return {
			reservationId, slotId: found.slotId, partySize: member.partySize,
			difficulty: found.team.difficulty, status: member.status,
			expired: expiredAt(found.slotId, nowMs),
		};
	}

	/** `cancelToken` が null のときはスタッフ操作として扱い、トークンを照合しない。 */
	async cancel(reservationId: string, cancelToken: string | null): Promise<boolean> {
		// book と同じ理由で、ハッシュ計算を読み書きの外に出す。
		const providedHash = cancelToken === null ? null : await sha256Hex(cancelToken);

		return this.exclusive(async () => {
			const found = await this.findMember(reservationId);
			if (found === null) return false;
			const member = found.team.members[found.index];
			if (providedHash !== null && member.cancelTokenHash !== providedHash) return false;
			if (member.status === "cancelled") return true;
			// 受付済みはチームが体験を始めている。本人の端末からは取り消せない。
			// 誤って受付したときのために、スタッフ操作だけは通す。
			if (member.status === "checked_in" && providedHash !== null) return false;

			const writes: Record<string, unknown> = {};
			this.releaseMember(found, Date.now(), writes);
			await this.ctx.storage.put(writes);
			return true;
		});
	}

	async checkIn(reservationId: string): Promise<boolean> {
		return this.exclusive(async () => {
			const found = await this.findMember(reservationId);
			if (found === null) return false;
			const member = found.team.members[found.index];
			if (member.status === "cancelled") return false;
			member.status = "checked_in";
			member.updatedAt = Date.now();
			await this.ctx.storage.put(slotKey(found.slotId), found.record);
			return true;
		});
	}

	async setSlotClosed(slotId: string, closed: boolean): Promise<boolean> {
		if (findSlot(slotId) === null) return false;
		return this.exclusive(async () => {
			const record = await this.readSlot(slotId);
			record.closed = closed;
			await this.ctx.storage.put(slotKey(slotId), record);
			return true;
		});
	}

	async availability(partySize: number, difficulty: Difficulty, nowMs: number): Promise<SlotAvailability[]> {
		const stored = await this.ctx.storage.list<SlotRecord>({ prefix: SLOT_KEY_PREFIX });
		return allSlots().map((slot) => {
			const record = stored.get(slotKey(slot.slotId));
			const result = slotAvailability(toSlotView(record), partySize, difficulty, isPastCutoff(slot, nowMs));
			return { slotId: slot.slotId, day: slot.day, startAtMs: slot.startAtMs, ...result };
		});
	}

	async day(day: string): Promise<DaySlotView[]> {
		const stored = await this.ctx.storage.list<SlotRecord>({ prefix: SLOT_KEY_PREFIX });
		return slotsOfDay(day).map((slot) => {
			const record = stored.get(slotKey(slot.slotId));
			return {
				slotId: slot.slotId,
				startAtMs: slot.startAtMs,
				closed: record?.closed ?? false,
				teams: (record?.teams ?? []).map((team) => ({
					seatIndex: team.seatIndex,
					difficulty: team.difficulty,
					open: team.open,
					filled: teamFilled(team),
					members: team.members.map((member) => ({
						reservationId: member.reservationId, partySize: member.partySize, status: member.status,
					})),
				})),
			};
		});
	}
}

/** 台帳に無い枠（タイムテーブルから消えた枠）は、もう来場できないので期限切れとみなす。 */
function expiredAt(slotId: string, nowMs: number): boolean {
	const slot = findSlot(slotId);
	return slot === null || isExpired(slot, nowMs);
}
