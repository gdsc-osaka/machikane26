"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { useStaffAuth } from "@/features/staff/components/StaffAuthGate";
import { StaffNav } from "@/features/staff/components/StaffNav";
import {
  bookForWalkIn,
  cancelReservation,
  checkIn,
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  fetchDay,
  formatDate,
  formatTime,
  setSlotClosed,
  STATUS_LABEL,
  StaffUnauthenticatedError,
  todayInJst,
  type DaySlot,
  type DayTeam,
  type Difficulty,
} from "./api";

const POLL_INTERVAL_MS = 15_000;
const TEAM_SEATS = 4;

const STATUS_TONE = {
  booked: "amber",
  checked_in: "green",
  cancelled: "dim",
} as const;

export function ReserveBoard() {
  const { requireLogin } = useStaffAuth();
  const [day, setDay] = useState(() => todayInJst());
  const [days, setDays] = useState<string[]>([]);
  const [slots, setSlots] = useState<DaySlot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  /** 操作のあとに台帳を取り直すための合図。増やすとポーリングの effect が走り直す。 */
  const [refreshToken, setRefreshToken] = useState(0);

  // 前の応答を待ってから次を投げる。StaffSessionProvider のポーリングと同じ形。
  // 日付を切り替えたら古い応答は捨てる。取り違えたまま受付・キャンセルすると実害が出る。
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const ledger = await fetchDay(day);
        if (stopped) return;
        setDays(ledger.days);
        setSlots(ledger.slots);
        setError(null);
        // 開催日以外を見ていたら初日へ寄せる（今日が開催期間外のとき）。
        if (ledger.days.length > 0 && !ledger.days.includes(day)) setDay(ledger.days[0]);
      } catch (cause) {
        if (stopped) return;
        if (cause instanceof StaffUnauthenticatedError) {
          requireLogin();
          return;
        }
        setError("予約状況を取得できません。通信を確認してください。");
      }
    }
    async function poll() {
      await load();
      if (!stopped) timer = setTimeout(poll, POLL_INTERVAL_MS);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [day, refreshToken, requireLogin]);

  const run = async (operation: () => Promise<boolean>, success: string, failure: string) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const ok = await operation();
      setMessage(ok ? success : failure);
      setRefreshToken((token) => token + 1);
    } catch (cause) {
      if (cause instanceof StaffUnauthenticatedError) {
        requireLogin();
        return;
      }
      setMessage("操作できませんでした。もう一度お試しください。");
    } finally {
      setBusy(false);
    }
  };

  const submitCheckIn = () => {
    const reservationId = code.trim().toUpperCase();
    if (reservationId === "") return;
    void run(
      async () => {
        const ok = await checkIn(reservationId);
        if (ok) setCode("");
        return ok;
      },
      `${reservationId} を受付しました。`,
      `${reservationId} は見つかりません。番号を確認してください。`,
    );
  };

  return (
    <>
    <StaffNav />
    <div className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-lg font-semibold tracking-tight text-white">予約台帳</h1>
        <div className="flex flex-wrap gap-2">
          {days.map((candidate) => (
            <button
              key={candidate}
              type="button"
              aria-pressed={day === candidate}
              onClick={() => {
                if (candidate === day) return;
                setDay(candidate);
                // 切り替え中に前の日の表を触らせない。読み込み表示に戻す。
                setSlots(null);
                setMessage(null);
              }}
              className={`min-h-[40px] rounded border px-4 text-sm font-semibold transition ${
                day === candidate
                  ? "border-signal-cyan/50 bg-signal-cyan/10 text-signal-cyan"
                  : "border-base-line bg-base-panel text-signal-dim hover:text-white"
              }`}
            >
              {formatDate(candidate)}
            </button>
          ))}
        </div>
      </header>

      <section className="flex flex-col gap-2 rounded-panel border border-base-line bg-base-panel p-4">
        <h2 className="text-sm font-semibold text-white">受付（チェックイン）</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={code}
            onChange={(event) => setCode(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") submitCheckIn();
            }}
            placeholder="予約番号"
            aria-label="予約番号"
            autoCapitalize="characters"
            className="min-h-[44px] w-44 rounded border border-base-line bg-base-panel2 px-3 font-mono text-base tracking-[0.2em] text-white uppercase placeholder:text-signal-dim placeholder:tracking-normal focus:border-signal-cyan focus:outline-none"
          />
          <button
            type="button"
            onClick={submitCheckIn}
            disabled={busy || code.trim() === ""}
            className="min-h-[44px] rounded border border-signal-green/40 bg-signal-green/10 px-5 text-sm font-semibold text-signal-green transition hover:bg-signal-green/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            受付する
          </button>
        </div>
        {message !== null ? (
          <p role="status" className="text-sm text-signal-cyan">
            {message}
          </p>
        ) : null}
      </section>

      {error !== null ? (
        <p role="alert" className="rounded border border-signal-red/40 bg-signal-red/10 px-4 py-3 text-sm text-signal-red">
          {error}
        </p>
      ) : null}

      {slots === null ? (
        <p className="text-sm text-signal-dim">読み込んでいます…</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {slots.map((slot) => (
            <SlotRow key={slot.slotId} slot={slot} busy={busy} onRun={run} />
          ))}
        </ul>
      )}
    </div>
    </>
  );
}

function SlotRow({
  slot,
  busy,
  onRun,
}: {
  slot: DaySlot;
  busy: boolean;
  onRun: (operation: () => Promise<boolean>, success: string, failure: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const total = slot.teams.reduce((sum, team) => sum + team.filled, 0);

  return (
    <li className="rounded-panel border border-base-line bg-base-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-base-line px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="font-mono text-base font-semibold text-white tabular-nums">
            {formatTime(slot.startAtMs)}
          </span>
          <Badge tone={slot.closed ? "red" : total === 0 ? "dim" : "cyan"}>
            {slot.closed ? "閉鎖中" : `${slot.teams.length}/${TEAM_SEATS}チーム・${total}名`}
          </Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || slot.closed}
            onClick={() => setAdding((open) => !open)}
            className="min-h-[36px] rounded border border-base-line bg-base-panel2 px-3 text-xs font-semibold text-signal-dim transition hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            この枠に追加
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              onRun(
                () => setSlotClosed(slot.slotId, !slot.closed),
                slot.closed ? "枠を開けました。" : "枠を閉じました。",
                "枠の状態を変えられませんでした。",
              )
            }
            className="min-h-[36px] rounded border border-base-line bg-base-panel2 px-3 text-xs font-semibold text-signal-dim transition hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            {slot.closed ? "枠を開ける" : "枠を閉じる"}
          </button>
        </div>
      </div>

      {adding ? (
        <WalkInForm
          slotId={slot.slotId}
          busy={busy}
          onSubmit={(input) => {
            setAdding(false);
            onRun(() => bookForWalkIn(input), "予約を追加しました。", "この枠には追加できません。");
          }}
        />
      ) : null}

      {slot.teams.length === 0 ? (
        <p className="px-4 py-3 text-xs text-signal-dim">予約はありません。</p>
      ) : (
        <ul className="divide-y divide-base-line">
          {slot.teams.map((team) => (
            <TeamRow key={team.seatIndex} team={team} busy={busy} onRun={onRun} />
          ))}
        </ul>
      )}
    </li>
  );
}

function TeamRow({
  team,
  busy,
  onRun,
}: {
  team: DayTeam;
  busy: boolean;
  onRun: (operation: () => Promise<boolean>, success: string, failure: string) => void;
}) {
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs text-signal-dim">席{team.seatIndex + 1}</span>
        <Badge tone="cyan">{DIFFICULTY_LABEL[team.difficulty]}</Badge>
        <span className="text-sm text-white">{team.filled}名</span>
        {team.open ? <span className="text-xs text-signal-dim">相席可</span> : null}
      </div>
      <ul className="flex flex-col gap-1">
        {team.members.map((member) => (
          <li key={member.reservationId} className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm tracking-[0.15em] text-white">{member.reservationId}</span>
            <span className="text-xs text-signal-dim">{member.partySize}名</span>
            <Badge tone={STATUS_TONE[member.status]}>{STATUS_LABEL[member.status]}</Badge>
            {member.status === "cancelled" ? null : (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onRun(
                    () => cancelReservation(member.reservationId),
                    `${member.reservationId} をキャンセルしました。`,
                    `${member.reservationId} をキャンセルできませんでした。`,
                  )
                }
                className="min-h-[32px] rounded border border-signal-red/40 px-2 text-xs text-signal-red transition hover:bg-signal-red/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                キャンセル
              </button>
            )}
          </li>
        ))}
      </ul>
    </li>
  );
}

function WalkInForm({
  slotId,
  busy,
  onSubmit,
}: {
  slotId: string;
  busy: boolean;
  onSubmit: (input: { slotId: string; partySize: number; difficulty: Difficulty }) => void;
}) {
  const [partySize, setPartySize] = useState(2);
  const [difficulty, setDifficulty] = useState<Difficulty>("NORMAL");

  return (
    <div className="flex flex-wrap items-end gap-3 border-b border-base-line bg-base-panel2/60 px-4 py-3">
      <label className="flex flex-col gap-1 text-xs text-signal-dim">
        人数
        <select
          value={partySize}
          onChange={(event) => setPartySize(Number(event.target.value))}
          className="min-h-[40px] rounded border border-base-line bg-base-panel px-2 text-sm text-white"
        >
          {[1, 2, 3, 4, 5, 6].map((size) => (
            <option key={size} value={size}>
              {size}名
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-signal-dim">
        難易度
        <select
          value={difficulty}
          onChange={(event) => setDifficulty(event.target.value as Difficulty)}
          className="min-h-[40px] rounded border border-base-line bg-base-panel px-2 text-sm text-white"
        >
          {DIFFICULTIES.map((level) => (
            <option key={level} value={level}>
              {DIFFICULTY_LABEL[level]}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={() => onSubmit({ slotId, partySize, difficulty })}
        className="min-h-[40px] rounded border border-signal-cyan/40 bg-signal-cyan/10 px-4 text-sm font-semibold text-signal-cyan transition hover:bg-signal-cyan/20 disabled:cursor-not-allowed disabled:opacity-40"
      >
        追加する
      </button>
    </div>
  );
}
