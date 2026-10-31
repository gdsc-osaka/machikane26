/**
 * 後日談の図。参照SVG design/web_redesign_svg/svg/23_after_story_*.svg の座標をそのまま写し、
 * viewBox を図の範囲に合わせて縮尺を取る（幅だけ指定すれば比率は崩れない）。
 * 文字は大きさを本文に合わせたいので、なるべく図の外（HTML）に置く。
 * ハビタブルゾーンのラベルだけは帯の位置と揃える必要があるので図の中に置く。
 */

/** 星の模様の線（23_after_story_1.svg の Communication Log 内、線の両端の星を結ぶ） */
const PATTERN_LINES = [
  [70.81, 332.45, 91.07, 330.85],
  [91.07, 330.85, 104.62, 307.02],
  [104.62, 307.02, 95.76, 285.69],
  [95.76, 285.69, 93.98, 277.12],
  [93.98, 277.12, 99.11, 269.08],
  [99.11, 269.08, 99.18, 266.36],
  [99.18, 266.36, 109.63, 258.49],
  [109.63, 258.49, 115.54, 249.19],
  [99.18, 266.36, 89.45, 248.01],
  [99.11, 269.08, 73.14, 267.99],
  [73.14, 267.99, 59.75, 267.8],
  [95.76, 285.69, 137.66, 291.46],
  [137.66, 291.46, 145.29, 295.85],
  [145.29, 295.85, 156.44, 297.55],
  [156.44, 297.55, 175.45, 309.77],
  [175.45, 309.77, 174.88, 339.99],
] as const;

const PATTERN_STARS = [
  [175.45, 309.77, 0.8],
  [174.88, 339.99, 1.26],
  [156.44, 297.55, 1.47],
  [145.29, 295.85, 1.01],
  [137.66, 291.46, 1.58],
  [115.54, 249.19, 1.4],
  [109.63, 258.49, 1.02],
  [104.62, 307.02, 1.54],
  [99.18, 266.36, 1.18],
  [99.11, 269.08, 1.17],
  [95.76, 285.69, 1.46],
  [93.98, 277.12, 1.02],
  [91.07, 330.85, 2.11],
  [89.45, 248.01, 1.62],
  [73.14, 267.99, 1.54],
  [70.81, 332.45, 2.3],
  [59.75, 267.8, 1.27],
] as const;

/** 完成した星の模様。赤い点が信号の発信源 */
export function StarPatternChart({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="39.6 238 150.4 112" className={className} role="img" aria-label="完成した星の模様。左下の赤い点が信号の発信源">
      <defs>
        <radialGradient
          id="after-story-pattern-glow"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(117.6 294) scale(64)"
        >
          <stop stopColor="#6A3FE0" stopOpacity="0.35" />
          <stop offset="1" stopColor="#6A3FE0" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="117.6" cy="294" r="64" fill="url(#after-story-pattern-glow)" />
      <g stroke="#B79BFF" strokeOpacity="0.55" strokeWidth="0.68">
        {PATTERN_LINES.map(([x1, y1, x2, y2]) => (
          <line key={`${x1}-${y1}-${x2}`} x1={x1} y1={y1} x2={x2} y2={y2} />
        ))}
      </g>
      <g fill="#FFFFFF">
        {PATTERN_STARS.map(([cx, cy, r]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />
        ))}
      </g>
      <circle cx="76.41" cy="338.82" r="5.1" fill="#FF5A72" opacity="0.25" />
      <circle cx="76.41" cy="338.82" r="1.87" fill="#FF5A72" />
    </svg>
  );
}

/** 波形の1回分（4本）。x は先頭からのずれ、y は棒の上端（下端はすべて 448） */
const BAR_SET = [
  { dx: 0, top: 426 },
  { dx: 8.4, top: 438 },
  { dx: 16.8, top: 418 },
  { dx: 25.2, top: 432 },
] as const;
const BAR_SET_STARTS = [53.6, 97.2, 140.8, 184.4] as const;

/** 停止波のあとの光（明るい／暗い）。x は中心 */
const LIGHTS = [
  { cx: 273.6, bright: true },
  { cx: 281.6, bright: false },
  { cx: 289.6, bright: true },
  { cx: 301.6, bright: true },
  { cx: 309.6, bright: false },
] as const;

/**
 * 受信していた信号の波形。同じ並びが4回くり返し、停止波の送信後（緑の点線の右）は
 * 短い光の並びだけが残る。範囲は x 51.6〜341.4、y 392〜464。
 * 送信前と送信後の境目は、横幅の SIGNAL_SPLIT の位置（ラベルもここで揃える）。
 */
export const SIGNAL_SPLIT = (261.6 - 51.6) / (341.4 - 51.6);

export function SignalBars({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="51.6 392 289.8 72"
      className={className}
      role="img"
      aria-label="停止波の送信前は同じ並びが4回くり返し、送信後は短い光が5つ並んでいる"
    >
      <path d="M51.6 448H341.4" stroke="#2A3F78" />
      <g fill="#B79BFF" fillOpacity="0.9">
        {BAR_SET_STARTS.flatMap((x) =>
          BAR_SET.map((bar) => (
            <rect
              key={`${x}-${bar.dx}`}
              x={x + bar.dx}
              y={bar.top}
              width="2.4"
              height={448 - bar.top}
              rx="1.2"
            />
          )),
        )}
      </g>
      <g fill="none" stroke="#B79BFF" strokeOpacity="0.6">
        {BAR_SET_STARTS.map((x) => (
          <path key={x} d={`M${x} 456V460H${x + 28.4}V456`} />
        ))}
        <path d="M228 456V460H238" />
      </g>
      <g fill="#B1B1B1" fillOpacity="0.39">
        <circle cx="227.5" cy="439.5" r="1.5" />
        <circle cx="234.5" cy="439.5" r="1.5" />
        <circle cx="241.5" cy="439.5" r="1.5" />
      </g>
      <path d="M261.6 396V464" stroke="#4FE3B0" strokeWidth="1.4" strokeDasharray="1.545 3.091" />
      {LIGHTS.map((light) => (
        <g key={light.cx} fill="#FFFFFF">
          <circle cx={light.cx} cy="442" r="5" opacity={light.bright ? 0.17 : 0.08} />
          <circle cx={light.cx} cy="442" r="2.4" opacity={light.bright ? 0.95 : 0.45} />
        </g>
      ))}
    </svg>
  );
}

/**
 * ハビタブルゾーンの図（23_after_story_2.svg）。座標は元の SVG のまま（x 473 ずれた位置にある）。
 * 左端の恒星から、熱すぎる・ハビタブルゾーン・冷たすぎる の帯が広がり、b はハビタブルゾーンの軌道上にある。
 */
export function HabitableZoneChart({
  className = "",
  labels,
}: {
  className?: string;
  labels: { hot: string; habitable: string; cold: string; planet: string };
}) {
  return (
    <svg
      viewBox="499.6 658 339.8 98"
      className={className}
      role="img"
      aria-label={`恒星の近くから「${labels.hot}」「${labels.habitable}」「${labels.cold}」の範囲が広がり、プロキシマ・ケンタウリb は${labels.habitable}を回っている`}
    >
      <defs>
        <radialGradient
          id="after-story-zone-star"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(512.6 710) scale(26)"
        >
          <stop stopColor="#FFE2C0" />
          <stop offset="0.4" stopColor="#FF8A50" stopOpacity="0.8" />
          <stop offset="1" stopColor="#FF5A3A" stopOpacity="0" />
        </radialGradient>
      </defs>

      <g fill="none">
        <circle cx="512.6" cy="710" r="46" stroke="#FF7A4A" strokeOpacity="0.16" strokeWidth="92" />
        <circle cx="512.6" cy="710" r="132" stroke="#4FE3B0" strokeOpacity="0.22" strokeWidth="80" />
        <circle cx="512.6" cy="710" r="251" stroke="#4F8BFF" strokeOpacity="0.12" strokeWidth="158" />
        <circle cx="512.6" cy="710" r="92" stroke="#4FE3B0" strokeOpacity="0.6" strokeDasharray="3 3" />
        <circle cx="512.6" cy="710" r="172" stroke="#4FE3B0" strokeOpacity="0.6" strokeDasharray="3 3" />
        <circle cx="512.6" cy="710" r="128" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="0.8" />
      </g>
      <circle cx="512.6" cy="710" r="26" fill="url(#after-story-zone-star)" />
      <circle cx="637.8" cy="683.39" r="5.5" fill="#C9785A" stroke="#FFFFFF" />

      <g fontWeight="700" fontSize="9.5" letterSpacing="0.3">
        <text x="649.5" y="687.2" fill="#FFFFFF" fontSize="10">
          {labels.planet}
        </text>
        <text x="550" y="746" fill="#FF9A70">
          {labels.hot}
        </text>
        <text x="606" y="746" fill="#4FE3B0">
          {labels.habitable}
        </text>
        <text x="744.5" y="746" fill="#7FA8FF">
          {labels.cold}
        </text>
      </g>
    </svg>
  );
}
