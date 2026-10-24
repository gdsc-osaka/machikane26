"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import {
  ActionButton,
  Card,
  SunkenPanel,
  type ActionButtonState,
} from "@/app/(participant)/_components/ui";
import { teamRoutes } from "@/content/participant/routes";
import {
  YAW_MAX,
  YAW_MIN,
  emptyObservation,
  isYawValid,
  teamStorageKey,
  type ObservationInput,
} from "@/content/participant/answers";

/**
 * 物質がいちばん強く輝く角度（Yaw）を入力して送る。
 * 角度の正誤は判定しない（観測結果として記録するだけ）。送ったら、押したことが伝わる間を置いて解析結果へ進む。
 */
export function ObservationForm({ heading }: { heading: string }) {
  const team = useTeamSegment();
  const router = useRouter();
  const routes = teamRoutes(team);
  const inputId = useId();
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const [input, setInput] = useSessionState<ObservationInput>(
    teamStorageKey(team, "observation"),
    emptyObservation,
  );

  // 古いセッションに別の形で残っていても文字列として扱う
  const yaw = typeof input.yaw === "string" ? input.yaw : "";
  // スマートフォンの数字キーボードには「−」がないので、符号はボタンで切り替える
  const negative = yaw.startsWith("-");
  const digits = yaw.replace("-", "");
  const valid = isYawValid(yaw);
  const outOfRange = digits !== "" && !valid;

  const setYaw = (nextNegative: boolean, nextDigits: string) => {
    setInput({ ...input, yaw: `${nextNegative ? "-" : ""}${nextDigits}` });
  };

  const button: { state: ActionButtonState; label: string } = saved
    ? { state: "done", label: "送信しました" }
    : valid
      ? { state: "ready", label: "観測結果を送信する" }
      : { state: "disabled", label: "輝く角度を入力してください" };

  const submit = () => {
    if (!valid) return;
    setSaved(true);
    timer.current = setTimeout(() => {
      router.push(routes.mission1Summary);
    }, 900);
  };

  return (
    <>
      <Card className="flex flex-col gap-2.5 px-4 py-2.5">
        <h2 className="text-header font-bold tracking-[0.06em] text-text-strong">
          {heading}
        </h2>

        <SunkenPanel
          className={`flex items-center gap-2 px-3 py-2 ${outOfRange ? "border-danger/50" : ""}`}
        >
          <label htmlFor={inputId} className="flex w-[5.2em] shrink-0 items-baseline gap-1">
            <span className="text-label font-bold tracking-[0.12em] text-accent">YAW</span>
            <span className="text-label text-text-muted">水平角</span>
          </label>

          <div className="flex flex-1 flex-col items-center pr-[5.2em]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setYaw(!negative, digits)}
                disabled={saved}
                aria-label={negative ? "マイナスをやめる" : "マイナスにする"}
                aria-pressed={negative}
                className={`flex min-h-[44px] w-[2.6em] items-center justify-center rounded-chip border-2 text-header font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.96] ${
                  negative
                    ? "border-accent bg-accent/15 text-white"
                    : "border-line-chip bg-surface-raised text-text-muted"
                }`}
              >
                {negative ? "−" : "＋"}
              </button>
              <input
                id={inputId}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={3}
                autoComplete="off"
                placeholder="0"
                value={digits}
                readOnly={saved}
                aria-invalid={outOfRange ? true : undefined}
                aria-describedby={`${inputId}-range`}
                onChange={(event) =>
                  // 数字以外（全角数字・記号など）は入れない
                  setYaw(negative, event.target.value.replace(/\D/g, ""))
                }
                className={`min-h-[44px] w-[4.2em] rounded-chip border-2 bg-surface-raised px-1 text-center text-header font-extrabold tabular-nums outline-none transition-colors placeholder:text-text-faint focus-visible:border-accent ${
                  outOfRange ? "border-danger text-danger-soft" : "border-line-chip text-white"
                }`}
              />
              <span className="text-caption text-text-muted">°</span>
            </div>

            {outOfRange ? (
              <p role="alert" className="mt-1 whitespace-nowrap text-label font-bold text-danger-soft">
                {YAW_MIN} 〜 {YAW_MAX} の範囲で入力してください
              </p>
            ) : null}
          </div>
        </SunkenPanel>

        <p id={`${inputId}-range`} className="text-pretty text-caption text-text-muted">
          観測端末に表示される YAW の値（{YAW_MIN}〜{YAW_MAX}）を入力してください。マイナスの角度は「＋」を押して「−」に切り替えます。
        </p>
      </Card>

      <ActionButton state={button.state} onClick={submit}>
        {button.label}
      </ActionButton>
    </>
  );
}
