import { Card } from "./ui";

/**
 * 逆探知の解析状態。
 *
 * 途中の進み具合（35% / 65%）は観測装置（AR）の中だけで管理され、Server へは送られない
 * （protocol: 大謎の途中 Step は AR 内で完結）。参加者 Web に届くのは完了だけなので、
 * percent に null を渡すと「解析中」の表示になる。
 */
export function AnalysisMeter({
  percent,
  label = "SIGNAL TRACE  解析状態",
  hint,
}: {
  percent: number | null;
  label?: string;
  hint?: string;
}) {
  const known = percent !== null;
  const clamped = known ? Math.min(Math.max(percent, 0), 100) : 0;
  const complete = clamped >= 100;

  return (
    <Card className="pad-card px-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-label font-bold tracking-[0.1em] text-text-muted">
          {label}
        </p>
        {known ? (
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
        ) : (
          <p className="text-body font-bold text-white">観測装置で解析中</p>
        )}
      </div>

      <div
        className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-surface-chip-alt"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={known ? clamped : undefined}
        aria-valuetext={known ? `${clamped}%` : "解析中"}
        aria-label={label}
      >
        {known ? (
          <div
            className={`h-full rounded-full transition-[width] duration-500 ease-out ${
              complete
                ? "bg-gradient-to-r from-success to-accent"
                : "bg-gradient-to-r from-accent to-accent-purple"
            }`}
            style={{ width: `${clamped}%` }}
          />
        ) : (
          <div
            aria-hidden
            className="absolute inset-y-0 -left-1/3 w-1/3 rounded-full bg-gradient-to-r from-transparent via-accent/70 to-transparent animate-sweep"
          />
        )}
      </div>

      {hint ? (
        <p className="mt-1 text-label font-medium text-text-muted">{hint}</p>
      ) : null}
    </Card>
  );
}
