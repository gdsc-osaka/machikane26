// 端末に残った予約の控えを、完了画面でどう扱うかの判定。
import type { ReservationDetail } from "./api";

/**
 * 予約は端末ごとに期限内1件まで。期限は枠の開始から10分後で、サーバーが判定する。
 *
 * - active: 期限内で受付前。キャンセルと、別の時間への変更ができる
 * - checked_in: 期限内で受付済み。本人からは変更できず、期限が過ぎるまで次の予約も取れない
 * - expired: 期限切れ。前の予約はそのままにして、新しく予約できる
 * - cancelled: キャンセル済み。新しく予約できる
 */
export type TicketState = "active" | "checked_in" | "expired" | "cancelled";

export function ticketState(detail: Pick<ReservationDetail, "status" | "expired">): TicketState {
  if (detail.status === "cancelled") return "cancelled";
  if (detail.expired) return "expired";
  return detail.status === "checked_in" ? "checked_in" : "active";
}

// `slotId` は `YYYYMMDD-HHMM` のJST壁時計。表示のために UTC エポックへ直す。
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function slotStartMs(slotId: string): number {
  const year = Number(slotId.slice(0, 4));
  const month = Number(slotId.slice(4, 6));
  const date = Number(slotId.slice(6, 8));
  const hour = Number(slotId.slice(9, 11));
  const minute = Number(slotId.slice(11, 13));
  return Date.UTC(year, month - 1, date, hour, minute) - JST_OFFSET_MS;
}

export function dayOf(slotId: string): string {
  return `${slotId.slice(0, 4)}-${slotId.slice(4, 6)}-${slotId.slice(6, 8)}`;
}
