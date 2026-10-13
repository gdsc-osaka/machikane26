import { Card } from "./ui";

/**
 * 逆探知の解析状態。AR端末（観測装置）と同期した進捗を示す。
 * 本番ではサーバーから受け取る値に差し替える。
 */
export function AnalysisMeter({
  percent,
  label = "SIGNAL TRACE  解析状態",
  hint,
}: {
  percent: number;
  label?: string;
  hint?: string;
}) {
  const clamped = Math.min(Math.max(percent, 0), 100);
  const complete = clamped >= 100;

  return (
    <Card className="pad-card px-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-label font-bold tracking-[0.1em] text-text-muted">
          {label}
        </p>
        <p className="flex items-baseline gap-0.5">
          <span
            className={`text-h1 font-extrabold tabular-nums ${
              complete ? "text-success" : "text-white"
            }`}
          >
            {clamped}
          </span>
          <span className="text-caption text-text-muted">%</span>
        </p>
      </div>

      <div
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-chip-alt"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        aria-label={label}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-500 ease-out ${
            complete
              ? "bg-gradient-to-r from-success to-accent"
              : "bg-gradient-to-r from-accent to-accent-purple"
          }`}
          style={{ width: `${clamped}%` }}
        />
      </div>

      {hint ? (
        <p className="mt-1 text-label font-medium text-text-muted">{hint}</p>
      ) : null}
    </Card>
  );
}
