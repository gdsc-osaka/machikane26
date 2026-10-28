/**
 * 未知信号による干渉のノイズ演出。
 * 走査線が上下に流れ、全体がちらつく。prefers-reduced-motion では静止する。
 */
export function NoiseOverlay() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-card"
    >
      <div
        className="absolute inset-0 animate-noise-flicker"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg, rgba(255,90,114,0.16) 0px, rgba(255,90,114,0.16) 1px, transparent 1px, transparent 3px)",
        }}
      />
      <div
        className="absolute inset-x-0 h-1/4 animate-noise-scan bg-gradient-to-b from-transparent via-danger/25 to-transparent"
      />
    </div>
  );
}
