"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRightIcon } from "@/app/(participant)/_components/icons";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import {
  SunkenPanel,
  primaryButtonClass,
} from "@/app/(participant)/_components/ui";
import {
  initialTarget,
  isTargetCorrect,
  teamStorageKey,
  targetMatches,
  type TargetInput,
} from "@/content/participant/answers";

type FieldKey = keyof TargetInput;

type Field = {
  key: FieldKey;
  label: string;
  jp: string;
  unit: string;
  min: number;
  max: number;
  /** AZ のように端で一周するか、端で止まるか */
  wraps: boolean;
};

const FIELDS: readonly Field[] = [
  { key: "az", label: "AZ", jp: "方位", unit: "°", min: 0, max: 359, wraps: true },
  { key: "el", label: "EL", jp: "仰角", unit: "°", min: 0, max: 90, wraps: false },
];

/** 長押しでリピートが始まるまでの待ち時間 */
const HOLD_DELAY_MS = 400;
/** リピートの初速と最速（押し続けるほど速くなる） */
const REPEAT_START_MS = 160;
const REPEAT_MIN_MS = 40;

function clampTo(value: number, field: Field) {
  if (field.wraps) {
    const span = field.max - field.min + 1;
    return (((value - field.min) % span) + span) % span + field.min;
  }
  return Math.min(Math.max(value, field.min), field.max);
}

/** 押している間ずっと増減し続けるボタン。タップは1回ぶん、長押しは加速する。 */
function StepButton({
  label,
  sign,
  onStep,
  disabled = false,
}: {
  label: string;
  sign: 1 | -1;
  onStep: (direction: 1 | -1) => void;
  disabled?: boolean;
}) {
  const [holding, setHolding] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const usedPointer = useRef(false);
  const onStepRef = useRef(onStep);

  useEffect(() => {
    onStepRef.current = onStep;
  }, [onStep]);

  const stop = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setHolding(false);
  }, []);

  useEffect(() => stop, [stop]);

  const start = () => {
    if (disabled || timers.current.length > 0) return;
    setHolding(true);
    onStepRef.current(sign);

    let interval = REPEAT_START_MS;
    const tick = () => {
      onStepRef.current(sign);
      interval = Math.max(interval - 8, REPEAT_MIN_MS);
      timers.current.push(setTimeout(tick, interval));
    };

    timers.current.push(setTimeout(tick, HOLD_DELAY_MS));
  };

  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onPointerDown={(event) => {
        usedPointer.current = true;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // ポインタキャプチャ非対応でもリピート自体は動かす
        }
        start();
      }}
      onClick={() => {
        // キーボード操作（Enter / Space）はポインタを伴わないので1回ぶん進める
        if (usedPointer.current) {
          usedPointer.current = false;
          return;
        }
        if (!disabled) onStepRef.current(sign);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onContextMenu={(event) => event.preventDefault()}
      className={`flex h-11 w-11 shrink-0 select-none items-center justify-center rounded-full border text-header font-bold transition duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        disabled
          ? "cursor-not-allowed border-line-soft bg-surface-sunken text-text-faint"
          : holding
            ? "scale-95 border-accent bg-accent/30 text-white"
            : "border-accent/45 bg-accent/12 text-text-on-sub hover:border-accent/75 hover:bg-accent/22"
      }`}
      style={{ touchAction: "none" }}
    >
      {sign === 1 ? "+" : "−"}
    </button>
  );
}

function FieldRow({
  field,
  value,
  onStep,
  onSet,
  locked,
  wrong,
}: {
  field: Field;
  value: number;
  onStep: (key: FieldKey, direction: 1 | -1) => void;
  onSet: (key: FieldKey, next: number) => void;
  locked: boolean;
  wrong: boolean;
}) {
  const step = useCallback(
    (direction: 1 | -1) => onStep(field.key, direction),
    [field.key, onStep],
  );

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  const beginEdit = () => {
    if (locked) return;
    setDraft(String(value));
    setError("");
    setEditing(true);
  };

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed === "" || !/^-?\d+$/.test(trimmed)) {
      setError("数字で入力してください");
      return;
    }
    const parsed = Number(trimmed);
    if (parsed < field.min || parsed > field.max) {
      setError(`${field.min} 〜 ${field.max} の範囲で入力してください`);
      return;
    }
    onSet(field.key, parsed);
    setEditing(false);
    setError("");
  };

  return (
    <SunkenPanel
      className={`flex items-center gap-2 px-3 py-1 ${
        locked ? "border-success/40" : wrong ? "border-danger/50" : ""
      }`}
    >
      <div className="flex w-[5.2em] shrink-0 items-baseline gap-1">
        <span className="text-label font-bold tracking-[0.12em] text-accent">
          {field.label}
        </span>
        <span className="text-label text-text-muted">{field.jp}</span>
      </div>

      <div className="flex flex-1 flex-col items-center">
        {editing ? (
          <div className="flex items-baseline gap-1">
            <input
              type="text"
              inputMode="numeric"
              autoFocus
              value={draft}
              aria-label={`${field.jp}を入力`}
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setDraft(event.target.value);
                setError("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") commit();
                if (event.key === "Escape") {
                  setEditing(false);
                  setError("");
                }
              }}
              onBlur={commit}
              className={`w-[3.6em] rounded-chip border-2 bg-surface-raised px-1 text-center text-header font-extrabold tabular-nums text-white outline-none ${
                error ? "border-danger" : "border-accent"
              }`}
            />
            <span className="text-caption text-text-muted">{field.unit}</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={beginEdit}
            disabled={locked}
            aria-label={`${field.jp}を直接入力`}
            className={`flex items-baseline gap-0.5 rounded-chip px-2 transition-colors ${
              locked
                ? "cursor-default"
                : "hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            }`}
          >
            <span
              className={`text-header font-extrabold tabular-nums ${
                wrong ? "text-danger-soft" : locked ? "text-success" : "text-white"
              }`}
            >
              {value}
            </span>
            <span className="text-caption text-text-muted">{field.unit}</span>
          </button>
        )}

        {error ? (
          <p role="alert" className="mt-1 text-label font-bold text-danger-soft">
            {error}
          </p>
        ) : null}
      </div>

      {locked ? (
        <span className="shrink-0 rounded-chip border border-success/50 bg-success/10 px-2 py-1 text-label font-bold text-success">
          確定
        </span>
      ) : (
        <div className="flex shrink-0 gap-2">
          <StepButton label={`${field.jp}を減らす`} sign={-1} onStep={step} />
          <StepButton label={`${field.jp}を増やす`} sign={1} onStep={step} />
        </div>
      )}
    </SunkenPanel>
  );
}

export function AntennaControls({
  mode = "input",
  action,
  successHref,
  failureHref,
}: {
  /** input: 両方編集できる / mismatch: 合っている項目は固定する */
  mode?: "input" | "mismatch";
  action: string;
  successHref: string;
  failureHref: string;
}) {
  const router = useRouter();
  const team = useTeamSegment();
  const [target, setTarget] = useSessionState<TargetInput>(
    teamStorageKey(team, "target"),
    initialTarget,
  );
  const [rejected, setRejected] = useState(false);

  const matches = targetMatches(target);
  const offTarget = mode === "mismatch";
  const locked = isTargetCorrect(target);

  const step = useCallback(
    (key: FieldKey, direction: 1 | -1) => {
      const field = FIELDS.find((item) => item.key === key);
      if (!field) return;
      setRejected(false);
      // 連打中に古い値を参照しないよう、必ず前回値から計算する
      setTarget((prev) => ({
        ...prev,
        [key]: clampTo(prev[key] + direction, field),
      }));
    },
    [setTarget],
  );

  const setField = useCallback(
    (key: FieldKey, next: number) => {
      setRejected(false);
      setTarget((prev) => ({ ...prev, [key]: next }));
    },
    [setTarget],
  );

  const submit = () => {
    if (locked) {
      router.push(successHref);
      return;
    }
    setRejected(true);
    router.push(failureHref);
  };

  const azRad = ((target.az - 90) * Math.PI) / 180;
  const needleX = 48 + Math.cos(azRad) * 34;
  const needleY = 48 + Math.sin(azRad) * 34;
  const needleColor = locked
    ? "var(--color-success)"
    : offTarget && !matches.az
      ? "var(--color-danger)"
      : "var(--color-accent)";

  return (
    <>
      <div className="flex items-center justify-center gap-4">
        <svg viewBox="0 0 96 96" className="h-[84px] w-[84px]" aria-hidden>
          <circle
            cx="48"
            cy="48"
            r="42"
            fill="var(--color-surface-sunken)"
            stroke="var(--color-line-sunken)"
          />
          <circle
            cx="48"
            cy="48"
            r="27"
            fill="none"
            stroke="var(--color-line-sunken)"
            strokeDasharray="2 5"
          />
          <line
            x1="48"
            y1="48"
            x2={needleX}
            y2={needleY}
            stroke={needleColor}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="48" cy="48" r="3" fill={needleColor} />
          <g
            fill="var(--color-text-muted)"
            fontSize="8"
            fontWeight="700"
            textAnchor="middle"
          >
            <text x="48" y="14">N</text>
            <text x="86" y="51">E</text>
            <text x="48" y="90">S</text>
            <text x="10" y="51">W</text>
          </g>
        </svg>

        <div className="flex flex-col items-center gap-1">
          <span className="text-label font-bold tracking-[0.12em] text-accent">
            ANTENNA
          </span>
          <div
            className="flex h-[52px] w-2.5 flex-col justify-end overflow-hidden rounded-full bg-surface-chip-alt"
            aria-hidden
          >
            <div
              className="w-full rounded-full bg-gradient-to-t from-accent to-accent-purple transition-[height] duration-150"
              style={{ height: `${(target.el / 90) * 100}%` }}
            />
          </div>
          <span className="text-label text-text-muted">90° / 0°</span>
        </div>

        <div
          className={`flex h-[52px] w-[92px] shrink-0 flex-col items-center justify-center rounded-chip border-2 text-center transition-colors ${
            locked
              ? "border-success bg-success/15"
              : "border-line-chip bg-surface-sunken"
          }`}
        >
          <span
            className={`text-label font-bold tracking-[0.1em] ${
              locked ? "text-success" : "text-text-faint"
            }`}
          >
            TARGET
          </span>
          <span
            className={`text-caption font-bold ${
              locked ? "text-white" : "text-text-faint"
            }`}
          >
            {locked ? "LOCKED" : "UNLOCKED"}
          </span>
        </div>
      </div>

      {FIELDS.map((field) => (
        <FieldRow
          key={field.key}
          field={field}
          value={target[field.key]}
          onStep={step}
          onSet={setField}
          locked={offTarget && matches[field.key]}
          wrong={offTarget && !matches[field.key]}
        />
      ))}

      {rejected ? (
        <p
          role="alert"
          className="text-center text-caption font-bold text-danger-soft"
        >
          まだ一致していません。赤い項目を調整してください。
        </p>
      ) : null}

      <button
        type="button"
        onClick={submit}
        className={`${primaryButtonClass} mx-auto w-full max-w-[300px]`}
      >
        <span className="flex-1 text-center">{action}</span>
        <ArrowRightIcon className="h-[10px] w-3 shrink-0" />
      </button>
    </>
  );
}
