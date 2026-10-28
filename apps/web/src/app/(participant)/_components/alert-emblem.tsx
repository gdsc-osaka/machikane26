/**
 * /mission2 上部の警告エンブレム。
 *
 * 参照SVG design/web_redesign_svg/svg/07_signal_received.svg の Alert_Emblem を
 * そのまま写している（元は cx=196.5 cy=236、最大半径 74）。
 * viewBox を図形の実寸に合わせているので、幅だけ指定すれば比率は崩れない。
 */
export function AlertEmblem({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 148 148"
      className={className}
      role="img"
      aria-label="外部信号による干渉を検知"
    >
      <defs>
        <radialGradient id="alert-emblem-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FF5A72" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#FF5A72" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* 元の座標系を viewBox の中心に合わせる */}
      <g transform="translate(-122.5 -162)">
        <circle cx="196.5" cy="236" r="74" fill="url(#alert-emblem-glow)" />
        <circle
          cx="196.5"
          cy="236"
          r="74"
          fill="none"
          stroke="#FF5A72"
          strokeWidth="1"
          strokeOpacity="0.25"
          strokeDasharray="3 5"
        />
        <circle
          cx="196.5"
          cy="236"
          r="58"
          fill="none"
          stroke="#FF5A72"
          strokeWidth="1"
          strokeOpacity="0.45"
        />
        <circle
          cx="196.5"
          cy="236"
          r="42"
          fill="none"
          stroke="#FF5A72"
          strokeWidth="1"
          strokeOpacity="0.8"
        />
        <circle
          cx="196.5"
          cy="236"
          r="32"
          fill="#2A0F1E"
          stroke="#FF5A72"
          strokeWidth="1.2"
        />
        <path
          d="M196.5 220.28 L212.5 250.68 L180.5 250.68 Z"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.72"
          strokeLinejoin="round"
        />
        <path
          d="M196.5 230.92 L196.5 240.65"
          stroke="#FFFFFF"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <circle cx="196.5" cy="246.12" r="1.76" fill="#FFFFFF" />
      </g>
    </svg>
  );
}
