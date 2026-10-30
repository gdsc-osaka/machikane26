// スタッフ向け予約APIの呼び出し。ゲーム用WebSocketは使わず、HTTPだけで完結させる。

export type Difficulty = "EASY" | "NORMAL" | "HARD";
export type ReservationStatus = "booked" | "checked_in" | "cancelled";

export const DIFFICULTIES: readonly Difficulty[] = ["EASY", "NORMAL", "HARD"];

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  EASY: "やさしい",
  NORMAL: "ふつう",
  HARD: "むずかしい",
};

export const STATUS_LABEL: Record<ReservationStatus, string> = {
  booked: "未受付",
  checked_in: "受付済",
  cancelled: "キャンセル",
};

export interface DayMember {
  reservationId: string;
  partySize: number;
  status: ReservationStatus;
}

export interface DayTeam {
  seatIndex: number;
  difficulty: Difficulty;
  open: boolean;
  filled: number;
  members: DayMember[];
}

export interface DaySlot {
  slotId: string;
  startAtMs: number;
  closed: boolean;
  teams: DayTeam[];
}

/** セッションが切れた。呼び出し側はログイン画面へ戻す。 */
export class StaffUnauthenticatedError extends Error {
  constructor() {
    super("ログインが必要です");
    this.name = "StaffUnauthenticatedError";
  }
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init);
  if (response.status === 401) throw new StaffUnauthenticatedError();
  return response;
}

async function post(path: string, body: unknown): Promise<boolean> {
  const response = await request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return response.ok;
}

export async function fetchDay(date: string): Promise<DaySlot[]> {
  const response = await request(`/api/reserve/staff/day?date=${date}`);
  if (!response.ok) throw new Error("予約状況を取得できません");
  const body = (await response.json()) as { slots: DaySlot[] };
  return body.slots;
}

export function checkIn(reservationId: string): Promise<boolean> {
  return post("/api/reserve/staff/check-in", { reservationId });
}

export function cancelReservation(reservationId: string): Promise<boolean> {
  return post("/api/reserve/staff/cancel", { reservationId });
}

export function bookForWalkIn(input: {
  slotId: string;
  partySize: number;
  difficulty: Difficulty;
}): Promise<boolean> {
  return post("/api/reserve/staff/book", input);
}

export function setSlotClosed(slotId: string, closed: boolean): Promise<boolean> {
  return post("/api/reserve/staff/slot", { slotId, closed });
}

export const EVENT_DAYS = ["2026-11-01", "2026-11-02", "2026-11-03"] as const;

const JST = "Asia/Tokyo";

const timeFormat = new Intl.DateTimeFormat("ja-JP", { timeZone: JST, hour: "2-digit", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("ja-JP", { timeZone: JST, month: "numeric", day: "numeric" });

export function formatTime(startAtMs: number): string {
  return timeFormat.format(startAtMs);
}

export function formatDate(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return dateFormat.format(Date.UTC(year, month - 1, date, 3));
}

/** 今日が開催日ならその日、そうでなければ初日。JSTの暦日で判断する。 */
export function defaultDay(now = new Date()): string {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: JST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return (EVENT_DAYS as readonly string[]).includes(today) ? today : EVENT_DAYS[0];
}
