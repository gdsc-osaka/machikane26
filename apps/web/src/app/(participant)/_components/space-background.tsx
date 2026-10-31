import { stars } from "./stars.data";

/**
 * 本文が並ぶ真ん中の帯（viewBox の x 36〜357）。本文の列は最大 393px で左右 16px の余白があり、
 * カードの中の文字はさらに内側から始まる。
 */
const TEXT_BAND = { from: 36, to: 357 } as const;
const edgeStars = stars.filter((star) => star.cx < TEXT_BAND.from || star.cx > TEXT_BAND.to);

/**
 * 背景の色。real は後日談の「本当の宇宙」の解説（23_after_story_2/3.svg）で、星雲を青緑にする。
 * 変わるのは地の色・星雲・軌道の線で、星は共通。
 */
const TONES = {
  default: {
    top: "var(--color-bg-top)",
    bottom: "var(--color-bg-bottom)",
    nebula1: "var(--color-accent-purple-deep)",
    nebula2: "var(--color-accent-teal)",
    orbit: "var(--color-line-orbit)",
  },
  real: {
    top: "#0b1630",
    bottom: "#060b16",
    nebula1: "#3fa9e0",
    nebula2: "#2fd0b0",
    orbit: "#2a5a82",
  },
} as const;

/**
 * 画面全体の背景。参加者画面の layout が既定のものを1枚置く。
 * 後日談のように色や惑星の有無を変える画面は、ページ側でもう1枚重ねる（後に置いたほうが上に出る）。
 * 2枚重なっても gradient の id がぶつからないよう、tone と planet で id を分ける。
 */
export function SpaceBackground({
  tone = "default",
  planet = true,
  clearTextBand = false,
}: {
  tone?: keyof typeof TONES;
  /** 右下の惑星。縦に長く読ませる画面では本文に重なるので外す */
  planet?: boolean;
  /**
   * 真ん中の帯（TEXT_BAND）に星を置かず、左右の端の星だけを描く。
   * 後日談のように長い文章を読ませる画面で、文字の後ろに星が重ならないようにする。
   * 参照SVGの座標は stars.data.ts にそのまま残す。
   */
  clearTextBand?: boolean;
}) {
  const colors = TONES[tone];
  const id = (name: string) => `${tone}-${planet ? "planet" : "plain"}-${name}`;

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10">
      <svg
        className="h-full w-full"
        viewBox="0 0 393 852"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id={id("fill")} x1="0" y1="0" x2="0" y2="852" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor={colors.top} />
            <stop offset="1" stopColor={colors.bottom} />
          </linearGradient>
          <radialGradient
            id={id("nebula-1")}
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(334.05 170.4) scale(294.75)"
          >
            <stop offset="0" stopColor={colors.nebula1} stopOpacity="0.32" />
            <stop offset="1" stopColor={colors.nebula1} stopOpacity="0" />
          </radialGradient>
          <radialGradient
            id={id("nebula-2")}
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(19.65 613.44) scale(314.4)"
          >
            <stop offset="0" stopColor={colors.nebula2} stopOpacity="0.22" />
            <stop offset="1" stopColor={colors.nebula2} stopOpacity="0" />
          </radialGradient>
          <radialGradient
            id={id("planet")}
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(368.68 775.64) scale(174.12)"
          >
            <stop offset="0" stopColor="#4a62c4" />
            <stop offset="0.4" stopColor="#1d2a63" />
            <stop offset="1" stopColor="#0b112d" />
          </radialGradient>
          <radialGradient
            id={id("planet-glow")}
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(442.35 856) scale(194.21)"
          >
            <stop offset="0.7" stopColor="var(--color-accent-blue)" stopOpacity="0.45" />
            <stop offset="1" stopColor="var(--color-accent-blue)" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="393" height="852" fill={`url(#${id("fill")})`} />
        <rect width="393" height="852" fill={`url(#${id("nebula-1")})`} />
        <rect width="393" height="852" fill={`url(#${id("nebula-2")})`} />

        <g>
          {(clearTextBand ? edgeStars : stars).map((star) => (
            <circle
              key={`${star.cx}-${star.cy}`}
              cx={star.cx}
              cy={star.cy}
              r={star.r}
              fill="#ffffff"
              opacity={star.o}
            />
          ))}
        </g>

        <path
          d="M295.35 49.82 A85.47 85.47 0 0 0 393 98.7"
          stroke={colors.orbit}
          strokeWidth="1"
          fill="none"
        />

        {planet ? (
          <>
            <path
              d="M393 696.02 A167.42 167.42 0 0 0 274.97 852 L393 852 Z"
              fill={`url(#${id("planet-glow")})`}
            />
            <path
              d="M393 731.48 A133.94 133.94 0 0 0 308.47 852 L393 852 Z"
              fill={`url(#${id("planet")})`}
              stroke="var(--color-planet-edge)"
              strokeWidth="1.2"
              strokeOpacity="0.7"
            />
            <path
              d="M370.09 804 L371.48 809.61 L377.09 811 L371.48 812.39 L370.09 818 L368.7 812.39 L363.09 811 L368.7 809.61 Z"
              fill="#ffffff"
            />
          </>
        ) : null}
      </svg>
    </div>
  );
}
