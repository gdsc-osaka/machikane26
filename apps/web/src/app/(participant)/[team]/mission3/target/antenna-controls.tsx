"use client";

import { useRouter } from "next/navigation";
import { useCallback, useId, useState } from "react";
import { ArrowRightIcon } from "@/app/(participant)/_components/icons";
import { WaitingDots } from "@/app/(participant)/_components/indicators";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import {
  SunkenPanel,
  buttonDisabledClass,
  primaryButtonClass,
} from "@/app/(participant)/_components/ui";
import { useParticipantClient, useParticipantState } from "@/features/participant";
import {
  initialTarget,
  teamStorageKey,
  type TargetInput,
} from "@/content/participant/inputs";

type FieldKey = keyof TargetInput;

type Field = {
  key: FieldKey;
  label: string;
  jp: string;
  unit: string;
  max: number;
};

/** protocol の座標（common.schema.json の coordinates）と同じ範囲 */
const FIELDS: readonly Field[] = [
  { key: "ra", label: "RA", jp: "赤経", unit: "h", max: 23 },
  { key: "dec", label: "DEC", jp: "赤緯", unit: "°", max: 90 },
];

function isFilled(value: string) {
  return /^\d+$/.test(value);
}

function inRange(value: string, field: Field) {
  return isFilled(value) && Number(value) <= field.max;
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
            maxLength={2}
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

/**
 * 観測端末に表示された座標を入力して送る（COORDINATES_SUBMITTED）。
 *
 * 正誤は Server が判定し、`correct` だけを返す（どちらの値が違うかは返らない）。
 * 正解すると TEAM_READY が届き、停止波の合図を待つ状態になる。
 */
export function AntennaControls({
  mode = "input",
  action,
  mismatchHref,
}: {
  /** input: 最初の入力 / mismatch: 一致しなかった後の入力し直し */
  mode?: "input" | "mismatch";
  action: string;
  mismatchHref: string;
}) {
  const router = useRouter();
  const team = useTeamSegment();
  const client = useParticipantClient();
  const { snapshot, submittedCoordinates } = useParticipantState();
  const [draft, setDraft] = useSessionState<TargetInput>(
    teamStorageKey(team, "target"),
    initialTarget,
  );
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const ready = Boolean(snapshot?.ready);
  // 送信済みで確定したら、送った値を表示する
  const values: TargetInput = ready && submittedCoordinates
    ? { ra: String(submittedCoordinates.ra), dec: String(submittedCoordinates.dec) }
    : { ra: String(draft.ra ?? ""), dec: String(draft.dec ?? "") };
  const valid = FIELDS.every((field) => inRange(values[field.key], field));
  const rejected = mode === "mismatch" && !ready;

  const setField = useCallback(
    (key: FieldKey, next: string) => {
      setMessage(null);
      setDraft((prev) => ({ ...prev, [key]: next }));
    },
    [setDraft],
  );

  const submit = async () => {
    if (!valid || sending || ready) return;
    setSending(true);
    setMessage(null);
    try {
      const { correct } = await client.submitCoordinates({
        ra: Number(values.ra),
        dec: Number(values.dec),
      });
      if (!correct) {
        if (mode === "input") router.push(mismatchHref);
        else setMessage("まだ一致していません。観測端末の座標をもう一度確かめよう。");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "送信できませんでした");
    } finally {
      setSending(false);
    }
  };

  // RA は 24時間 = 360°、DEC は 0〜90° をアンテナの傾きとして表す
  const raAngle = ((Number(values.ra || 0) / 24) * 360 - 90) * (Math.PI / 180);
  const needleX = 48 + Math.cos(raAngle) * 34;
  const needleY = 48 + Math.sin(raAngle) * 34;
  const needleColor = ready
    ? "var(--color-success)"
    : rejected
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
            <text x="48" y="14">0h</text>
            <text x="84" y="51">6h</text>
            <text x="48" y="90">12h</text>
            <text x="12" y="51">18h</text>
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
              style={{ height: `${(Math.min(Number(values.dec || 0), 90) / 90) * 100}%` }}
            />
          </div>
          <span className="text-label text-text-muted">90° / 0°</span>
        </div>

        <div
          className={`flex h-[52px] w-[92px] shrink-0 flex-col items-center justify-center rounded-chip border-2 text-center transition-colors ${
            ready ? "border-success bg-success/15" : "border-line-chip bg-surface-sunken"
          }`}
        >
          <span
            className={`text-label font-bold tracking-[0.1em] ${
              ready ? "text-success" : "text-text-faint"
            }`}
          >
            TARGET
          </span>
          <span className={`text-caption font-bold ${ready ? "text-white" : "text-text-faint"}`}>
            {ready ? "LOCKED" : "UNLOCKED"}
          </span>
        </div>
      </div>

      {FIELDS.map((field) => (
        <FieldRow
          key={field.key}
          field={field}
          value={values[field.key]}
          onChange={setField}
          locked={ready}
          wrong={rejected}
        />
      ))}

      {message ? (
        <p role="alert" className="text-center text-caption font-bold text-danger-soft">
          {message}
        </p>
      ) : null}

      {ready ? (
        <div role="status" className="flex items-center justify-center gap-2.5 py-1">
          <WaitingDots />
          <p className="text-caption font-bold text-white">
            照準を固定しました。研究室の合図を待っています
          </p>
        </div>
      ) : (
        <button
          type="button"
          onClick={submit}
          disabled={!valid || sending}
          className={`${primaryButtonClass} mx-auto w-full max-w-[300px] ${
            valid && !sending ? "" : buttonDisabledClass
          }`}
        >
          <span className="flex-1 text-center">
            {sending ? "照合中…" : valid ? action : "RA と DEC を入力してください"}
          </span>
          <ArrowRightIcon className="h-[10px] w-3 shrink-0" />
        </button>
      )}
    </>
  );
}
