// 予約APIの呼び出しと、予約の控えのブラウザ保存。
// ゲーム側の認証(参加者Cookie)とは無関係で、Cookieを送りも受けもしない。

export type Difficulty = "EASY" | "NORMAL" | "HARD";

export const DIFFICULTIES: readonly Difficulty[] = ["EASY", "NORMAL", "HARD"];

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  EASY: "やさしい",
  NORMAL: "普通",
  HARD: "非常に難しい",
};

export const DIFFICULTY_NOTE: Record<Difficulty, string> = {
  EASY: "謎解きがはじめての方へ",
  NORMAL: "ほどよく歯ごたえのある難易度",
  HARD: "非常に自信のある方・解ききれなくても良い方へ",
};

export type AvailabilityState = "open" | "few" | "full" | "closed" | "past";

export interface SlotAvailability {
  slotId: string;
  day: string;
  startAtMs: number;
  state: AvailabilityState;
  remainingSeats: number;
}

export interface Ticket {
  reservationId: string;
  cancelToken: string;
}

export interface ReservationDetail {
  reservationId: string;
  slotId: string;
  partySize: number;
  difficulty: Difficulty;
  status: "booked" | "checked_in" | "cancelled";
  /** 枠の開始から10分を過ぎた。サーバーの時刻で判定した値で、端末の時計は使わない。 */
  expired: boolean;
}

export interface BookSuccess extends Ticket {
  ok: true;
  slotId: string;
  partySize: number;
  difficulty: Difficulty;
  /** 端末に残っていた予約と入れ替えた場合、キャンセルされた前の予約番号。 */
  replacedReservationId?: string;
}

/** 枠が埋まった・受付が終わった等、やり直しを促す拒否。 */
export interface BookRefused {
  ok: false;
  /** RATE_LIMITED は短時間に送りすぎ。時間をおけば同じ操作が通る。 */
  /** CHECKED_IN は端末に受付済みで期限内の予約がある。期限が過ぎるまで次の予約を取れない。 */
  reason: "PARTY_SIZE" | "FULL" | "CLOSED" | "PAST" | "UNKNOWN_SLOT" | "RATE_LIMITED" | "CHECKED_IN";
}

/** 予約システムそのものに繋がらない。現地受付へ案内する。 */
export class ReserveUnavailableError extends Error {
  constructor() {
    super("予約を受け付けられません");
    this.name = "ReserveUnavailableError";
  }
}

async function postJson(path: string, body: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ReserveUnavailableError();
  }
  if (response.status >= 500) throw new ReserveUnavailableError();
  return response;
}

export async function fetchAvailability(
  size: number,
  difficulty: Difficulty,
): Promise<SlotAvailability[]> {
  let response: Response;
  try {
    response = await fetch(`/api/reserve/availability?size=${size}&difficulty=${difficulty}`);
  } catch {
    throw new ReserveUnavailableError();
  }
  // 4xx はこちらの問い合わせ方の誤りで、予約システムの障害ではない。
  // ここで一緒にすると、入力の不備が「会場受付へ」の画面に化ける。
  if (response.status >= 500) throw new ReserveUnavailableError();
  if (!response.ok) throw new Error(`availability failed: ${response.status}`);
  const body = (await response.json()) as { slots: SlotAvailability[] };
  return body.slots;
}

/**
 * 予約は端末ごとに期限内1件まで。端末に控えがあれば必ず `replaces` で一緒に送り、
 * サーバーが入れ替え（前の予約のキャンセル）か拒否かを決める。前の予約のキャンセルと
 * 新しい予約を別々に送ると、新しい枠が埋まっていたときに両方を失う。
 */
export async function book(input: {
  slotId: string;
  partySize: number;
  difficulty: Difficulty;
  replaces?: Ticket;
}): Promise<BookSuccess | BookRefused> {
  const response = await postJson("/api/reserve/book", input);
  if (response.status === 409) {
    const body = (await response.json()) as { reason: BookRefused["reason"] };
    return { ok: false, reason: body.reason };
  }
  // 送りすぎ。障害ではないので、時間をおけば同じ操作が通ると伝える。
  if (response.status === 429) return { ok: false, reason: "RATE_LIMITED" };
  if (!response.ok) throw new ReserveUnavailableError();
  return (await response.json()) as BookSuccess;
}

/** 控えが無効（キャンセル済みで記録も消えた等）なら null。 */
export async function lookup(ticket: Ticket): Promise<ReservationDetail | null> {
  const response = await postJson("/api/reserve/lookup", ticket);
  // ここへ来る時点で 5xx は postJson が障害として投げている。残る失敗は「この控えでは
  // 引けない」で、障害と混ぜると壊れた控えを消すきっかけが無くなり、
  // 「会場受付へ」の画面から永久に抜けられなくなる。
  if (!response.ok) return null;
  return (await response.json()) as ReservationDetail;
}

export async function cancel(ticket: Ticket): Promise<boolean> {
  const response = await postJson("/api/reserve/cancel", ticket);
  return response.ok;
}

// 控えの保存。使えない環境（プライベートウィンドウ等）でも予約自体は成立させるため、
// 読み書きの失敗は無視する。予約番号は必ず画面にも文字として出す。
const TICKET_KEY = "machikane26.reservation";

export function saveTicket(ticket: Ticket): void {
  try {
    window.localStorage.setItem(TICKET_KEY, JSON.stringify(ticket));
  } catch {
    // 保存できなくても画面の予約番号で足りる
  }
}

export function readTicket(): Ticket | null {
  try {
    const raw = window.localStorage.getItem(TICKET_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { reservationId, cancelToken } = parsed as Partial<Ticket>;
    if (typeof reservationId !== "string" || typeof cancelToken !== "string") return null;
    return { reservationId, cancelToken };
  } catch {
    return null;
  }
}

export function clearTicket(): void {
  try {
    window.localStorage.removeItem(TICKET_KEY);
  } catch {
    // 消せなくても次の照会で無効と分かる
  }
}

// 表示はすべてJST。端末のタイムゾーンに左右されない。
const JST = "Asia/Tokyo";

const timeFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: JST,
  hour: "2-digit",
  minute: "2-digit",
});

const dateFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: JST,
  month: "numeric",
  day: "numeric",
  weekday: "short",
});

export function formatTime(startAtMs: number): string {
  return timeFormat.format(startAtMs);
}

export function formatDate(day: string): string {
  // `YYYY-MM-DD` はJSTの暦日。JSTの正午を使えば、どの地域で見ても同じ日付になる。
  const [year, month, date] = day.split("-").map(Number);
  return dateFormat.format(Date.UTC(year, month - 1, date, 3));
}
