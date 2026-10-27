/**
 * /mission1/summary の解析結果イラスト。
 *
 * 参照SVG design/web_redesign_svg/svg/06_analysis_result.svg の Illust_BG 以下を
 * そのまま写している（元は x=39.6 y=268 w=313.8 h=134）。
 * div を並べて組むと比率も配置も崩れるため、SVG のまま viewBox で縮尺を取る。
 * ラベルだけは実機で読めるように参照（7.4）より大きくしている。
 */
export function MatterIllust({
  labels,
  className = "",
}: {
  labels: readonly [string, string, string];
  className?: string;
}) {
  const [left, matter, right] = labels;

  return (
    <svg
      viewBox="0 0 313.8 134"
      className={className}
      role="img"
      aria-label={`${left}と${right}の照射で見え方が変わる${matter}`}
    >
      <defs>
        <radialGradient id="matter-illust-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#9AA8FF" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#9AA8FF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="matter-illust-body" cx="38%" cy="32%" r="78%">
          <stop offset="0%" stopColor="#4A5BB5" />
          <stop offset="60%" stopColor="#242F74" />
          <stop offset="100%" stopColor="#141C4A" />
        </radialGradient>
      </defs>

      {/* 元の座標系（x=39.6, y=268 起点）を viewBox の原点に合わせる */}
      <g transform="translate(-39.6 -268)">
        <rect
          x="39.6"
          y="268"
          width="313.8"
          height="134"
          rx="8.8"
          fill="#0A1230"
          stroke="#1F3163"
          strokeWidth="1"
        />

        <circle cx="196.5" cy="334" r="64" fill="url(#matter-illust-glow)" />
        <circle
          cx="196.5"
          cy="334"
          r="40"
          fill="url(#matter-illust-body)"
          stroke="#9AA8FF"
          strokeWidth="1"
          strokeOpacity="0.6"
        />

        {/* 未知物質の表面の模様 */}
        <g opacity="0.9" fill="#FFFFFF">
          <circle cx="180.9" cy="351.4" r="1.8" />
          <circle cx="187.66" cy="349.56" r="1.57" />
          <circle cx="191.3" cy="340.36" r="1.24" />
          <circle cx="199.62" cy="338.52" r="1.12" />
          <circle cx="186.1" cy="332.08" r="1.24" />
          <circle cx="178.82" cy="327.48" r="1.12" />
          <circle cx="206.9" cy="333" r="1.12" />
          <circle cx="203.78" cy="325.64" r="0.9" />
          <circle cx="202.74" cy="316.44" r="1.35" />
          <circle cx="193.38" cy="315.52" r="1.01" />
          <circle cx="214.18" cy="336.68" r="0.9" />
        </g>

        <circle cx="75.6" cy="302" r="12" fill="#4F8BFF" opacity="0.25" />
        <circle cx="75.6" cy="302" r="4.5" fill="#4F8BFF" />
        <path
          d="M83.6 306 L152.5 328"
          stroke="#4F8BFF"
          strokeWidth="1.2"
          strokeDasharray="2 4"
        />

        <circle cx="317.4" cy="302" r="12" fill="#FF5A6A" opacity="0.25" />
        <circle cx="317.4" cy="302" r="4.5" fill="#FF5A6A" />
        <path
          d="M309.4 306 L240.5 328"
          stroke="#FF5A6A"
          strokeWidth="1.2"
          strokeDasharray="2 4"
        />

        <g
          fontFamily="var(--font-noto-sans-jp), sans-serif"
          fontSize="10"
          fontWeight="500"
          fill="#9DB2DA"
          textAnchor="middle"
        >
          <text x="75.6" y="326">{left}</text>
          <text x="317.4" y="326">{right}</text>
          <text x="196.5" y="394">{matter}</text>
        </g>
      </g>
    </svg>
  );
}
