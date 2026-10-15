"use client";

import { useRouter } from "next/navigation";
import { useCallback, useId, useState } from "react";
import { ArrowRightIcon } from "@/app/(participant)/_components/icons";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import {
  SunkenPanel,
  buttonDisabledClass,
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
  max: number;
};

const FIELDS: readonly Field[] = [
  { key: "az", label: "AZ", jp: "方位", unit: "°", max: 359 },
  { key: "el", label: "EL", jp: "仰角", unit: "°", max: 90 },
];

function isFilled(value: string) {
  return /^\d+$/.test(value);
}

function FieldRow({
  field,
  value,
  onChange,
  locked,
  wrong,
}: {
  field: Field;
  value: string;
  onChange: (key: FieldKey, next: string) => void;
  locked: boolean;
  wrong: boolean;
}) {
  const inputId = useId();
  const outOfRange = isFilled(value) && Number(value) > field.max;

  return (
    <SunkenPanel
      className={`flex items-center gap-2 px-3 py-2 ${
        locked ? "border-success/40" : wrong ? "border-danger/50" : ""
      }`}
    >
      <label htmlFor={inputId} className="flex w-[5.2em] shrink-0 items-baseline gap-1">
        <span className="text-label font-bold tracking-[0.12em] text-accent">
          {field.label}
        </span>
        <span className="text-label text-text-muted">{field.jp}</span>
      </label>

      <div className="flex flex-1 flex-col items-center">
        <div className="flex items-baseline gap-1">
          <input
            id={inputId}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={3}
            autoComplete="off"
            placeholder="0"
            value={value}
            readOnly={locked}
            aria-invalid={wrong || outOfRange ? true : undefined}
            onChange={(event) =>
              // 数字以外（全角数字・記号など）は入れない
              onChange(field.key, event.target.value.replace(/\D/g, ""))
            }
            className={`min-h-[44px] w-[4.2em] rounded-chip border-2 bg-surface-raised px-1 text-center text-header font-extrabold tabular-nums outline-none transition-colors placeholder:text-text-faint focus-visible:border-accent ${
              locked
                ? "border-success/60 text-success"
                : wrong || outOfRange
                  ? "border-danger text-danger-soft"
                  : "border-line-chip text-white"
            }`}
          />
          <span className="text-caption text-text-muted">{field.unit}</span>
        </div>

        {outOfRange ? (
          <p role="alert" className="mt-1 text-label font-bold text-danger-soft">
            0 〜 {field.max} の範囲で入力してください
          </p>
        ) : null}
      </div>

      {locked ? (
        <span className="w-[4.2em] shrink-0 rounded-chip border border-success/50 bg-success/10 py-1 text-center text-label font-bold text-success">
          確定
        </span>
      ) : (
        <span className="w-[4.2em] shrink-0 text-right text-label text-text-faint">
          0〜{field.max}
        </span>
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
  // 古いセッションに数値で残っていても文字列として扱う
  const values = { az: String(target.az ?? ""), el: String(target.el ?? "") };
  const filled = FIELDS.every((field) => isFilled(values[field.key]));

  const setField = useCallback(
    (key: FieldKey, next: string) => {
      setRejected(false);
      setTarget((prev) => ({ ...prev, [key]: next }));
    },
    [setTarget],
  );

  const submit = () => {
    if (!filled) return;
    if (locked) {
      router.push(successHref);
      return;
    }
    setRejected(true);
    router.push(failureHref);
  };

  const azRad = ((Number(values.az || 0) - 90) * Math.PI) / 180;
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
              style={{ height: `${(Math.min(Number(values.el || 0), 90) / 90) * 100}%` }}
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
          value={values[field.key]}
          onChange={setField}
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
        disabled={!filled}
        className={`${primaryButtonClass} mx-auto w-full max-w-[300px] ${
          filled ? "" : buttonDisabledClass
        }`}
      >
        <span className="flex-1 text-center">
          {filled ? action : "AZ と EL を入力してください"}
        </span>
        <ArrowRightIcon className="h-[10px] w-3 shrink-0" />
      </button>
    </>
  );
}
