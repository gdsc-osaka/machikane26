/**
 * 待機中であることを示す3点のインジケーター。
 * 左から順に跳ねる定番のモーション。prefers-reduced-motion では静止する。
 */
export function WaitingDots({
  tone = "accent",
  label,
}: {
  tone?: "accent" | "warning";
  label?: string;
}) {
  const color = tone === "warning" ? "bg-warning" : "bg-accent";

  return (
    <span
      className="flex items-center gap-1.5"
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className={`h-[5.6px] w-[5.6px] rounded-full ${color} animate-waiting-dot`}
          style={{ animationDelay: `${index * 0.18}s` }}
        />
      ))}
    </span>
  );
}

/**
 * 接続中であることを示す緑の点。コアが明滅し、ハローが外へ広がり続ける。
 */
export function ConnectionDot({ connected = true }: { connected?: boolean }) {
  if (!connected) {
    return (
      <span className="h-[5.6px] w-[5.6px] shrink-0 rounded-full bg-text-faint" />
    );
  }

  return (
    <span className="relative flex h-[5.6px] w-[5.6px] shrink-0 items-center justify-center">
      <span className="absolute h-full w-full rounded-full bg-success animate-connection-pulse" />
      <span
        className="absolute h-full w-full rounded-full bg-success animate-connection-pulse"
        style={{ animationDelay: "1s" }}
      />
      <span className="relative h-full w-full rounded-full bg-success animate-connection-core" />
    </span>
  );
}

/**
 * 接続状態のピル。緑点＋ラベル。通信中であることを示す光の走査も重ねる。
 */
export function ConnectionStatus({
  label,
  connected = true,
}: {
  label: string;
  connected?: boolean;
}) {
  return (
    <p
      role="status"
      className="relative flex items-center gap-2 overflow-hidden rounded-full border border-line-raised bg-surface-raised px-3 py-1.5 text-caption font-medium tracking-[0.04em] text-text"
    >
      {connected ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-success/12 to-transparent animate-sweep"
        />
      ) : null}
      <ConnectionDot connected={connected} />
      <span className="relative">{label}</span>
    </p>
  );
}

/**
 * 処理中の回転インジケーター（ボタンの「送信中」など）。
 * prefers-reduced-motion では回さず、欠けた円のまま止める。
 */
export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={`${className} motion-safe:animate-spin`} aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
