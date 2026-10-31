# 予約システム Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 来場者が時間枠と難易度を選んで予約でき、スタッフが当日の枠・チーム構成を画面で運用できるようにする。

**Architecture:** 予約の状態は単一の Durable Object `ReservationDesk`（インスタンス名 `desk`）に集約し、DO の直列化で枠確保の競合を解消する。編成とタイムテーブルは I/O を持たない純関数に切り出し、Node の test runner で単体テストする。HTTP は `/api/reserve/` 配下の 1 モジュールにまとめ、`cloudflare/router.ts` の述語 1 つで game-server へ振り分ける。画面は `/staff` と同じクライアントコンポーネントにして、本番のアセット配信設定を変更しない。

**Tech Stack:** TypeScript, Cloudflare Workers, Durable Objects (key-value storage), Next.js App Router (client components), Node 22 test runner（`.cjs` から `.ts` を `tests/register-typescript.cjs` 経由で読む）

**Spec:** `docs/superpowers/specs/2026-10-31-reservation-design.md`

## Global Constraints

- 開催日は `2026-11-01`, `2026-11-02`, `2026-11-03` の 3 日。
- 枠は 10:00 開始〜17:30 開始、30 分刻み、1 日 16 枠、全 48 枠。昼休憩は設けない。
- 時刻はすべて JST の壁時計として定義し、比較は UTC エポックミリ秒に直してから行う。`Date` のローカルタイムゾーン依存 API を使わない。JST は UTC+9 固定（サマータイム無し）。
- `slotId` は `YYYYMMDD-HHMM` 形式（例 `20261101-1030`）。
- 難易度は `EASY` / `NORMAL` / `HARD` の 3 種のみ。
- 1 枠のチーム席は 4、1 チームの最大人数は 6、相席が成立するのは 3 名以下の予約のみ。
- 受付終了は枠の開始時刻の 5 分前。スタッフの代理予約はこの制限を受けない。
- 個人情報（氏名・連絡先）を取得・保存しない。
- 予約 API は参加者 Cookie を読まないし発行もしない。完了画面からゲーム側画面へリンクしない。
- 永続化は `ctx.storage` の key-value API のみ。`storage.sql` を使わない。
- HTTP 応答は必ず `Cache-Control: no-store`（既存の `src/http/common.ts` の `json()` がこれを付ける）。
- テストは `apps/game-server/tests/` に `*.test.cjs` として置き、`npm test --workspace machikane26-game-server` で走る。
- game-server 側のコードはタブインデント。既存ファイルの書式に合わせる。

---

### Task 1: タイムテーブルの定数と純関数

**Files:**
- Create: `apps/game-server/src/reservation/timetable.ts`
- Test: `apps/game-server/tests/reservation-timetable.test.cjs`

**Interfaces:**
- Consumes: なし
- Produces:
  - `type Difficulty = "EASY" | "NORMAL" | "HARD"`
  - `const DIFFICULTIES: readonly Difficulty[]`
  - `function isDifficulty(value: unknown): value is Difficulty`
  - `interface Slot { slotId: string; day: string; startAtMs: number }`
  - `function allSlots(): Slot[]`
  - `function findSlot(slotId: unknown): Slot | null`
  - `function slotsOfDay(day: string): Slot[]`
  - `function isPastCutoff(slot: Slot, nowMs: number): boolean`
  - `const TEAM_SEATS = 4`, `const TEAM_CAPACITY = 6`, `const MERGE_MAX_PARTY = 3`

- [ ] **Step 1: Write the failing test**

Create `apps/game-server/tests/reservation-timetable.test.cjs`:

```js
const assert = require("node:assert/strict");
const test = require("node:test");
const {
	allSlots, findSlot, isPastCutoff, isDifficulty, TEAM_SEATS, TEAM_CAPACITY, MERGE_MAX_PARTY,
} = require("../src/reservation/timetable.ts");

test("48 slots over three days, 16 per day", () => {
	const slots = allSlots();
	assert.equal(slots.length, 48);
	assert.equal(slots.filter((slot) => slot.day === "2026-11-01").length, 16);
	assert.equal(slots[0].slotId, "20261101-1000");
	assert.equal(slots[15].slotId, "20261101-1730");
	assert.equal(slots[47].slotId, "20261103-1730");
});

test("slot start times are JST wall clock", () => {
	// 2026-11-01 10:00 JST === 2026-11-01 01:00 UTC
	assert.equal(findSlot("20261101-1000").startAtMs, Date.UTC(2026, 10, 1, 1, 0));
	assert.equal(findSlot("20261103-1730").startAtMs, Date.UTC(2026, 10, 3, 8, 30));
});

test("findSlot rejects unknown or malformed ids", () => {
	assert.equal(findSlot("20261101-1015"), null);
	assert.equal(findSlot("20261104-1000"), null);
	assert.equal(findSlot("20261101-0930"), null);
	assert.equal(findSlot("nonsense"), null);
	assert.equal(findSlot(""), null);
	assert.equal(findSlot(null), null);
});

test("the cutoff is five minutes before the start", () => {
	const slot = findSlot("20261101-1000");
	const start = slot.startAtMs;
	assert.equal(isPastCutoff(slot, start - 6 * 60_000), false);
	assert.equal(isPastCutoff(slot, start - 5 * 60_000), true);
	assert.equal(isPastCutoff(slot, start), true);
});

test("difficulty guard accepts only the three values", () => {
	assert.equal(isDifficulty("EASY"), true);
	assert.equal(isDifficulty("HARD"), true);
	assert.equal(isDifficulty("easy"), false);
	assert.equal(isDifficulty(null), false);
});

test("capacity constants", () => {
	assert.deepEqual([TEAM_SEATS, TEAM_CAPACITY, MERGE_MAX_PARTY], [4, 6, 3]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --require ./apps/game-server/tests/register-typescript.cjs --test apps/game-server/tests/reservation-timetable.test.cjs`

Expected: FAIL — `Cannot find module '../src/reservation/timetable.ts'`

- [ ] **Step 3: Write minimal implementation**

Create `apps/game-server/src/reservation/timetable.ts`:

```ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --require ./apps/game-server/tests/register-typescript.cjs --test apps/game-server/tests/reservation-timetable.test.cjs`

Expected: PASS（6 tests）

- [ ] **Step 5: Commit**

```bash
git add apps/game-server/src/reservation/timetable.ts apps/game-server/tests/reservation-timetable.test.cjs
git commit -m "予約枠のタイムテーブル定数と判定関数を追加"
```

---

### Task 2: 編成アルゴリズムと空き状況の純関数

**Files:**
- Create: `apps/game-server/src/reservation/assign.ts`
- Test: `apps/game-server/tests/reservation-assign.test.cjs`

**Interfaces:**
- Consumes: Task 1 の `Difficulty`, `TEAM_SEATS`, `TEAM_CAPACITY`, `MERGE_MAX_PARTY`
- Produces:
  - `interface TeamView { seatIndex: number; difficulty: Difficulty; open: boolean; filled: number }`
  - `interface SlotView { closed: boolean; teams: readonly TeamView[] }`
  - `type RejectReason = "PARTY_SIZE" | "FULL" | "CLOSED"`
  - `type AssignResult = { kind: "join"; seatIndex: number } | { kind: "create"; seatIndex: number; open: boolean } | { kind: "reject"; reason: RejectReason }`
  - `function assignTeam(slot: SlotView, partySize: number, difficulty: Difficulty): AssignResult`
  - `type AvailabilityState = "open" | "few" | "full" | "closed" | "past"`
  - `interface Availability { state: AvailabilityState; remainingSeats: number }`
  - `function slotAvailability(slot: SlotView, partySize: number, difficulty: Difficulty, past: boolean): Availability`

- [ ] **Step 1: Write the failing test**

Create `apps/game-server/tests/reservation-assign.test.cjs`:

```js
const assert = require("node:assert/strict");
const test = require("node:test");
const { assignTeam, slotAvailability } = require("../src/reservation/assign.ts");

function team(seatIndex, difficulty, filled, open = true) {
	return { seatIndex, difficulty, open, filled };
}
function slot(teams, closed = false) {
	return { closed, teams };
}

test("a party of four or more takes a fresh, closed team seat", () => {
	assert.deepEqual(assignTeam(slot([]), 4, "EASY"), { kind: "create", seatIndex: 0, open: false });
});

test("a party of three or fewer opens a mergeable team when none exists", () => {
	assert.deepEqual(assignTeam(slot([]), 2, "NORMAL"), { kind: "create", seatIndex: 0, open: true });
});

test("a small party joins the same difficulty with the least room left (best-fit)", () => {
	const current = slot([team(0, "EASY", 1), team(1, "EASY", 4), team(2, "EASY", 2)]);
	// 残席は 5 / 2 / 4。2人が入れる中で最も残席の少ない seat 1 を選ぶ。
	assert.deepEqual(assignTeam(current, 2, "EASY"), { kind: "join", seatIndex: 1 });
});

test("a small party does not join a different difficulty", () => {
	const current = slot([team(0, "HARD", 1)]);
	assert.deepEqual(assignTeam(current, 2, "EASY"), { kind: "create", seatIndex: 1, open: true });
});

test("a small party does not join a team created by a large party", () => {
	const current = slot([team(0, "EASY", 4, false)]);
	assert.deepEqual(assignTeam(current, 2, "EASY"), { kind: "create", seatIndex: 1, open: true });
});

test("a small party does not overflow a team past six", () => {
	const current = slot([team(0, "EASY", 5)]);
	assert.deepEqual(assignTeam(current, 2, "EASY"), { kind: "create", seatIndex: 1, open: true });
	assert.deepEqual(assignTeam(current, 1, "EASY"), { kind: "join", seatIndex: 0 });
});

test("a new team fills the lowest free seat index", () => {
	const current = slot([team(0, "EASY", 6), team(2, "HARD", 6)]);
	assert.deepEqual(assignTeam(current, 4, "NORMAL"), { kind: "create", seatIndex: 1, open: false });
});

test("rejects when all four seats are taken and no merge is possible", () => {
	const full = slot([team(0, "EASY", 6), team(1, "EASY", 6), team(2, "HARD", 6), team(3, "NORMAL", 6)]);
	assert.deepEqual(assignTeam(full, 2, "EASY"), { kind: "reject", reason: "FULL" });
	assert.deepEqual(assignTeam(full, 5, "EASY"), { kind: "reject", reason: "FULL" });
});

test("merging still works when every seat is taken", () => {
	const current = slot([team(0, "EASY", 2), team(1, "EASY", 6), team(2, "HARD", 6), team(3, "NORMAL", 6)]);
	assert.deepEqual(assignTeam(current, 3, "EASY"), { kind: "join", seatIndex: 0 });
	assert.deepEqual(assignTeam(current, 4, "EASY"), { kind: "reject", reason: "FULL" });
});

test("rejects party sizes outside one to six", () => {
	assert.deepEqual(assignTeam(slot([]), 0, "EASY"), { kind: "reject", reason: "PARTY_SIZE" });
	assert.deepEqual(assignTeam(slot([]), 7, "EASY"), { kind: "reject", reason: "PARTY_SIZE" });
	assert.deepEqual(assignTeam(slot([]), 2.5, "EASY"), { kind: "reject", reason: "PARTY_SIZE" });
});

test("rejects a closed slot before anything else", () => {
	assert.deepEqual(assignTeam(slot([], true), 2, "EASY"), { kind: "reject", reason: "CLOSED" });
});

test("availability reports open with a free seat", () => {
	assert.deepEqual(slotAvailability(slot([]), 2, "EASY", false), { state: "open", remainingSeats: 6 });
});

test("availability reports few when only a merge is possible", () => {
	const current = slot([team(0, "EASY", 2), team(1, "EASY", 6), team(2, "HARD", 6), team(3, "NORMAL", 6)]);
	assert.deepEqual(slotAvailability(current, 2, "EASY", false), { state: "few", remainingSeats: 4 });
});

test("availability reports full, closed and past", () => {
	const full = slot([team(0, "EASY", 6), team(1, "EASY", 6), team(2, "HARD", 6), team(3, "NORMAL", 6)]);
	assert.deepEqual(slotAvailability(full, 2, "EASY", false), { state: "full", remainingSeats: 0 });
	assert.deepEqual(slotAvailability(slot([], true), 2, "EASY", false), { state: "closed", remainingSeats: 0 });
	assert.deepEqual(slotAvailability(slot([]), 2, "EASY", true), { state: "past", remainingSeats: 0 });
});

test("past takes precedence over closed", () => {
	assert.equal(slotAvailability(slot([], true), 2, "EASY", true).state, "past");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --require ./apps/game-server/tests/register-typescript.cjs --test apps/game-server/tests/reservation-assign.test.cjs`

Expected: FAIL — `Cannot find module '../src/reservation/assign.ts'`

- [ ] **Step 3: Write minimal implementation**

Create `apps/game-server/src/reservation/assign.ts`:

```ts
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
	if (result.kind === "create") return { state: "open", remainingSeats: TEAM_CAPACITY };

	// 空きチーム席が無く、合流でしか入れない状態。次の予約で埋まりうることを示す。
	const joined = slot.teams.find((team) => team.seatIndex === result.seatIndex);
	return { state: "few", remainingSeats: joined === undefined ? 0 : TEAM_CAPACITY - joined.filled };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --require ./apps/game-server/tests/register-typescript.cjs --test apps/game-server/tests/reservation-assign.test.cjs`

Expected: PASS（15 tests）

`slotAvailability` の `few` 判定は `assignTeam` が `join` を返したときに限る。空きチーム席があれば `create` が返るので `open` になる。この依存関係を壊さないこと。

- [ ] **Step 5: Commit**

```bash
git add apps/game-server/src/reservation/assign.ts apps/game-server/tests/reservation-assign.test.cjs
git commit -m "予約のチーム編成と空き状況判定を純関数として追加"
```

---

### Task 3: ReservationDesk Durable Object

**Files:**
- Create: `apps/game-server/src/reservation/records.ts`
- Create: `apps/game-server/src/durable-objects/reservation-desk.ts`
- Modify: `apps/game-server/src/env.ts`
- Test: `apps/game-server/tests/reservation-desk.test.cjs`

**Interfaces:**
- Consumes: Task 1 の `allSlots`, `findSlot`, `slotsOfDay`, `isPastCutoff`, `Difficulty` / Task 2 の `assignTeam`, `slotAvailability`, `AvailabilityState`
- Produces:
  - `records.ts`: `type ReservationStatus = "booked" | "checked_in" | "cancelled"`, `interface MemberRecord`, `interface TeamRecord`, `interface SlotRecord`, `function slotKey(slotId: string): string`, `function reservationKey(reservationId: string): string`, `function emptySlotRecord(): SlotRecord`, `function teamFilled(team: TeamRecord): number`, `function toSlotView(record: SlotRecord | undefined): SlotView`, `function newReservationId(): string`, `function newToken(): string`
  - `reservation-desk.ts`: `class ReservationDesk`、`function reservationDesk(env: RuntimeEnv)`、`const RESERVATION_DESK_INSTANCE_NAME = "desk"`、型 `BookInput` / `BookResult` / `ReservationDetail` / `SlotAvailability` / `DaySlotView` / `DayTeamView`
  - `env.ts`: `RESERVATION_DESK: DurableObjectNamespace<ReservationDesk>`

DO の RPC メソッド:

- `book(input: BookInput): Promise<BookResult>`
- `lookup(reservationId: string, cancelToken: string): Promise<ReservationDetail | null>`
- `cancel(reservationId: string, cancelToken: string | null): Promise<boolean>` — `null` はスタッフ操作でトークンを照合しない
- `checkIn(reservationId: string): Promise<boolean>`
- `setSlotClosed(slotId: string, closed: boolean): Promise<boolean>`
- `availability(partySize: number, difficulty: Difficulty, nowMs: number): Promise<SlotAvailability[]>`
- `day(day: string): Promise<DaySlotView[]>`

- [ ] **Step 1: 既存ヘルパーのシグネチャを確認する**

`apps/game-server/src/auth/tokens.ts` を開き、`sha256Hex` が `(value: string) => Promise<string>` であることを確認する。違っていれば、以降のコードの呼び出しを実際のシグネチャに合わせる。

- [ ] **Step 2: Write the failing test**

Create `apps/game-server/tests/reservation-desk.test.cjs`:

```js
const assert = require("node:assert/strict");
const test = require("node:test");
const Module = require("node:module");

const originalLoad = Module._load;
Module._load = function (id, ...args) {
	if (id === "cloudflare:workers") {
		return { DurableObject: class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } };
	}
	return originalLoad.call(this, id, ...args);
};
let ReservationDesk;
try { ({ ReservationDesk } = require("../src/durable-objects/reservation-desk.ts")); }
finally { Module._load = originalLoad; }

const { findSlot } = require("../src/reservation/timetable.ts");

function desk() {
	const values = new Map();
	const storage = {
		get: async (key) => structuredClone(values.get(key)),
		put: async (key, value) => {
			if (typeof key === "object") for (const [name, entry] of Object.entries(key)) values.set(name, structuredClone(entry));
			else values.set(key, structuredClone(value));
		},
		delete: async (key) => values.delete(key),
		list: async ({ prefix }) => {
			const result = new Map();
			for (const [key, value] of values) if (key.startsWith(prefix)) result.set(key, structuredClone(value));
			return result;
		},
	};
	return new ReservationDesk({ storage }, {});
}

const SLOT = "20261101-1000";
const BEFORE = findSlot(SLOT).startAtMs - 60 * 60 * 1000;

test("booking returns a reservation id and a cancel token", async () => {
	const d = desk();
	const result = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(result.ok, true);
	assert.match(result.reservationId, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
	assert.equal(result.cancelToken.length, 64);
	assert.equal(result.slotId, SLOT);
});

test("lookup needs the matching cancel token", async () => {
	const d = desk();
	const booked = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.deepEqual(await d.lookup(booked.reservationId, booked.cancelToken), {
		reservationId: booked.reservationId, slotId: SLOT, partySize: 2, difficulty: "EASY", status: "booked",
	});
	assert.equal(await d.lookup(booked.reservationId, "0".repeat(64)), null);
	assert.equal(await d.lookup("ZZZZZZ", booked.cancelToken), null);
});

test("two small parties of the same difficulty share one team", async () => {
	const d = desk();
	await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	const [slot] = await d.day("2026-11-01");
	assert.equal(slot.teams.length, 1);
	assert.equal(slot.teams[0].filled, 4);
});

test("a party of four keeps its own team", async () => {
	const d = desk();
	await d.book({ slotId: SLOT, partySize: 4, difficulty: "EASY", nowMs: BEFORE });
	await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	const [slot] = await d.day("2026-11-01");
	assert.equal(slot.teams.length, 2);
	assert.deepEqual(slot.teams.map((team) => team.filled), [4, 2]);
});

test("the slot fills up after four teams", async () => {
	const d = desk();
	for (let index = 0; index < 4; index += 1) {
		assert.equal((await d.book({ slotId: SLOT, partySize: 6, difficulty: "HARD", nowMs: BEFORE })).ok, true);
	}
	assert.deepEqual(await d.book({ slotId: SLOT, partySize: 6, difficulty: "HARD", nowMs: BEFORE }), { ok: false, reason: "FULL" });
});

test("cancelling frees the seat and rejects a wrong token", async () => {
	const d = desk();
	const booked = await d.book({ slotId: SLOT, partySize: 6, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(await d.cancel(booked.reservationId, "0".repeat(64)), false);
	assert.equal(await d.cancel(booked.reservationId, booked.cancelToken), true);
	const [slot] = await d.day("2026-11-01");
	assert.equal(slot.teams.length, 0);
	assert.equal((await d.lookup(booked.reservationId, booked.cancelToken)).status, "cancelled");
});

test("cancelling one member keeps the team for the others", async () => {
	const d = desk();
	const first = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(await d.cancel(first.reservationId, first.cancelToken), true);
	const [slot] = await d.day("2026-11-01");
	assert.equal(slot.teams.length, 1);
	assert.equal(slot.teams[0].filled, 2);
});

test("staff cancel works without a token", async () => {
	const d = desk();
	const booked = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(await d.cancel(booked.reservationId, null), true);
});

test("booking is refused after the cutoff unless staff override it", async () => {
	const d = desk();
	const after = findSlot(SLOT).startAtMs;
	assert.deepEqual(await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: after }), { ok: false, reason: "PAST" });
	assert.equal((await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: after, ignoreCutoff: true })).ok, true);
});

test("an unknown slot id is refused", async () => {
	const d = desk();
	assert.deepEqual(await d.book({ slotId: "20261104-1000", partySize: 2, difficulty: "EASY", nowMs: BEFORE }), { ok: false, reason: "UNKNOWN_SLOT" });
});

test("closing a slot stops new bookings but keeps existing ones", async () => {
	const d = desk();
	const booked = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(await d.setSlotClosed(SLOT, true), true);
	assert.deepEqual(await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE }), { ok: false, reason: "CLOSED" });
	assert.equal((await d.lookup(booked.reservationId, booked.cancelToken)).status, "booked");
	assert.equal(await d.setSlotClosed(SLOT, false), true);
	assert.equal((await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE })).ok, true);
});

test("check-in marks the reservation", async () => {
	const d = desk();
	const booked = await d.book({ slotId: SLOT, partySize: 2, difficulty: "EASY", nowMs: BEFORE });
	assert.equal(await d.checkIn(booked.reservationId), true);
	assert.equal((await d.lookup(booked.reservationId, booked.cancelToken)).status, "checked_in");
	assert.equal(await d.checkIn("ZZZZZZ"), false);
});

test("availability covers all 48 slots and reflects bookings", async () => {
	const d = desk();
	const before = await d.availability(2, "EASY", BEFORE);
	assert.equal(before.length, 48);
	assert.equal(before[0].state, "open");
	for (let index = 0; index < 4; index += 1) {
		await d.book({ slotId: SLOT, partySize: 6, difficulty: "HARD", nowMs: BEFORE });
	}
	const after = await d.availability(2, "EASY", BEFORE);
	assert.equal(after[0].state, "full");
	assert.equal(after[1].state, "open");
});

test("availability marks slots whose cutoff has passed", async () => {
	const d = desk();
	const later = findSlot("20261101-1200").startAtMs;
	const list = await d.availability(2, "EASY", later);
	assert.equal(list.find((slot) => slot.slotId === "20261101-1000").state, "past");
	assert.equal(list.find((slot) => slot.slotId === "20261101-1230").state, "open");
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `node --require ./apps/game-server/tests/register-typescript.cjs --test apps/game-server/tests/reservation-desk.test.cjs`

Expected: FAIL — `Cannot find module '../src/durable-objects/reservation-desk.ts'`

- [ ] **Step 4: Write the records module**

Create `apps/game-server/src/reservation/records.ts`:

```ts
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
```

- [ ] **Step 5: Write the Durable Object**

Create `apps/game-server/src/durable-objects/reservation-desk.ts`:

```ts
import { DurableObject } from "cloudflare:workers";
import { sha256Hex } from "../auth/tokens";
import type { RuntimeEnv } from "../env";
import { assignTeam, slotAvailability, type AvailabilityState } from "../reservation/assign";
import {
	emptySlotRecord, newReservationId, newToken, reservationKey, slotKey, SLOT_KEY_PREFIX,
	teamFilled, toSlotView, type ReservationStatus, type SlotRecord, type TeamRecord,
} from "../reservation/records";
import { allSlots, findSlot, isPastCutoff, slotsOfDay, type Difficulty } from "../reservation/timetable";

export interface BookInput {
	slotId: string;
	partySize: number;
	difficulty: Difficulty;
	nowMs: number;
	/** スタッフの代理予約だけが受付終了を越えられる。 */
	ignoreCutoff?: boolean;
}

export type BookResult =
	| {
		ok: true; reservationId: string; cancelToken: string; slotId: string;
		difficulty: Difficulty; partySize: number;
	}
	| { ok: false; reason: "PARTY_SIZE" | "FULL" | "CLOSED" | "PAST" | "UNKNOWN_SLOT" };

export interface ReservationDetail {
	reservationId: string;
	slotId: string;
	partySize: number;
	difficulty: Difficulty;
	status: ReservationStatus;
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
	private async readSlot(slotId: string): Promise<SlotRecord> {
		return (await this.ctx.storage.get<SlotRecord>(slotKey(slotId))) ?? emptySlotRecord();
	}

	private async findMember(
		reservationId: string,
	): Promise<{ slotId: string; record: SlotRecord; team: TeamRecord; index: number } | null> {
		const pointer = await this.ctx.storage.get<{ slotId: string }>(reservationKey(reservationId));
		if (pointer === undefined) return null;
		const record = await this.readSlot(pointer.slotId);
		for (const team of record.teams) {
			const index = team.members.findIndex((member) => member.reservationId === reservationId);
			if (index !== -1) return { slotId: pointer.slotId, record, team, index };
		}
		return null;
	}

	async book(input: BookInput): Promise<BookResult> {
		const slot = findSlot(input.slotId);
		if (slot === null) return { ok: false, reason: "UNKNOWN_SLOT" };
		if (input.ignoreCutoff !== true && isPastCutoff(slot, input.nowMs)) return { ok: false, reason: "PAST" };

		const record = await this.readSlot(slot.slotId);
		const decision = assignTeam(toSlotView(record), input.partySize, input.difficulty);
		if (decision.kind === "reject") return { ok: false, reason: decision.reason };

		let reservationId = newReservationId();
		while ((await this.ctx.storage.get(reservationKey(reservationId))) !== undefined) {
			reservationId = newReservationId();
		}
		const cancelToken = newToken();
		const member = {
			reservationId,
			partySize: input.partySize,
			status: "booked" as const,
			cancelTokenHash: await sha256Hex(cancelToken),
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

		await this.ctx.storage.put({
			[slotKey(slot.slotId)]: record,
			[reservationKey(reservationId)]: { slotId: slot.slotId },
		});
		return {
			ok: true, reservationId, cancelToken, slotId: slot.slotId,
			difficulty: input.difficulty, partySize: input.partySize,
		};
	}

	async lookup(reservationId: string, cancelToken: string): Promise<ReservationDetail | null> {
		const found = await this.findMember(reservationId);
		if (found === null) return null;
		const member = found.team.members[found.index];
		if (member.cancelTokenHash !== (await sha256Hex(cancelToken))) return null;
		return {
			reservationId, slotId: found.slotId, partySize: member.partySize,
			difficulty: found.team.difficulty, status: member.status,
		};
	}

	/** `cancelToken` が null のときはスタッフ操作として扱い、トークンを照合しない。 */
	async cancel(reservationId: string, cancelToken: string | null): Promise<boolean> {
		const found = await this.findMember(reservationId);
		if (found === null) return false;
		const member = found.team.members[found.index];
		if (cancelToken !== null && member.cancelTokenHash !== (await sha256Hex(cancelToken))) return false;
		if (member.status === "cancelled") return true;

		member.status = "cancelled";
		member.updatedAt = Date.now();
		if (teamFilled(found.team) === 0) {
			found.record.teams = found.record.teams.filter((team) => team.seatIndex !== found.team.seatIndex);
		}
		await this.ctx.storage.put(slotKey(found.slotId), found.record);
		return true;
	}

	async checkIn(reservationId: string): Promise<boolean> {
		const found = await this.findMember(reservationId);
		if (found === null) return false;
		const member = found.team.members[found.index];
		if (member.status === "cancelled") return false;
		member.status = "checked_in";
		member.updatedAt = Date.now();
		await this.ctx.storage.put(slotKey(found.slotId), found.record);
		return true;
	}

	async setSlotClosed(slotId: string, closed: boolean): Promise<boolean> {
		if (findSlot(slotId) === null) return false;
		const record = await this.readSlot(slotId);
		record.closed = closed;
		await this.ctx.storage.put(slotKey(slotId), record);
		return true;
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

export const RESERVATION_DESK_INSTANCE_NAME = "desk";

export function reservationDesk(env: RuntimeEnv) {
	return env.RESERVATION_DESK.getByName(RESERVATION_DESK_INSTANCE_NAME);
}
```

- [ ] **Step 6: Add the binding to the env type**

`apps/game-server/src/env.ts` の import に追加:

```ts
import type { ReservationDesk } from "./durable-objects/reservation-desk";
```

`RuntimeEnv` の中に追加:

```ts
	/** 会場の予約台（1インスタンス; src/durable-objects/reservation-desk.ts）。 */
	RESERVATION_DESK: DurableObjectNamespace<ReservationDesk>;
```

- [ ] **Step 7: Run test to verify it passes**

Run: `node --require ./apps/game-server/tests/register-typescript.cjs --test apps/game-server/tests/reservation-desk.test.cjs`

Expected: PASS（14 tests）

- [ ] **Step 8: Commit**

```bash
git add apps/game-server/src/reservation/records.ts apps/game-server/src/durable-objects/reservation-desk.ts apps/game-server/src/env.ts apps/game-server/tests/reservation-desk.test.cjs
git commit -m "予約台のDurable Objectを追加"
```

---

### Task 4: HTTP ハンドラ `/api/reserve/*`

**Files:**
- Create: `apps/game-server/src/http/reserve.ts`
- Test: `apps/game-server/tests/reserve-http.test.cjs`

**Interfaces:**
- Consumes: Task 3 の `reservationDesk` / `src/http/common.ts` の `json`, `hasAllowedOrigin`, `readJsonObject` / `src/http/admin.ts` と同じスタッフ認証の作法
- Produces:
  - `const RESERVE_PREFIX = "/api/reserve"`
  - `function isReservePath(pathname: string): boolean`
  - `function handleReserveRequest(request: Request, env: RuntimeEnv, config: ConnectionConfig, verify: WebSessionVerifier): Promise<Response>`

公開エンドポイント:

| メソッド | パス | body |
|---|---|---|
| GET | `/api/reserve/availability?size=N&difficulty=D` | — |
| POST | `/api/reserve/book` | `{ slotId, partySize, difficulty }` |
| POST | `/api/reserve/lookup` | `{ reservationId, cancelToken }` |
| POST | `/api/reserve/cancel` | `{ reservationId, cancelToken }` |

スタッフエンドポイント（すべてスタッフ Cookie 必須、POST は Origin も必須）:

| メソッド | パス | body |
|---|---|---|
| GET | `/api/reserve/staff/day?date=YYYY-MM-DD` | — |
| POST | `/api/reserve/staff/check-in` | `{ reservationId }` |
| POST | `/api/reserve/staff/cancel` | `{ reservationId }` |
| POST | `/api/reserve/staff/book` | `{ slotId, partySize, difficulty }` |
| POST | `/api/reserve/staff/slot` | `{ slotId, closed }` |

- [ ] **Step 1: 既存ヘルパーのシグネチャを確認する**

`apps/game-server/src/config/connection.ts` を開き、`cookieValue(header: string | null, name: string)` と `WEB_COOKIE_NAMES.STAFF_WEB` を確認する。`apps/game-server/src/http/admin.ts` の `authenticateStaff` が同じ呼び方をしているので、それに揃える。

- [ ] **Step 2: Write the failing test**

Create `apps/game-server/tests/reserve-http.test.cjs`:

```js
const assert = require("node:assert/strict");
const test = require("node:test");
const { isReservePath, handleReserveRequest } = require("../src/http/reserve.ts");

const ORIGIN = "https://machi26.gdgoc-osaka.jp";
const config = { allowedWebOrigins: [ORIGIN] };
const SLOT = "20261101-1000";

function fakeDesk() {
	const reservations = new Map();
	return {
		calls: [],
		async book(input) {
			this.calls.push(["book", input]);
			if (input.partySize > 6) return { ok: false, reason: "PARTY_SIZE" };
			const reservationId = `R${reservations.size}`;
			reservations.set(reservationId, { ...input, status: "booked" });
			return {
				ok: true, reservationId, cancelToken: "t".repeat(64), slotId: input.slotId,
				difficulty: input.difficulty, partySize: input.partySize,
			};
		},
		async lookup(reservationId, token) {
			const found = reservations.get(reservationId);
			if (found === undefined || token !== "t".repeat(64)) return null;
			return { reservationId, slotId: found.slotId, partySize: found.partySize, difficulty: found.difficulty, status: found.status };
		},
		async cancel(reservationId, token) {
			this.calls.push(["cancel", reservationId, token]);
			return reservations.has(reservationId) && (token === null || token === "t".repeat(64));
		},
		async checkIn(reservationId) { this.calls.push(["checkIn", reservationId]); return reservations.has(reservationId); },
		async availability(size, difficulty, nowMs) {
			this.calls.push(["availability", size, difficulty]);
			return [{ slotId: SLOT, day: "2026-11-01", startAtMs: nowMs, state: "open", remainingSeats: 6 }];
		},
		async day(day) { this.calls.push(["day", day]); return [{ slotId: SLOT, startAtMs: 0, closed: false, teams: [] }]; },
		async setSlotClosed(slotId, closed) { this.calls.push(["setSlotClosed", slotId, closed]); return true; },
	};
}

function envWith(desk) {
	return { RESERVATION_DESK: { getByName: () => desk } };
}

const allowStaff = async () => ({ ok: true, identity: { role: "STAFF_WEB", staffSessionId: "s1", expiresAt: 0 } });
const denyStaff = async () => ({ ok: false, reason: "UNAUTHENTICATED" });

function get(path, cookie) {
	const headers = cookie === undefined ? undefined : { Cookie: cookie };
	return new Request(`${ORIGIN}${path}`, { headers });
}
function post(path, body, { origin = ORIGIN, cookie } = {}) {
	const headers = { "Content-Type": "application/json" };
	if (origin !== null) headers.Origin = origin;
	if (cookie !== undefined) headers.Cookie = cookie;
	return new Request(`${ORIGIN}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}

test("isReservePath matches the reserve API only", () => {
	assert.equal(isReservePath("/api/reserve/availability"), true);
	assert.equal(isReservePath("/api/reserve/staff/day"), true);
	assert.equal(isReservePath("/api/reserved"), false);
	assert.equal(isReservePath("/api/admin/devices"), false);
	assert.equal(isReservePath("/reserve"), false);
});

test("availability requires a valid size and difficulty", async () => {
	const desk = fakeDesk();
	const ok = await handleReserveRequest(get("/api/reserve/availability?size=2&difficulty=EASY"), envWith(desk), config, denyStaff);
	assert.equal(ok.status, 200);
	assert.equal((await ok.json()).slots.length, 1);
	assert.equal(ok.headers.get("Cache-Control"), "no-store");

	for (const query of ["?size=0&difficulty=EASY", "?size=7&difficulty=EASY", "?size=2&difficulty=easy", "?size=two&difficulty=EASY", ""]) {
		const bad = await handleReserveRequest(get(`/api/reserve/availability${query}`), envWith(desk), config, denyStaff);
		assert.equal(bad.status, 400, query);
	}
});

test("booking returns the reservation and refuses a cross-site origin", async () => {
	const desk = fakeDesk();
	const ok = await handleReserveRequest(post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }), envWith(desk), config, denyStaff);
	assert.equal(ok.status, 200);
	const body = await ok.json();
	assert.equal(body.reservationId, "R0");
	assert.equal(body.cancelToken.length, 64);

	const cross = await handleReserveRequest(
		post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }, { origin: "https://evil.example" }),
		envWith(desk), config, denyStaff,
	);
	assert.equal(cross.status, 403);
});

test("a rejected booking maps to 409 and keeps the reason", async () => {
	// body の検証は通るが DO が拒否する場合(満席・受付終了・未知の枠)を 409 にする。
	const refusing = { ...fakeDesk(), async book() { return { ok: false, reason: "FULL" }; } };
	const response = await handleReserveRequest(
		post("/api/reserve/book", { slotId: SLOT, partySize: 6, difficulty: "EASY" }),
		envWith(refusing), config, denyStaff,
	);
	assert.equal(response.status, 409);
	assert.equal((await response.json()).reason, "FULL");
});

test("booking validates its body", async () => {
	const desk = fakeDesk();
	for (const body of [{}, { slotId: SLOT, partySize: 2 }, { slotId: SLOT, partySize: "2", difficulty: "EASY" }, { slotId: 1, partySize: 2, difficulty: "EASY" }, { slotId: SLOT, partySize: 7, difficulty: "EASY" }]) {
		const response = await handleReserveRequest(post("/api/reserve/book", body), envWith(desk), config, denyStaff);
		assert.equal(response.status, 400, JSON.stringify(body));
	}
});

test("lookup and cancel need the token and hide a wrong one as 404", async () => {
	const desk = fakeDesk();
	const env = envWith(desk);
	await handleReserveRequest(post("/api/reserve/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }), env, config, denyStaff);

	const found = await handleReserveRequest(post("/api/reserve/lookup", { reservationId: "R0", cancelToken: "t".repeat(64) }), env, config, denyStaff);
	assert.equal(found.status, 200);
	assert.equal((await found.json()).status, "booked");

	const wrong = await handleReserveRequest(post("/api/reserve/lookup", { reservationId: "R0", cancelToken: "x".repeat(64) }), env, config, denyStaff);
	assert.equal(wrong.status, 404);

	const cancelled = await handleReserveRequest(post("/api/reserve/cancel", { reservationId: "R0", cancelToken: "t".repeat(64) }), env, config, denyStaff);
	assert.equal(cancelled.status, 200);
});

test("staff routes need a staff cookie", async () => {
	const desk = fakeDesk();
	const anonymous = await handleReserveRequest(get("/api/reserve/staff/day?date=2026-11-01"), envWith(desk), config, denyStaff);
	assert.equal(anonymous.status, 401);

	const staff = await handleReserveRequest(
		get("/api/reserve/staff/day?date=2026-11-01", "machikane26_staff_session=abc"),
		envWith(desk), config, allowStaff,
	);
	assert.equal(staff.status, 200);
	assert.equal((await staff.json()).slots.length, 1);
});

test("staff booking ignores the cutoff", async () => {
	const desk = fakeDesk();
	const response = await handleReserveRequest(
		post("/api/reserve/staff/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }, { cookie: "machikane26_staff_session=abc" }),
		envWith(desk), config, allowStaff,
	);
	assert.equal(response.status, 200);
	assert.equal(desk.calls.find((call) => call[0] === "book")[1].ignoreCutoff, true);
});

test("staff cancel passes a null token", async () => {
	const desk = fakeDesk();
	const env = envWith(desk);
	await handleReserveRequest(post("/api/reserve/staff/book", { slotId: SLOT, partySize: 2, difficulty: "EASY" }, { cookie: "c" }), env, config, allowStaff);
	const response = await handleReserveRequest(post("/api/reserve/staff/cancel", { reservationId: "R0" }, { cookie: "c" }), env, config, allowStaff);
	assert.equal(response.status, 200);
	assert.deepEqual(desk.calls.find((call) => call[0] === "cancel"), ["cancel", "R0", null]);
});

test("staff can close and reopen a slot", async () => {
	const desk = fakeDesk();
	const response = await handleReserveRequest(post("/api/reserve/staff/slot", { slotId: SLOT, closed: true }, { cookie: "c" }), envWith(desk), config, allowStaff);
	assert.equal(response.status, 200);
	assert.deepEqual(desk.calls.at(-1), ["setSlotClosed", SLOT, true]);
});

test("unknown reserve paths are 404", async () => {
	const desk = fakeDesk();
	const response = await handleReserveRequest(get("/api/reserve/nope"), envWith(desk), config, denyStaff);
	assert.equal(response.status, 404);
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `node --require ./apps/game-server/tests/register-typescript.cjs --test apps/game-server/tests/reserve-http.test.cjs`

Expected: FAIL — `Cannot find module '../src/http/reserve.ts'`

- [ ] **Step 4: Write minimal implementation**

Create `apps/game-server/src/http/reserve.ts`:

```ts
import type { WebSessionVerifier } from "../auth/identity";
import { cookieValue, WEB_COOKIE_NAMES, type ConnectionConfig } from "../config/connection";
import { reservationDesk } from "../durable-objects/reservation-desk";
import type { RuntimeEnv } from "../env";
import { isDifficulty, TEAM_CAPACITY, type Difficulty } from "../reservation/timetable";
import { hasAllowedOrigin, json, readJsonObject } from "./common";

// 予約の公開APIとスタッフAPI。
//
//   GET  /api/reserve/availability?size=&difficulty=
//   POST /api/reserve/book            { slotId, partySize, difficulty }
//   POST /api/reserve/lookup          { reservationId, cancelToken }
//   POST /api/reserve/cancel          { reservationId, cancelToken }
//   GET  /api/reserve/staff/day?date=
//   POST /api/reserve/staff/check-in  { reservationId }
//   POST /api/reserve/staff/cancel    { reservationId }
//   POST /api/reserve/staff/book      { slotId, partySize, difficulty }
//   POST /api/reserve/staff/slot      { slotId, closed }
//
// 参加者Cookieを読まないし発行もしない。ゲーム本体の認証経路とは独立している。

export const RESERVE_PREFIX = "/api/reserve";
const STAFF_PREFIX = "/api/reserve/staff/";
const MAX_BODY_BYTES = 1024;

export function isReservePath(pathname: string): boolean {
	return pathname === RESERVE_PREFIX || pathname.startsWith(`${RESERVE_PREFIX}/`);
}

function badRequest(): Response {
	return json({ error: "BAD_REQUEST" }, 400);
}

function readPartySize(value: unknown): number | null {
	return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= TEAM_CAPACITY ? value : null;
}

function readBookBody(
	body: Record<string, unknown>,
): { slotId: string; partySize: number; difficulty: Difficulty } | null {
	const partySize = readPartySize(body.partySize);
	if (typeof body.slotId !== "string" || partySize === null || !isDifficulty(body.difficulty)) return null;
	return { slotId: body.slotId, partySize, difficulty: body.difficulty };
}

function readReservationId(body: Record<string, unknown>): string | null {
	return typeof body.reservationId === "string" && body.reservationId.length > 0 && body.reservationId.length <= 16
		? body.reservationId : null;
}

function readCancelToken(body: Record<string, unknown>): string | null {
	return typeof body.cancelToken === "string" && body.cancelToken.length === 64 ? body.cancelToken : null;
}

async function authenticateStaff(request: Request, verify: WebSessionVerifier): Promise<Response | null> {
	const token = cookieValue(request.headers.get("Cookie"), WEB_COOKIE_NAMES.STAFF_WEB);
	if (token === null) return json({ error: "UNAUTHENTICATED" }, 401);
	try {
		const result = await verify({ role: "STAFF_WEB", token });
		if (result.ok && result.identity.role === "STAFF_WEB") return null;
		if (!result.ok && result.reason === "UNAVAILABLE") return json({ error: "UNAVAILABLE" }, 503);
		return json({ error: result.ok ? "FORBIDDEN" : result.reason }, result.ok ? 403 : 401);
	} catch {
		return json({ error: "UNAVAILABLE" }, 503);
	}
}

export async function handleReserveRequest(
	request: Request, env: RuntimeEnv, config: ConnectionConfig, verify: WebSessionVerifier,
): Promise<Response> {
	const url = new URL(request.url);
	const path = url.pathname;
	const isStaff = path.startsWith(STAFF_PREFIX);

	if (isStaff) {
		const denied = await authenticateStaff(request, verify);
		if (denied !== null) return denied;
	}
	if (request.method === "POST" && !hasAllowedOrigin(request, config)) {
		return json({ error: "FORBIDDEN_ORIGIN" }, 403);
	}

	const desk = reservationDesk(env);

	if (request.method === "GET" && path === `${RESERVE_PREFIX}/availability`) {
		const size = readPartySize(Number(url.searchParams.get("size")));
		const difficulty = url.searchParams.get("difficulty");
		if (size === null || !isDifficulty(difficulty)) return badRequest();
		return json({ slots: await desk.availability(size, difficulty, Date.now()) });
	}

	if (request.method === "GET" && path === `${STAFF_PREFIX}day`) {
		const date = url.searchParams.get("date");
		if (date === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return badRequest();
		return json({ slots: await desk.day(date) });
	}

	if (request.method !== "POST") return json({ error: "NOT_FOUND" }, 404);
	const body = await readJsonObject(request, MAX_BODY_BYTES);
	if (body === null) return badRequest();

	if (path === `${RESERVE_PREFIX}/book` || path === `${STAFF_PREFIX}book`) {
		const input = readBookBody(body);
		if (input === null) return badRequest();
		const result = await desk.book({ ...input, nowMs: Date.now(), ignoreCutoff: isStaff });
		if (!result.ok) return json({ reason: result.reason }, 409);
		return json(result);
	}

	if (path === `${RESERVE_PREFIX}/lookup` || path === `${RESERVE_PREFIX}/cancel`) {
		const reservationId = readReservationId(body);
		const cancelToken = readCancelToken(body);
		if (reservationId === null || cancelToken === null) return badRequest();
		if (path.endsWith("/lookup")) {
			const found = await desk.lookup(reservationId, cancelToken);
			// 予約の存在自体を漏らさないため、トークン不一致も404にする。
			return found === null ? json({ error: "NOT_FOUND" }, 404) : json(found);
		}
		const cancelled = await desk.cancel(reservationId, cancelToken);
		return cancelled ? json({ ok: true }) : json({ error: "NOT_FOUND" }, 404);
	}

	if (path === `${STAFF_PREFIX}check-in` || path === `${STAFF_PREFIX}cancel`) {
		const reservationId = readReservationId(body);
		if (reservationId === null) return badRequest();
		const done = path.endsWith("/check-in")
			? await desk.checkIn(reservationId)
			: await desk.cancel(reservationId, null);
		return done ? json({ ok: true }) : json({ error: "NOT_FOUND" }, 404);
	}

	if (path === `${STAFF_PREFIX}slot`) {
		if (typeof body.slotId !== "string" || typeof body.closed !== "boolean") return badRequest();
		const done = await desk.setSlotClosed(body.slotId, body.closed);
		return done ? json({ ok: true }) : json({ error: "NOT_FOUND" }, 404);
	}

	return json({ error: "NOT_FOUND" }, 404);
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `node --require ./apps/game-server/tests/register-typescript.cjs --test apps/game-server/tests/reserve-http.test.cjs`

Expected: PASS（11 tests）

- [ ] **Step 6: Commit**

```bash
git add apps/game-server/src/http/reserve.ts apps/game-server/tests/reserve-http.test.cjs
git commit -m "予約のHTTPハンドラを追加"
```

---

### Task 5: Worker と Cloudflare の配線

**Files:**
- Modify: `apps/game-server/src/worker.ts`
- Modify: `cloudflare/router.ts`
- Modify: `cloudflare/worker.ts`
- Modify: `wrangler.jsonc`
- Modify: `apps/game-server/tests/wrangler.jsonc`
- Test: `cloudflare/tests/router.test.cjs`（既存ファイルに追記）

**Interfaces:**
- Consumes: Task 4 の `isReservePath`, `handleReserveRequest` / Task 3 の `ReservationDesk`
- Produces: `/api/reserve/*` が本番 Worker で game-server に届く状態

- [ ] **Step 1: Write the failing test**

`cloudflare/tests/router.test.cjs` を読み、そこで使われている import とヘルパーの書き方に合わせて、ファイル末尾に次を追記する。変数名が既存と衝突する場合はこのテスト内で別名にする。

```js
test("reserve API paths go to the game server", async () => {
	const web = { fetch: async () => new Response("web") };
	const game = { fetch: async () => new Response("game") };
	const worker = createUnifiedWorker(web, game);
	const env = {};
	const ctx = {};

	assert.equal(await (await worker.fetch(new Request("https://example.test/api/reserve/availability?size=2&difficulty=EASY"), env, ctx)).text(), "game");
	assert.equal(await (await worker.fetch(new Request("https://example.test/api/reserve/staff/day?date=2026-11-01"), env, ctx)).text(), "game");
	// 画面そのものはNext.js(アセット)側のまま。
	assert.equal(await (await worker.fetch(new Request("https://example.test/reserve"), env, ctx)).text(), "web");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --require ./apps/game-server/tests/register-typescript.cjs --test cloudflare/tests/router.test.cjs`

Expected: FAIL — `/api/reserve/availability` が `"web"` を返す

- [ ] **Step 3: Write minimal implementation**

`cloudflare/router.ts` の import に追加:

```ts
import { isReservePath } from "../apps/game-server/src/http/reserve";
```

既存の振り分け条件に `|| isReservePath(pathname)` を足す:

```ts
      if (pathname === WEBSOCKET_PATH || pathname === HARDWARE_WEBSOCKET_PATH
        || pathname === DEVICE_CONTROL_PATH || pathname === PARTICIPANT_JOIN_PATH
        || pathname === PARTICIPANT_SESSION_PATH || pathname === PARTICIPANT_AFTER_STORY_PATH
        || pathname === STAFF_LOGIN_PATH || pathname === STAFF_LOGOUT_PATH
        || pathname === STAFF_SESSION_PATH
        || isAdminPath(pathname) || isArIntegrationOpsPath(pathname) || isReservePath(pathname)) {
        return game.fetch(request, env, ctx);
      }
```

`apps/game-server/src/worker.ts` の import に追加:

```ts
import { handleReserveRequest, isReservePath } from "./http/reserve";
```

`isAdminPath` の分岐の直後に追加:

```ts
			if (isReservePath(url.pathname)) {
				return handleReserveRequest(request, env, config, verifyWebSession ?? d1WebSessionVerifier(env));
			}
```

`cloudflare/worker.ts` に DO の再エクスポートを追加:

```ts
export { ReservationDesk } from "../apps/game-server/src/durable-objects/reservation-desk";
```

`wrangler.jsonc` の `durable_objects.bindings` に追加:

```jsonc
			{ "name": "RESERVATION_DESK", "class_name": "ReservationDesk" }
```

`wrangler.jsonc` の `migrations` に追加:

```jsonc
		{ "tag": "v4", "new_sqlite_classes": ["ReservationDesk"] }
```

`apps/game-server/tests/wrangler.jsonc` にも同じ binding と migration を足す。既存ファイルの書式に合わせること。そのファイルに DO の定義が無い場合は、何も足さずに次へ進む。

- [ ] **Step 4: Run tests to verify they pass**

```bash
node --require ./apps/game-server/tests/register-typescript.cjs --test cloudflare/tests/router.test.cjs
npm run typecheck
```

Expected: router テストが PASS し、typecheck がエラー無しで終わる

- [ ] **Step 5: Commit**

```bash
git add apps/game-server/src/worker.ts cloudflare/router.ts cloudflare/worker.ts wrangler.jsonc apps/game-server/tests/wrangler.jsonc cloudflare/tests/router.test.cjs
git commit -m "予約APIと予約台DOをWorkerへ配線"
```

---

### Task 6: 参加者の予約画面 `/reserve`

**Files:**
- Create: `apps/web/src/app/(reserve)/layout.tsx`
- Create: `apps/web/src/app/(reserve)/reserve/page.tsx`
- Create: `apps/web/src/features/reserve/api.ts`
- Create: `apps/web/src/features/reserve/reserve-flow.tsx`

**Interfaces:**
- Consumes: Task 4 の公開 4 エンドポイント
- Produces: 画面のみ。他タスクはこれに依存しない。

`api.ts` が公開する関数:

- `fetchAvailability(size: number, difficulty: Difficulty): Promise<SlotAvailability[]>`
- `book(input: { slotId: string; partySize: number; difficulty: Difficulty }): Promise<BookResponse>`
- `lookup(reservationId: string, cancelToken: string): Promise<ReservationDetail | null>`
- `cancel(reservationId: string, cancelToken: string): Promise<boolean>`
- `saveTicket(ticket: { reservationId: string; cancelToken: string }): void`
- `readTicket(): { reservationId: string; cancelToken: string } | null`
- `clearTicket(): void`

`localStorage` の読み書きは必ず `try/catch` で包み、例外が出ても予約自体は成立させる。保存キーは `machikane26.reservation`。

- [ ] **Step 1: 既存のページ構成を読む**

`apps/web/src/app/(participant)/layout.tsx` と `apps/web/src/app/(participant)/_components/` を読み、背景とヘッダーの作り方を確認する。`(reserve)/layout.tsx` は同じ流儀で書くが、**ゲーム画面へのリンクを含むヘッダーは使わない**（spec「予約とゲーム入場の分離」）。リンクを持たない素朴なヘッダーを置く。

- [ ] **Step 2: ページとフローを書く**

`apps/web/src/app/(reserve)/reserve/page.tsx`:

```tsx
import type { Metadata } from "next";
import { ReserveFlow } from "@/features/reserve/reserve-flow";

export const metadata: Metadata = {
	title: "参加予約｜星からの信号を解読せよ",
	description: "AR謎解き脱出ゲーム『星からの信号を解読せよ』の参加予約ページ。",
};

export default function ReservePage() {
	return <ReserveFlow />;
}
```

`reserve-flow.tsx` は `"use client"` の単一コンポーネントで、次の 3 状態を持つ。

1. `choose` — 人数 1〜6 と難易度 EASY / NORMAL / HARD を選ぶ。ここでは枠を見せない。
2. `slots` — `fetchAvailability` の結果を日付タブ（11/1・11/2・11/3）で出し、各枠を `◯` / `残りわずか` / `×` で表示する。`×` の理由は `state` で出し分ける。`full` は「満席」、`closed` は「この枠は受付していません」、`past` は「受付終了」。
3. `done` — 予約番号・日時・難易度・人数と、次の 2 文を目立つ形で出す。
   - 「料金は当日、受付でお支払いください」
   - 「来られなくなった場合は、必ずこの画面からキャンセルしてください」

   さらにキャンセルボタンを置く。

満たすべき挙動:

- 初回マウント時に `readTicket()` を見て、あれば `lookup` して `done` へ復帰する。`lookup` が `null` なら `clearTicket()` して `choose` から始める。
- 予約が成功したら `saveTicket` で保存する。`localStorage` が使えなくても、予約番号は画面に文字として必ず出す。
- `book` が 409 を返したら `slots` に戻り、`fetchAvailability` を取り直して「この枠は埋まりました。別の枠を選んでください」と出す。
- 送信中は送信ボタンを `disabled` にして二重送信を防ぐ。
- 通信そのものが失敗したら「現在オンライン予約を受け付けられません。会場受付へお越しください」と出す。
- ゲーム側の画面（`/join`、`/teamA`〜`/teamD`、`/setup`、`/after-story`）へのリンクを一切置かない。

- [ ] **Step 3: ローカルで動かして確認する**

```bash
npm run build:cloudflare
npm run preview:cloudflare
```

`http://localhost:8787/reserve` を開く。ルートの `.dev.vars` が必要（README 参照）。

確認する順序: 人数と難易度を選ぶ → 枠一覧が出る → 枠を選んで予約する → 予約番号が出る → ページを再読み込みして完了画面に戻る → キャンセルできる → キャンセル後に `choose` から始まる。

- [ ] **Step 4: スマートフォン幅で確認する**

開発者ツールで幅 393px にして、枠一覧が横にはみ出さないこと、ボタンが指で押せる大きさであることを確認する。

- [ ] **Step 5: Commit**

```bash
git add "apps/web/src/app/(reserve)" apps/web/src/features/reserve
git commit -m "参加者の予約画面を追加"
```

---

### Task 7: スタッフの予約画面 `/staff/reserve`

**Files:**
- Create: `apps/web/src/app/staff/reserve/page.tsx`
- Create: `apps/web/src/features/staff/reserve/api.ts`
- Create: `apps/web/src/features/staff/reserve/reserve-board.tsx`

**Interfaces:**
- Consumes: Task 4 のスタッフ 5 エンドポイント / 既存の `StaffAuthGate`
- Produces: 画面のみ

- [ ] **Step 1: 既存スタッフ画面の認証の入り方を読む**

`apps/web/src/app/staff/layout.tsx`、`apps/web/src/features/staff/auth.ts`、`apps/web/src/features/staff/session-management/StaffSessionProvider` を読み、`/staff` と `/staff/cue` がどう `StaffAuthGate` に包まれているかを確認する。`/staff/reserve` も**同じ入り方**にする。認証を新規に作らない。

予約画面はゲーム用 WebSocket に接続しない（spec「WebSocket は使わない」）。既存のゲートが WebSocket 起動と結びついているなら、予約画面では起動しない経路を選ぶ。

- [ ] **Step 2: 画面を書く**

`reserve-board.tsx` は `"use client"` で、次を満たす。

- 日付タブ（11/1・11/2・11/3）。初期値は今日が開催日のいずれかならその日、そうでなければ 11/1。
- `GET /api/reserve/staff/day?date=` を 15 秒間隔でポーリングし、枠を時刻順に並べる。
- 各枠に 4 つのチーム席を出す。各席に難易度・現在人数・所属する予約番号と各予約の状態（`booked` / `checked_in` / `cancelled`）を出す。
- 予約番号の入力欄と「チェックイン」ボタン → `POST /api/reserve/staff/check-in`。
- 各予約の「キャンセル」ボタン → `POST /api/reserve/staff/cancel`。
- 「この枠に追加」→ 人数と難易度を選んで `POST /api/reserve/staff/book`。
- 「枠を閉じる」「枠を開ける」→ `POST /api/reserve/staff/slot`。
- 閉じた枠は一覧で区別できるようにし、既存の予約は引き続き表示する。
- どの操作でも 401 が返ったら、既存のスタッフ画面と同じ扱いでログイン画面へ戻す。

- [ ] **Step 3: 動作を確認する**

`npm run preview:cloudflare` を起動し、`http://localhost:8787/staff/login` からログインして `/staff/reserve` を開く。

確認する内容: 参加者画面で入れた予約が見えること、チェックイン・キャンセル・代理予約・枠閉鎖が効くこと、閉じた枠に参加者側から予約できなくなること、受付終了を過ぎた枠にスタッフからは代理予約できること。

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/app/staff/reserve apps/web/src/features/staff/reserve
git commit -m "スタッフの予約画面を追加"
```

---

### Task 8: 検証・デプロイ・LPの接続

**Files:**
- Modify: `C:\Users\sakur\prog\GDGoC\machikane26LP\dist\index.html`（別リポジトリ）

- [ ] **Step 1: リポジトリ全体の検証を通す**

```bash
npm run lint
npm run typecheck
npm test --workspace machikane26-game-server
npm run test:cloudflare
```

Expected: すべて PASS。落ちたものを直してから次へ進む。

- [ ] **Step 2: 本番へデプロイする**

```bash
npm run build:cloudflare
npm run deploy:cloudflare
```

出力で DO の migration `v4` が適用されたことを確認する。

- [ ] **Step 3: 本番で 1 予約を通す**

`https://machi26.gdgoc-osaka.jp/reserve` を実機のスマートフォンで開き、2 名・EASY で 1 件予約する。予約番号が出ること、再読み込みで完了画面に戻ることを確認する。

`https://machi26.gdgoc-osaka.jp/staff/reserve` でその予約が見えること、チェックインできること、キャンセルできることを確認する。

確認が終わったら、そのテスト予約をスタッフ画面からキャンセルして消す。

- [ ] **Step 4: LP から予約ページへつなぐ**

`machikane26LP` リポジトリで `dist/index.html` の該当行を書き換える:

```html
<meta name="reservation-url" content="https://machi26.gdgoc-osaka.jp/reserve">
```

`dist/app.js` の既存の仕組みで、トップ・開催情報・最下部の 3 つの予約ボタンへ反映される。ローカルで確認する:

```bash
cd dist && python -m http.server 4173
```

`http://localhost:4173/` を開き、3 つのボタンすべてが新しいタブで予約ページを開くことを確認する。

```bash
git add dist/index.html
git commit -m "予約ページのURLを設定"
```

- [ ] **Step 5: 開催情報の人数表記を運営に確認する**

LP の開催情報は「1チーム 4〜5名程度」と書かれているが、予約システムは 1 チーム最大 6 名で動く。運営に確認し、必要なら表記を直す。**この判断は運営のものなので、勝手に書き換えない。**

---

## Self-Review

**1. Spec coverage**

| spec の節 | 対応するタスク |
|---|---|
| 置き場所 / Worker のルーティング | Task 5, Task 6, Task 8 |
| 状態の持ち方（Durable Object） | Task 3, Task 5 |
| タイムテーブル / タイムゾーン / 受付終了 | Task 1, Task 3 |
| 予約とゲーム入場の分離 | Task 4（参加者Cookieを読まない）, Task 6（リンクを置かない） |
| 難易度 | Task 1, Task 2 |
| データモデル | Task 3 |
| 編成アルゴリズム | Task 2 |
| API | Task 4 |
| 画面（参加者 / スタッフ） | Task 6, Task 7 |
| エラー処理 | Task 4（409・404・Origin拒否）, Task 6（競合時の再取得・二重送信防止・障害時の文言） |
| テスト | Task 1〜5 の各テスト, Task 8 の本番確認 |
| 対象外（QR・メール・予約変更・多言語・氏名） | どのタスクでも作らない |

**2. Placeholder scan**

「TBD」「適切に」「エッジケースを処理する」「Task N と同様」の類は使っていない。Task 6 と Task 7 はコード断片ではなく、満たすべき挙動と確認手順を具体値で指定している（出す文言、ポーリング間隔 15 秒、401 の扱い、幅 393px、置いてはいけないリンク）。画面の見た目を逐語指定しても価値が無いためで、受け入れ条件は曖昧でない。

**3. Type consistency**

- `Difficulty` は Task 1 で定義し、Task 2・3・4 が同じ名前で使う。
- `SlotView` / `TeamView` は Task 2 で定義し、Task 3 の `toSlotView` がそれを返す。
- `assignTeam` の戻り値の `kind` は `"join" | "create" | "reject"` で Task 2・3 が一致。
- `RejectReason`（Task 2）は `"PARTY_SIZE" | "FULL" | "CLOSED"`。`BookResult.reason`（Task 3）はこれに `"PAST"` と `"UNKNOWN_SLOT"` を足した 5 種。Task 4 はそれをそのまま 409 の `reason` として返す。
- `cancel(reservationId, cancelToken: string | null)` の `null` がスタッフ操作、という約束は Task 3・4 で一致。
- 受付終了の判定関数は Task 1 の `isPastCutoff` で、Task 3 がその名前で呼ぶ（`isPast` ではない）。
- storage のキー接頭辞は Task 3 の `SLOT_KEY_PREFIX = "slot:"` / `RESERVATION_KEY_PREFIX = "res:"` に集約し、DO 側は `slotKey()` / `reservationKey()` 経由でのみ組み立てる。
