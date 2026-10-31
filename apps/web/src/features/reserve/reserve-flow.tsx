"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActionButton,
  Card,
  PageHeading,
  StatusChip,
  SubButton,
  SunkenPanel,
  subButtonClass,
} from "@/app/(participant)/_components/ui";
import { MapPinIcon } from "@/app/(participant)/_components/icons";
import {
  book,
  cancel,
  clearTicket,
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  DIFFICULTY_NOTE,
  fetchAvailability,
  formatDate,
  formatTime,
  lookup,
  readTicket,
  ReserveUnavailableError,
  saveTicket,
  type Difficulty,
  type ReservationDetail,
  type SlotAvailability,
} from "./api";

const PARTY_SIZES = [1, 2, 3, 4, 5, 6] as const;

/** 会場の場所（Google マップ）。予約する前にも、当日に完了画面からも開けるようにする。 */
const VENUE_MAP_URL = "https://maps.app.goo.gl/PsTrZUjiTsZFBuAf7";

/** 席が足りず入れない理由は、来場者が次に取れる行動が分かる言葉で出す。 */
const UNAVAILABLE_LABEL = {
  full: "満席",
  closed: "受付していません",
  past: "受付終了",
} as const;

type Stage = "choose" | "slots" | "done";

export function ReserveFlow() {
  const [stage, setStage] = useState<Stage>("choose");
  const [restoring, setRestoring] = useState(true);
  const [partySize, setPartySize] = useState<number | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null);
  const [slots, setSlots] = useState<SlotAvailability[] | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReservationDetail | null>(null);
  // 枠を押しただけでは予約しない。確認してから送る。
  const [pending, setPending] = useState<SlotAvailability | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  /**
   * 予約システムに繋がらないときだけ「会場受付へ」の画面にする。
   * それ以外の想定外の失敗は、同じ画面のまま伝えてやり直してもらう。
   * 握り潰すと、押しても何も起きない画面になる。
   */
  const reportFailure = (error: unknown) => {
    if (error instanceof ReserveUnavailableError) {
      setUnavailable(true);
      return;
    }
    setNotice("うまく処理できませんでした。もう一度お試しください。");
  };

  // 再訪したとき、控えが生きていれば完了画面へ戻す。
  // localStorage はブラウザにしか無いので、描画中ではなく effect の中で読む。
  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      const ticket = readTicket();
      try {
        const found = ticket === null ? null : await lookup(ticket);
        if (cancelled) return;
        if (ticket !== null && found === null) clearTicket();
        if (found !== null) {
          setDetail(found);
          setStage("done");
        }
      } catch (error) {
        // 繋がらないときだけ「会場受付へ」にする。使えない控えはここまでに捨てている。
        if (!cancelled && error instanceof ReserveUnavailableError) setUnavailable(true);
      } finally {
        if (!cancelled) setRestoring(false);
      }
    };
    void restore();
    return () => {
      cancelled = true;
    };
  }, []);

  const days = useMemo(() => {
    if (slots === null) return [];
    return [...new Set(slots.map((slot) => slot.day))];
  }, [slots]);

  const loadSlots = useCallback(async (size: number, level: Difficulty) => {
    const list = await fetchAvailability(size, level);
    setSlots(list);
    setDay((current) => current ?? list[0]?.day ?? null);
  }, []);

  const showSlots = async () => {
    if (partySize === null || difficulty === null) return;
    setBusy(true);
    setNotice(null);
    try {
      await loadSlots(partySize, difficulty);
      setStage("slots");
    } catch (error) {
      reportFailure(error);
    } finally {
      setBusy(false);
    }
  };

  const reserve = async (slotId: string) => {
    if (partySize === null || difficulty === null || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await book({ slotId, partySize, difficulty });
      if (!result.ok) {
        setPending(null);
        if (result.reason === "RATE_LIMITED") {
          // 障害ではない。同じ枠をそのまま選び直せる。
          setNotice("操作が続いています。1分ほどおいてから、もう一度お試しください。");
          return;
        }
        // 競合でこの枠が埋まった。最新の空き状況に取り直して選び直してもらう。
        setNotice(
          result.reason === "FULL"
            ? "この枠は埋まりました。別の枠を選んでください。"
            : "この枠は受け付けられなくなりました。別の枠を選んでください。",
        );
        await loadSlots(partySize, difficulty);
        return;
      }
      saveTicket({ reservationId: result.reservationId, cancelToken: result.cancelToken });
      setDetail({
        reservationId: result.reservationId,
        slotId: result.slotId,
        partySize: result.partySize,
        difficulty: result.difficulty,
        status: "booked",
      });
      setPending(null);
      setStage("done");
    } catch (error) {
      reportFailure(error);
    } finally {
      setBusy(false);
    }
  };

  /** 予約を持っていない状態へ戻す。キャンセル後と、無効な控えを捨てるときに使う。 */
  const startOver = (message: string | null) => {
    clearTicket();
    setDetail(null);
    setSlots(null);
    setDay(null);
    setPartySize(null);
    setDifficulty(null);
    setPending(null);
    setStage("choose");
    setNotice(message);
  };

  const cancelReservation = async () => {
    const ticket = readTicket();
    if (ticket === null || busy) return;
    setBusy(true);
    try {
      // 失敗したのに「キャンセルしました」と言って控えを消すと、取り消せたのか
      // 分からないまま手元の予約番号も失う。結果で分ける。
      if (await cancel(ticket)) {
        startOver("予約をキャンセルしました。");
        return;
      }
      setNotice("この予約は見つかりませんでした。受付でお問い合わせください。");
    } catch (error) {
      reportFailure(error);
    } finally {
      setBusy(false);
    }
  };

  if (unavailable) {
    return (
      <section className="flex flex-col gap-4">
        <PageHeading
          eyebrow="RESERVATION"
          title="予約を受け付けられません"
          description={["現在オンラインでの予約を受け付けられません。", "会場受付へお越しください。"]}
        />
        {/* 一度の通信失敗で行き止まりにしない。電波が戻れば同じ端末から続けられる。 */}
        <button
          type="button"
          onClick={() => {
            setUnavailable(false);
            setNotice(null);
          }}
          className={`${subButtonClass} mx-auto`}
        >
          もう一度試す
        </button>
        <VenueMapButton />
      </section>
    );
  }

  if (restoring) {
    return (
      <section className="flex flex-col gap-4">
        <PageHeading eyebrow="RESERVATION" title="参加予約" description={["予約の状況を確認しています。"]} />
      </section>
    );
  }

  if (stage === "done" && detail !== null) {
    return (
      <CompletedReservation
        detail={detail}
        busy={busy}
        notice={notice}
        onCancel={cancelReservation}
        onStartOver={() => startOver(null)}
      />
    );
  }

  return (
    <section className="flex flex-col gap-5">
      <PageHeading
        eyebrow="RESERVATION"
        title="参加予約"
        description={["人数と難易度を選ぶと、空いている時間が表示されます。"]}
      />
      <VenueMapButton />

      {notice !== null ? (
        <SunkenPanel role="status" className="px-4 py-3 text-sub text-text-on-sub">
          {notice}
        </SunkenPanel>
      ) : null}

      <Card className="flex flex-col gap-3 p-4">
        <h2 className="text-sub font-bold tracking-[0.04em] text-text-strong">人数</h2>
        <div className="grid grid-cols-6 gap-2">
          {PARTY_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={partySize === size}
              onClick={() => {
                setPartySize(size);
                setStage("choose");
              }}
              className={`min-h-[48px] rounded-chip border text-body font-bold transition ${
                partySize === size
                  ? "border-accent bg-accent/20 text-text-strong"
                  : "border-line bg-surface-sunken text-text-muted hover:border-line-chip"
              }`}
            >
              {size}
            </button>
          ))}
        </div>
        <p className="text-caption text-text-faint">
          7名以上の場合は、分けてご予約ください。3名以下のご予約は、同じ難易度の別のグループと
          同じチームになることがあります。
        </p>
      </Card>

      <Card className="flex flex-col gap-3 p-4">
        <h2 className="text-sub font-bold tracking-[0.04em] text-text-strong">難易度</h2>
        <div className="flex flex-col gap-2">
          {DIFFICULTIES.map((level) => (
            <button
              key={level}
              type="button"
              aria-pressed={difficulty === level}
              onClick={() => {
                setDifficulty(level);
                setStage("choose");
              }}
              className={`flex min-h-[56px] flex-col items-start justify-center rounded-chip border px-4 py-2 text-left transition ${
                difficulty === level
                  ? "border-accent bg-accent/20"
                  : "border-line bg-surface-sunken hover:border-line-chip"
              }`}
            >
              <span className="text-body font-bold text-text-strong">
                {DIFFICULTY_LABEL[level]}
                <span className="ml-2 text-caption font-normal tracking-[0.12em] text-accent">{level}</span>
              </span>
              <span className="text-caption text-text-muted">{DIFFICULTY_NOTE[level]}</span>
            </button>
          ))}
        </div>
      </Card>

      {stage === "slots" && slots !== null ? (
        <>
          <SlotPicker
            slots={slots}
            days={days}
            day={day}
            busy={busy}
            onSelectDay={setDay}
            onPick={setPending}
          />
          {pending !== null && partySize !== null && difficulty !== null ? (
            <ConfirmDialog
              slot={pending}
              partySize={partySize}
              difficulty={difficulty}
              busy={busy}
              onConfirm={() => reserve(pending.slotId)}
              onCancel={() => setPending(null)}
            />
          ) : null}
        </>
      ) : (
        <ActionButton
          state={busy ? "busy" : partySize === null || difficulty === null ? "disabled" : "ready"}
          onClick={showSlots}
        >
          {partySize === null
            ? "人数を選んでください"
            : difficulty === null
              ? "難易度を選んでください"
              : "空いている時間を見る"}
        </ActionButton>
      )}
    </section>
  );
}

function SlotPicker({
  slots,
  days,
  day,
  busy,
  onSelectDay,
  onPick,
}: {
  slots: SlotAvailability[];
  days: string[];
  day: string | null;
  busy: boolean;
  onSelectDay: (day: string) => void;
  /** 選ぶだけ。実際に送るのは確認のあと。 */
  onPick: (slot: SlotAvailability) => void;
}) {
  const shown = slots.filter((slot) => slot.day === day);

  return (
    <Card className="flex flex-col gap-3 p-4">
      <h2 className="text-sub font-bold tracking-[0.04em] text-text-strong">時間を選ぶ</h2>

      <div className="flex gap-2">
        {days.map((candidate) => (
          <button
            key={candidate}
            type="button"
            aria-pressed={day === candidate}
            onClick={() => onSelectDay(candidate)}
            className={`min-h-[40px] flex-1 rounded-chip border px-2 text-label font-bold transition ${
              day === candidate
                ? "border-accent bg-accent/20 text-text-strong"
                : "border-line bg-surface-sunken text-text-muted hover:border-line-chip"
            }`}
          >
            {formatDate(candidate)}
          </button>
        ))}
      </div>

      <ul className="flex flex-col gap-2">
        {shown.map((slot) => {
          const selectable = slot.state === "open" || slot.state === "few";
          return (
            <li key={slot.slotId}>
              <button
                type="button"
                disabled={!selectable || busy}
                onClick={() => onPick(slot)}
                className={`flex min-h-[52px] w-full items-center justify-between gap-3 rounded-chip border px-4 py-2 text-left transition ${
                  selectable
                    ? "border-line-chip bg-surface-sunken hover:border-accent hover:bg-accent/10 active:scale-[0.99]"
                    : "cursor-not-allowed border-line-soft bg-surface-sunken/50"
                }`}
              >
                <span
                  className={`text-body font-bold tabular-nums ${
                    selectable ? "text-text-strong" : "text-text-faint"
                  }`}
                >
                  {formatTime(slot.startAtMs)}
                </span>
                {slot.state === "open" ? (
                  <StatusChip tone="success">空きあり</StatusChip>
                ) : slot.state === "few" ? (
                  <StatusChip tone="warning">残りわずか</StatusChip>
                ) : (
                  <StatusChip tone="neutral">{UNAVAILABLE_LABEL[slot.state]}</StatusChip>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/**
 * 枠を押してから予約を送るまでのワンクッション。押し間違いをここで止める。
 * 背景を押しても閉じられるが、確定は「予約する」だけにする。
 */
function ConfirmDialog({
  slot,
  partySize,
  difficulty,
  busy,
  onConfirm,
  onCancel,
}: {
  slot: SlotAvailability;
  partySize: number;
  difficulty: Difficulty;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    confirmRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onCancel]);

  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-bg-bottom/80 px-4 pb-6 pt-16 backdrop-blur-sm sm:items-center">
      <button
        type="button"
        aria-label="閉じる"
        tabIndex={-1}
        disabled={busy}
        onClick={onCancel}
        className="absolute inset-0 cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        className="relative w-full max-w-[361px] rounded-card border border-line bg-surface p-5 shadow-card"
      >
        <h2 id="confirm-title" className="text-sub font-bold tracking-[0.04em] text-text-strong">
          この時間帯でよろしいですか？
        </h2>

        <div className="mt-3 flex flex-col gap-2 rounded-chip border border-line-sunken bg-surface-sunken px-4 py-3">
          <Row label="日時" value={`${formatDate(slot.day)} ${formatTime(slot.startAtMs)}`} />
          <Row label="難易度" value={DIFFICULTY_LABEL[difficulty]} />
          <Row label="人数" value={`${partySize}名`} />
        </div>

        <p className="mt-3 text-caption text-text-muted">
          予約すると予約番号が表示されます。料金は当日、受付でお支払いください。
        </p>

        <div className="mt-4 flex flex-col gap-2">
          <ActionButton state={busy ? "busy" : "ready"} onClick={onConfirm}>
            この時間で予約する
          </ActionButton>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className={`${subButtonClass} mx-auto disabled:cursor-not-allowed disabled:opacity-50`}
          >
            選び直す
          </button>
        </div>
      </div>
    </div>
  );
}

function CompletedReservation({
  detail,
  busy,
  notice,
  onCancel,
  onStartOver,
}: {
  detail: ReservationDetail;
  busy: boolean;
  /** キャンセルに失敗したときなど、この画面で起きたことを伝える。 */
  notice: string | null;
  onCancel: () => void;
  /** 控えを捨てて最初から選び直す。キャンセル済みの行き止まりを避けるために要る。 */
  onStartOver: () => void;
}) {
  const startAtMs = slotStartMs(detail.slotId);

  return (
    <section className="flex flex-col gap-5">
      {notice !== null ? (
        <SunkenPanel role="status" className="px-4 py-3 text-sub text-text-on-sub">
          {notice}
        </SunkenPanel>
      ) : null}
      <PageHeading
        eyebrow="RESERVED"
        title={detail.status === "cancelled" ? "キャンセル済み" : "予約が完了しました"}
        description={
          detail.status === "cancelled"
            ? ["この予約はキャンセルされています。"]
            : ["当日は、この予約番号を受付でお伝えください。"]
        }
      />

      <Card className="flex flex-col items-center gap-1 p-5">
        <p className="text-caption font-bold tracking-[0.25em] text-accent">予約番号</p>
        <p className="text-h1-lg font-extrabold tracking-[0.3em] text-text-strong tabular-nums">
          {detail.reservationId}
        </p>
      </Card>

      <Card className="flex flex-col gap-2 p-4">
        <Row label="日時" value={`${formatDate(dayOf(detail.slotId))} ${formatTime(startAtMs)}`} />
        <Row label="難易度" value={DIFFICULTY_LABEL[detail.difficulty]} />
        <Row label="人数" value={`${detail.partySize}名`} />
      </Card>

      {detail.status === "cancelled" ? (
        // スタッフがキャンセルした場合もここに来る。控えが残ったままだと再予約できない。
        <button type="button" onClick={onStartOver} className={`${subButtonClass} mx-auto`}>
          新しく予約する
        </button>
      ) : (
        <>
          <VenueMapButton />

          <SunkenPanel role="status" className="flex flex-col gap-2 px-4 py-3">
            <p className="text-sub font-bold text-text-strong">料金は当日、受付でお支払いください。</p>
            <p className="text-sub font-bold text-warning">
              来られなくなった場合は、必ずこの画面からキャンセルしてください。
            </p>
          </SunkenPanel>

          {detail.status === "checked_in" ? (
            <p className="text-center text-caption text-text-muted">
              受付が済んでいます。変更は受付スタッフへお申し付けください。
            </p>
          ) : (
            <button type="button" onClick={onCancel} disabled={busy} className={`${subButtonClass} mx-auto`}>
              {busy ? "処理しています" : "予約をキャンセルする"}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function VenueMapButton() {
  return (
    <SubButton href={VENUE_MAP_URL} external icon={<MapPinIcon className="h-4 w-[13px]" />}>
      会場の場所を地図で見る
    </SubButton>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-label font-bold tracking-[0.08em] text-text-faint">{label}</span>
      <span className="text-body font-bold text-text-strong">{value}</span>
    </div>
  );
}

// `slotId` は `YYYYMMDD-HHMM` のJST壁時計。表示のために UTC エポックへ直す。
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function dayOf(slotId: string): string {
  return `${slotId.slice(0, 4)}-${slotId.slice(4, 6)}-${slotId.slice(6, 8)}`;
}

function slotStartMs(slotId: string): number {
  const year = Number(slotId.slice(0, 4));
  const month = Number(slotId.slice(4, 6));
  const date = Number(slotId.slice(6, 8));
  const hour = Number(slotId.slice(9, 11));
  const minute = Number(slotId.slice(11, 13));
  return Date.UTC(year, month - 1, date, hour, minute) - JST_OFFSET_MS;
}
