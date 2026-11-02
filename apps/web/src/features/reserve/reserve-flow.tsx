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
  type Ticket,
} from "./api";
import { dayOf, slotStartMs, ticketState, type TicketState } from "./ticket-state";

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
   * 画面に出している予約（`detail`）の控え。キャンセルや変更ではこれを送り、localStorage を
   * 読み直さない。保存できない環境でも同じ画面の中では使えるようにするためと、別のタブが
   * localStorage を書き換えても、画面に出していない予約を取り消さないため。
   */
  const [ticket, setTicket] = useState<Ticket | null>(null);
  /** 別の時間へ変更している最中の、いまの予約。新しい予約が取れたときにサーバーがキャンセルする。 */
  const [replacing, setReplacing] = useState<ReservationDetail | null>(null);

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
        if (ticket !== null && found !== null) {
          setTicket(ticket);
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

  /**
   * 新しく予約する前に、別のタブなどでこの端末に期限内の予約ができていないかを確かめる。
   * あればその完了画面へ移って true を返す。使えない控えはここで捨てる。
   */
  const showActiveReservation = async (): Promise<boolean> => {
    const stored = readTicket();
    if (stored === null) return false;
    const found = await lookup(stored);
    if (found === null) {
      clearTicket();
      return false;
    }
    const state = ticketState(found);
    if (state !== "active" && state !== "checked_in") return false;
    setPending(null);
    setTicket(stored);
    setDetail(found);
    setStage("done");
    setNotice("この端末には、すでに予約があります。時間を変える場合は「別の時間に変更する」から選び直してください。");
    return true;
  };

  const reserve = async (slotId: string) => {
    if (partySize === null || difficulty === null || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      // 変更のときだけ、画面に出している予約を入れ替え対象として送る。確認画面で
      // 「キャンセルされます」と伝えた予約以外は、黙って取り消さない。
      const replaces = replacing !== null ? ticket : null;
      if (replaces === null && (await showActiveReservation())) return;
      const result = await book({ slotId, partySize, difficulty, ...(replaces === null ? {} : { replaces }) });
      if (!result.ok) {
        setPending(null);
        if (result.reason === "RATE_LIMITED") {
          // 障害ではない。同じ枠をそのまま選び直せる。
          setNotice("操作が続いています。1分ほどおいてから、もう一度お試しください。");
          return;
        }
        if (result.reason === "CHECKED_IN" && replaces !== null) {
          // 変更の途中で受付が済んだ。いまの状態を取り直して完了画面へ戻す。
          const found = await lookup(replaces);
          setReplacing(null);
          if (found !== null) {
            setDetail(found);
            setStage("done");
          }
          setNotice("受付が済んだため、この予約は変更できません。変更は受付スタッフへお申し付けください。");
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
      const saved = { reservationId: result.reservationId, cancelToken: result.cancelToken };
      saveTicket(saved);
      setTicket(saved);
      setDetail({
        reservationId: result.reservationId,
        slotId: result.slotId,
        partySize: result.partySize,
        difficulty: result.difficulty,
        status: "booked",
        expired: false,
      });
      setPending(null);
      setReplacing(null);
      setNotice(
        result.replacedReservationId === undefined
          ? null
          : `前の予約（予約番号 ${result.replacedReservationId}）はキャンセルしました。`,
      );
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
    setTicket(null);
    setDetail(null);
    setSlots(null);
    setDay(null);
    setPartySize(null);
    setDifficulty(null);
    setPending(null);
    setReplacing(null);
    setStage("choose");
    setNotice(message);
  };

  /** いまの予約を残したまま枠を選び直す。キャンセルは新しい予約が取れたときにサーバーが行う。 */
  const startChange = () => {
    if (detail === null || ticket === null || busy) return;
    setReplacing(detail);
    setPartySize(detail.partySize);
    setDifficulty(detail.difficulty);
    setSlots(null);
    setDay(null);
    setPending(null);
    setNotice(null);
    setStage("choose");
  };

  const stopChange = () => {
    setReplacing(null);
    setPending(null);
    setNotice(null);
    setStage("done");
  };

  const cancelReservation = async () => {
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
        onChange={startChange}
        onStartOver={() => startOver(null)}
      />
    );
  }

  return (
    <section className="flex flex-col gap-5">
      <PageHeading
        eyebrow="RESERVATION"
        title={replacing === null ? "参加予約" : "予約の変更"}
        description={["人数と難易度を選ぶと、空いている時間が表示されます。"]}
      />
      {replacing === null ? (
        <VenueMapButton />
      ) : (
        <>
          <SunkenPanel role="status" className="flex flex-col gap-1 px-4 py-3">
            <p className="text-sub font-bold text-text-strong">
              いまの予約（予約番号 {replacing.reservationId}・{describeSlot(replacing.slotId)}）
            </p>
            <p className="text-sub text-text-on-sub">
              新しい予約が取れたときに、自動でキャンセルされます。取れなかったときは、いまの予約がそのまま残ります。
            </p>
          </SunkenPanel>
          <SubButton back onClick={stopChange}>
            変更をやめる
          </SubButton>
        </>
      )}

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
          {/* 改行を文中に入れると、JSX がそこを空白にして日本語の途中に隙間が空く。 */}
          {"7名以上の場合は、あらかじめ6名以下のグループに分かれ、グループごとに代表の方がそれぞれの端末からご予約ください。"}
          {"1台の端末で持てる予約は1件です。"}
          {"3名以下のご予約は、同じ難易度の別のグループと同じチームになることがあります。"}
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
                <span className="ml-2 text-caption font-normal tracking-[0.12em] text-accent">{level === "HARD" ? "very very hard" : level}</span>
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
              replacing={replacing}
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
  replacing,
  busy,
  onConfirm,
  onCancel,
}: {
  slot: SlotAvailability;
  partySize: number;
  difficulty: Difficulty;
  /** 変更中なら、新しい予約と引き換えにキャンセルされる予約。 */
  replacing: ReservationDetail | null;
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

        {replacing !== null ? (
          <p className="mt-3 text-sub font-bold text-warning">
            いまの予約（予約番号 {replacing.reservationId}・{describeSlot(replacing.slotId)}）はキャンセルされます。
          </p>
        ) : null}

        <p className="mt-3 text-caption text-text-muted">
          予約すると予約番号が表示されます。料金は当日、受付でお支払いください。
        </p>

        <div className="mt-4 flex flex-col gap-2">
          <ActionButton state={busy ? "busy" : "ready"} onClick={onConfirm}>
            {replacing === null ? "この時間で予約する" : "この時間に変更する"}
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

/** 完了画面の見出し。控えの状態ごとに、来場者が次にすることを書く。 */
const COMPLETED_HEADING: Record<TicketState, { title: string; description: string[] }> = {
  active: { title: "予約が完了しました", description: ["当日は、この予約番号を受付でお伝えください。"] },
  checked_in: {
    title: "受付済みの予約",
    description: ["この予約は受付が済んでいます。", "変更は受付スタッフへお申し付けください。"],
  },
  expired: {
    title: "予約の期限が過ぎました",
    description: [
      "開始から10分が過ぎ、この予約は終了しました。",
      "別の時間に参加する場合は、新しく予約してください。",
    ],
  },
  cancelled: { title: "キャンセル済み", description: ["この予約はキャンセルされています。"] },
};

function CompletedReservation({
  detail,
  busy,
  notice,
  onCancel,
  onChange,
  onStartOver,
}: {
  detail: ReservationDetail;
  busy: boolean;
  /** キャンセルに失敗したときや、変更で前の予約を取り消したときなど、この画面で起きたことを伝える。 */
  notice: string | null;
  onCancel: () => void;
  /** いまの予約を残したまま、別の時間を選び直す。 */
  onChange: () => void;
  /**
   * 控えを捨てて最初から選び直す。控えは1件しか持てないので、キャンセル済み・期限切れの
   * 控えが残ると次の予約へ進めなくなる。
   */
  onStartOver: () => void;
}) {
  const state = ticketState(detail);
  const heading = COMPLETED_HEADING[state];

  return (
    <section className="flex flex-col gap-5">
      {notice !== null ? (
        <SunkenPanel role="status" className="px-4 py-3 text-sub text-text-on-sub">
          {notice}
        </SunkenPanel>
      ) : null}
      <PageHeading eyebrow="RESERVED" title={heading.title} description={heading.description} />

      <Card className="flex flex-col items-center gap-1 p-5">
        <p className="text-caption font-bold tracking-[0.25em] text-accent">予約番号</p>
        <p className="text-h1-lg font-extrabold tracking-[0.3em] text-text-strong tabular-nums">
          {detail.reservationId}
        </p>
      </Card>

      <Card className="flex flex-col gap-2 p-4">
        <Row label="日時" value={describeSlot(detail.slotId)} />
        <Row label="難易度" value={DIFFICULTY_LABEL[detail.difficulty]} />
        <Row label="人数" value={`${detail.partySize}名`} />
      </Card>

      {state === "active" ? (
        <>
          <VenueMapButton />

          <SunkenPanel role="status" className="flex flex-col gap-2 px-4 py-3">
            <p className="text-sub font-bold text-text-strong">料金は当日、受付でお支払いください。</p>
            <p className="text-sub font-bold text-warning">
              来られなくなった場合は、必ずこの画面からキャンセルしてください。
            </p>
          </SunkenPanel>

          <div className="flex gap-3">
            {/* キャンセルの送信中に変更へ進むと、結果が変更画面に割り込む。 */}
            <button
              type="button"
              onClick={onChange}
              disabled={busy}
              className={`${subButtonClass} flex-1 disabled:cursor-not-allowed disabled:opacity-50`}
            >
              別の時間に変更する
            </button>
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className={`${subButtonClass} flex-1 disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {busy ? "処理しています" : "予約をキャンセルする"}
            </button>
          </div>
        </>
      ) : state === "checked_in" ? (
        <VenueMapButton />
      ) : (
        <ActionButton state={busy ? "busy" : "ready"} onClick={onStartOver}>
          新しく予約する
        </ActionButton>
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

/** `11/2(月) 14:00` の形。予約番号と並べて、どの予約の話かを示す。 */
function describeSlot(slotId: string): string {
  return `${formatDate(dayOf(slotId))} ${formatTime(slotStartMs(slotId))}`;
}
