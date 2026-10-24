import { stars } from "./stars.data";

export function SpaceBackground() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10">
      <svg
        className="h-full w-full"
        viewBox="0 0 393 852"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id="bg-fill" x1="0" y1="0" x2="0" y2="852" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--color-bg-top)" />
            <stop offset="1" stopColor="var(--color-bg-bottom)" />
          </linearGradient>
          <radialGradient
            id="bg-nebula-1"
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(334.05 170.4) scale(294.75)"
          >
            <stop offset="0" stopColor="var(--color-accent-purple-deep)" stopOpacity="0.32" />
            <stop offset="1" stopColor="var(--color-accent-purple-deep)" stopOpacity="0" />
          </radialGradient>
          <radialGradient
            id="bg-nebula-2"
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(19.65 613.44) scale(314.4)"
          >
            <stop offset="0" stopColor="var(--color-accent-teal)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--color-accent-teal)" stopOpacity="0" />
          </radialGradient>
          <radialGradient
            id="bg-planet"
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
            id="bg-planet-glow"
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

        <rect width="393" height="852" fill="url(#bg-fill)" />
        <rect width="393" height="852" fill="url(#bg-nebula-1)" />
        <rect width="393" height="852" fill="url(#bg-nebula-2)" />

        <g>
          {stars.map((star) => (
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
          stroke="var(--color-line-orbit)"
          strokeWidth="1"
          fill="none"
        />

        <path d="M393 696.02 A167.42 167.42 0 0 0 274.97 852 L393 852 Z" fill="url(#bg-planet-glow)" />
        <path
          d="M393 731.48 A133.94 133.94 0 0 0 308.47 852 L393 852 Z"
          fill="url(#bg-planet)"
          stroke="var(--color-planet-edge)"
          strokeWidth="1.2"
          strokeOpacity="0.7"
        />
        <path
          d="M370.09 804 L371.48 809.61 L377.09 811 L371.48 812.39 L370.09 818 L368.7 812.39 L363.09 811 L368.7 809.61 Z"
          fill="#ffffff"
        />
      </svg>
    </div>
  );
}
