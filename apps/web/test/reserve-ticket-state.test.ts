import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf, slotStartMs, ticketState } from "../src/features/reserve/ticket-state.ts";

test("slotStartMs は JST の壁時計を UTC エポックへ直す", () => {
  assert.equal(slotStartMs("20261102-1400"), Date.UTC(2026, 10, 2, 5, 0));
  assert.equal(dayOf("20261102-1400"), "2026-11-02");
});

test("期限内で受付前の予約は有効", () => {
  assert.equal(ticketState({ status: "booked", expired: false }), "active");
});

test("期限内で受付済みの予約は変更できない", () => {
  assert.equal(ticketState({ status: "checked_in", expired: false }), "checked_in");
});

test("期限が過ぎれば、受付済みでも受付前でも新しく予約できる", () => {
  assert.equal(ticketState({ status: "booked", expired: true }), "expired");
  assert.equal(ticketState({ status: "checked_in", expired: true }), "expired");
});

test("キャンセル済みは期限に関係なくキャンセル済み", () => {
  assert.equal(ticketState({ status: "cancelled", expired: false }), "cancelled");
  assert.equal(ticketState({ status: "cancelled", expired: true }), "cancelled");
});
