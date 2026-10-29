"use client";

import { useRouter } from "next/navigation";
import { useCallback, useId, useState } from "react";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import { ActionButton, SunkenPanel } from "@/app/(participant)/_components/ui";
import { WaitingNotice } from "@/app/(participant)/_components/waiting-notice";
import {
  describeRequestError,
  useParticipantClient,
  useParticipantState,
} from "@/features/participant";
import {
  initialTarget,
  initialTargetConfirmed,
  teamStorageKey,
  type TargetConfirmed,
  type TargetInput,
} from "@/content/participant/inputs";

type FieldKey = keyof TargetInput;

type Field = {
  key: FieldKey;
  label: string;
  jp: string;
  unit: string;
  min: number;
  max: number;
};

/** protocol の座標（common.schema.json の coordinates）と同じ範囲 */
const FIELDS: readonly Field[] = [
  { key: "ra", label: "RA", jp: "赤経", unit: "°", min: 0, max: 359 },
  { key: "dec", label: "DEC", jp: "赤緯", unit: "°", min: -90, max: 90 },
];

function isFilled(value: string) {
  return /^-?\d+$/.test(value);
}

function inRange(value: string, field: Field) {
  return isFilled(value) && Number(value) >= field.min && Number(value) <= field.max;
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
  const outOfRange = isFilled(value) && !inRange(value, field);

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
          {field.key === "dec" ? (
            <select
              aria-label="赤緯の符号"
              value={value.startsWith("-") ? "-" : "+"}
              disabled={locked}
              onChange={(event) => onChange(field.key, `${event.target.value === "-" ? "-" : ""}${value.replace(/[^0-9]/g, "")}`)}
              className="min-h-[44px] rounded-chip border-2 border-line-chip bg-surface-raised px-2 text-header text-white"
            >
              <option value="+">+</option>
              <option value="-">−</option>
            </select>
          ) : null}
          <input
            id={inputId}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={3}
            autoComplete="off"
            placeholder="0"
            value={field.key === "dec" ? value.replace(/^-/, "") : value}
            readOnly={locked}
            aria-invalid={wrong || outOfRange ? true : undefined}
            onChange={(event) =>
              onChange(field.key, `${field.key === "dec" && value.startsWith("-") ? "-" : ""}${event.target.value.replace(/\D/g, "")}`)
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
            {field.min} 〜 {field.max} の範囲で入力してください
          </p>
        ) : null}
      </div>

      {locked ? (
        <span className="w-[4.2em] shrink-0 rounded-chip border border-success/50 bg-success/10 py-1 text-center text-label font-bold text-success">
          確定
        </span>
      ) : (
        <span className="w-[4.2em] shrink-0 text-right text-label text-text-faint">
          {field.min}〜{field.max}
        </span>
      )}
    </SunkenPanel>
  );
}

/**
 * 観測装置に表示された座標を入力して送る（COORDINATES_SUBMITTED）。
 *
 * 正誤は Server が判定し、両方の正誤（correct）と RA・DEC それぞれの正誤を返す（正解の値は返らない）。
 * 合っている側は「確定」にして固定し、違う側だけを入れ直してもらう。
 * 正解すると TEAM_READY が届き、停止波の合図を待つ状態になる。
 */
export function AntennaControls({
  mode = "input",
  action,
  mismatchHref,
  rejected: rejectedText,
}: {
  /** input: 最初の入力 / mismatch: 一致しなかった後の入力し直し */
  mode?: "input" | "mismatch";
  action: string;
  mismatchHref: string;
  /** mismatch のときに上に出す不一致の表示。一致したら消す */
  rejected?: { en: string; jp: string };
}) {
  const router = useRouter();
  const team = useTeamSegment();
  const client = useParticipantClient();
  const { snapshot, submittedCoordinates, sessionId } = useParticipantState();
  // Old sessions stored RA in hours. Never reuse those drafts or confirmed values as degrees.
  const inputScope = `degrees-v1:${sessionId ?? "pending"}`;
  const [draft, setDraft] = useSessionState<TargetInput>(
    `${teamStorageKey(team, "target")}:${inputScope}`,
    initialTarget,
  );
  // Server が「合っている」と返した側。入れ直しのあいだも固定しておく
  const [localConfirmed, setConfirmed] = useSessionState<TargetConfirmed>(
    `${teamStorageKey(team, "targetConfirmed")}:${inputScope}`,
    initialTargetConfirmed,
  );
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // この端末に記録がなくても（再読み込み・別タブ）、Server が覚えている最後の送信の「合っていた側」は固定する
  const saved = snapshot?.coordinatesSubmission ?? null;
  const confirmed: TargetConfirmed = {
    ra: localConfirmed.ra ?? (saved?.raCorrect ? String(saved.coordinates.ra) : null),
    dec: localConfirmed.dec ?? (saved?.decCorrect ? String(saved.coordinates.dec) : null),
  };

  const ready = Boolean(snapshot?.ready);
  // 送信済みで確定したら、送った値を表示する
  const values: TargetInput = ready && submittedCoordinates
    ? { ra: String(submittedCoordinates.ra), dec: String(submittedCoordinates.dec) }
    : {
        ra: confirmed.ra ?? String(draft.ra ?? ""),
        dec: confirmed.dec ?? String(draft.dec ?? ""),
      };
  const isConfirmed = (key: FieldKey) => ready || confirmed[key] !== null;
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
      const { correct, raCorrect, decCorrect } = await client.submitCoordinates({
        ra: Number(values.ra),
        dec: Number(values.dec),
      });
      setConfirmed({
        ra: raCorrect ? values.ra : null,
        dec: decCorrect ? values.dec : null,
      });
      if (!correct) {
        if (mode === "input") router.push(mismatchHref);
        // どちらが違うかは上の不一致表示が伝えるので、ここでは照合し直したことだけを伝える
        else setMessage("照合しましたが、まだ一致していません。");
      }
    } catch (error) {
      setMessage(describeRequestError(error));
    } finally {
      setSending(false);
    }
  };

  // RA・DEC はどちらも度数。DEC は南北を区別する符号付きの値。
  const raAngle = (Number(values.ra || 0) - 90) * (Math.PI / 180);
  const needleX = 48 + Math.cos(raAngle) * 34;
  const needleY = 48 + Math.sin(raAngle) * 34;
  const needleColor = ready
    ? "var(--color-success)"
    : rejected
      ? "var(--color-danger)"
      : "var(--color-accent)";

  // 片方だけ合っているときは、違う側を名指しする
  const rejectedDetail =
    confirmed.ra !== null && confirmed.dec === null
      ? "RA は合っています。DEC をもう一度確かめよう"
      : confirmed.dec !== null && confirmed.ra === null
        ? "DEC は合っています。RA をもう一度確かめよう"
        : rejectedText?.jp;

  return (
    <>
      {rejected && rejectedText ? (
        <div
          role="alert"
          className="rounded-chip border border-danger/50 bg-danger/10 px-4 py-3 text-center"
        >
          <p className="text-caption font-bold tracking-[0.12em] text-danger">
            {rejectedText.en}
          </p>
          <p className="text-pretty text-label font-bold text-danger-soft">{rejectedDetail}</p>
        </div>
      ) : null}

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
            <text x="48" y="14">0°</text>
            <text x="84" y="51">90°</text>
            <text x="48" y="90">180°</text>
            <text x="12" y="51">270°</text>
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
              style={{ height: `${((Math.max(-90, Math.min(Number(values.dec) || 0, 90)) + 90) / 180) * 100}%` }}
            />
          </div>
          <span className="text-label text-text-muted">+90° / −90°</span>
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
          locked={isConfirmed(field.key)}
          wrong={rejected && !isConfirmed(field.key)}
        />
      ))}

      {message ? (
        <p role="alert" className="text-center text-caption font-bold text-danger-soft">
          {message}
        </p>
      ) : null}

      {ready ? (
        <WaitingNotice
          tone="success"
          title="照準を固定しました。研究室の合図を待っています"
          detail="合図があると、次の操作へ自動で進みます。このままお待ちください。"
        />
      ) : (
        <ActionButton
          state={sending ? "busy" : valid ? "ready" : "disabled"}
          onClick={submit}
        >
          {sending ? "照合中…" : valid ? action : "RA と DEC を入力してください"}
        </ActionButton>
      )}
    </>
  );
}
