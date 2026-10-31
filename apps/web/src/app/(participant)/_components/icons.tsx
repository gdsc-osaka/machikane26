import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

export function SparkleIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 12 12" fill="currentColor" className={className} aria-hidden {...props}>
      <path d="M6 0 L7 4 L11 5 L7 6 L6 10 L5 6 L1 5 L5 4 Z" />
    </svg>
  );
}

export function LabLogoIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 52 44" fill="none" className={className} aria-hidden {...props}>
      <circle cx="31.72" cy="27.35" r="7.49" stroke="currentColor" strokeWidth="1.41" />
      <ellipse
        cx="31.72"
        cy="27.35"
        rx="13.22"
        ry="4.41"
        transform="rotate(-28 31.72 27.35)"
        stroke="currentColor"
        strokeWidth="1.41"
      />
      <path
        d="M42.3 13.25 L43.08 16.43 L46.26 17.22 L43.08 18 L42.3 21.18 L41.51 18 L38.33 17.22 L41.51 16.43 Z"
        fill="currentColor"
      />
      <circle cx="20.71" cy="37.48" r="0.97" fill="currentColor" />
    </svg>
  );
}

export function TeamIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 14 9" fill="currentColor" className={className} aria-hidden {...props}>
      <circle cx="6.88" cy="2.99" r="1.85" />
      <circle cx="3" cy="3.87" r="1.41" />
      <circle cx="10.75" cy="3.87" r="1.41" />
      <path d="M3.7 9 C3.7 5.52 10.05 5.52 10.05 9 Z" />
      <path d="M0.53 8.51 C0.53 5.87 4.41 5.52 4.76 6.75 L4.06 8.51 Z" />
      <path d="M13.22 8.51 C13.22 5.87 9.34 5.52 8.99 6.75 L9.7 8.51 Z" />
    </svg>
  );
}

export function TargetIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 26 26" fill="none" className={className} aria-hidden {...props}>
      <g stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
        <circle cx="13" cy="13" r="8.5" />
        <circle cx="13" cy="13" r="3.6" />
        <path d="M13 4.5 V1.5 M13 21.5 V24.5 M4.5 13 H1.5 M21.5 13 H24.5" />
      </g>
    </svg>
  );
}

export function PenSheetIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 26 26" fill="none" className={className} aria-hidden {...props}>
      <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="13" cy="13" r="12.9" strokeWidth="1.15" />
        <path d="M13.32 6.4 L7.16 6.4 L7.16 19.6 L16.84 19.6 L16.84 14.32" strokeWidth="1.25" />
        <path d="M10.68 15.2 L11.12 12.56 L16.84 6.84 L19.04 9.04 L13.32 14.76 Z" strokeWidth="1.25" />
      </g>
    </svg>
  );
}

export function BookIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 18 16" fill="none" className={className} aria-hidden {...props}>
      <path
        d="M8.92 1.76 C6.28 0 3.2 0 1 0.88 L1 14.08 C3.2 13.2 6.28 13.2 8.92 14.52 C11.56 13.2 14.64 13.2 16.84 14.08 L16.84 0.88 C14.64 0 11.56 0 8.92 1.76 Z M8.92 1.76 L8.92 14.52"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DatabaseIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 17" fill="none" className={className} aria-hidden {...props}>
      <g stroke="currentColor" strokeWidth="1.4">
        <ellipse cx="8" cy="3.1" rx="7" ry="2.6" />
        <path d="M1 3.1 V14.1 A7 2.6 0 0 0 15 14.1 V3.1 M1 8.6 A7 2.6 0 0 0 15 8.6" />
      </g>
    </svg>
  );
}

export function ArrowRightIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 12 10" fill="none" className={className} aria-hidden {...props}>
      <path
        d="M1 5 H10.6 M6.4 1 L10.6 5 L6.4 9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function MapPinIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 20" fill="none" className={className} aria-hidden {...props}>
      <g stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
        <path d="M8 18.8 C8 18.8 1.2 12.2 1.2 7.6 A6.8 6.8 0 0 1 14.8 7.6 C14.8 12.2 8 18.8 8 18.8 Z" />
        <circle cx="8" cy="7.6" r="2.4" />
      </g>
    </svg>
  );
}

export function ClockIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden {...props}>
      <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10.6" strokeWidth="1.94" />
        <path d="M12 6.3 L12 12 L16 15.1" strokeWidth="1.76" />
      </g>
    </svg>
  );
}

export function CheckIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden {...props}>
      <path
        d="M4.6 12.6 L9.6 17.6 L19.4 6.8"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
