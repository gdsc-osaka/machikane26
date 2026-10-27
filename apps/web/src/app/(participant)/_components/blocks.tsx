import type { ReactNode } from "react";
import { Card, SunkenPanel } from "./ui";

export function AlertStrip({ label, sub }: { label: string; sub: string }) {
  return (
    <div className="-mx-4 -mt-4 mb-1 flex items-center justify-between gap-3 border-y border-danger/40 bg-danger/10 px-4 py-1.5">
      <span className="text-label font-bold tracking-[0.12em] text-danger">
        {label}
      </span>
      <span className="text-label font-bold tracking-[0.04em] text-danger">
        {sub}
      </span>
    </div>
  );
}

export function StatusStrip({
  items,
}: {
  items: readonly {
    key: string;
    value: string;
    tone?: "default" | "danger" | "success" | "muted";
  }[];
}) {
  const tones = {
    default: "text-white",
    danger: "text-danger-soft",
    success: "text-success",
    muted: "text-text-muted",
  } as const;

  return (
    <div className="flex items-stretch rounded-chip border border-line-raised bg-surface-raised">
      {items.map((item, index) => (
        <div
          key={item.key}
          className={`flex-1 px-2.5 py-1.5 ${index > 0 ? "border-l border-line-soft" : ""}`}
        >
          <p className="text-label font-bold tracking-[0.1em] text-text-muted">
            {item.key}
          </p>
          <p className={`text-caption font-bold ${tones[item.tone ?? "default"]}`}>
            {item.value}
          </p>
        </div>
      ))}
    </div>
  );
}

export function SectionHeading({
  icon,
  children,
}: {
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      {icon ? (
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface-icon text-accent">
          {icon}
        </span>
      ) : null}
      <h2 className="text-h2 font-bold tracking-[0.02em] text-text-strong">
        {children}
      </h2>
    </div>
  );
}

export function StepList({
  steps,
  tone = "accent",
}: {
  steps: readonly { text: string; highlight?: boolean }[];
  tone?: "accent" | "warning";
}) {
  const base =
    tone === "warning"
      ? "border-warning/40 text-warning"
      : "border-accent/40 text-accent";

  return (
    <ol className="flex flex-col gap-1.5">
      {steps.map((step, index) => (
        <li key={step.text} className="flex gap-3">
          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border bg-surface-sunken text-caption font-bold ${
              step.highlight ? "border-warning/40 text-warning" : base
            }`}
          >
            {index + 1}
          </span>
          <p className="flex-1 text-pretty pt-0.5 text-body font-medium tracking-[0.03em] text-text">
            {step.text}
          </p>
        </li>
      ))}
    </ol>
  );
}

export function NoteBox({
  children,
  tone = "info",
  align = "start",
}: {
  children: ReactNode;
  tone?: "info" | "warning" | "danger";
  /**
   * center: 1〜2行の短い注意書き。幅を内容に合わせて中央に置き、横に細長くならないよう
   * 22文字ほどで折り返す（文節の切れ目で、行の長さをそろえて）。
   */
  align?: "start" | "center";
}) {
  const tones = {
    info: "border-accent/30 bg-accent/5 text-[#7fc4f5]",
    warning: "border-warning/35 bg-warning/5 text-warning",
    danger: "border-danger/35 bg-danger/5 text-danger-soft",
  } as const;

  return (
    <p
      className={`rounded-chip border font-medium leading-snug ${tones[tone]} ${
        align === "center"
          ? "mx-auto w-fit max-w-[22em] text-balance px-4 py-2 text-center text-body [word-break:auto-phrase]"
          : "text-pretty px-3 py-1.5 text-caption"
      }`}
    >
      {children}
    </p>
  );
}

export function OptionGrid({
  options,
  columns = 3,
}: {
  options: readonly { label: string; sub?: string; selected?: boolean }[];
  columns?: 2 | 3 | 4;
}) {
  const cols = { 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4" } as const;

  return (
    <div className={`grid gap-2.5 ${cols[columns]}`}>
      {options.map((option) => (
        <div
          key={option.label}
          aria-current={option.selected ? "true" : undefined}
          className={`flex flex-col items-center gap-1 rounded-chip border px-2 py-3 text-center ${
            option.selected
              ? "border-accent bg-accent/10 text-white"
              : "border-line-sunken bg-surface-sunken text-text"
          }`}
        >
          <span className="text-sub font-bold tracking-[0.04em]">
            {option.label}
          </span>
          {option.sub ? (
            <span className="text-label text-text-muted">{option.sub}</span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

export function DataRows({
  head,
  rows,
}: {
  head: readonly string[];
  rows: readonly {
    cells: readonly string[];
    state: string;
    tone: "success" | "muted";
    highlight?: boolean;
  }[];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr>
            {head.map((cell) => (
              <th
                key={cell}
                className="pb-2 text-label font-bold tracking-[0.08em] text-text-muted"
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.cells[0]}
              className={`border-t border-line-soft ${row.highlight ? "bg-accent/5" : ""}`}
            >
              {row.cells.map((cell, index) => (
                <td
                  key={`${cell}-${String(index)}`}
                  className={`py-2.5 text-caption ${
                    index === 0
                      ? "font-bold text-text-strong"
                      : "font-medium text-text"
                  }`}
                >
                  {cell}
                </td>
              ))}
              <td className="py-2.5 text-right">
                <span
                  className={`text-label font-bold ${
                    row.tone === "success" ? "text-success" : "text-text-muted"
                  }`}
                >
                  {row.state}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BigMetric({
  label,
  value,
  unit,
  sub,
  tone = "accent",
}: {
  label: string;
  value: string;
  unit?: string;
  sub?: string;
  tone?: "accent" | "danger";
}) {
  return (
    <SunkenPanel className="flex items-end justify-between px-4 py-3">
      <div>
        <p className="text-label font-bold tracking-[0.12em] text-text-muted">
          {label}
        </p>
        <p className="mt-1 flex items-baseline gap-1">
          <span className="text-display font-extrabold tabular-nums text-white">
            {value}
          </span>
          {unit ? <span className="text-body text-text-muted">{unit}</span> : null}
        </p>
      </div>
      {sub ? (
        <span
          className={`text-caption font-bold tracking-[0.08em] ${
            tone === "danger" ? "text-danger-soft" : "text-success"
          }`}
        >
          {sub}
        </span>
      ) : null}
    </SunkenPanel>
  );
}

export function MeterCard({
  label,
  value,
  ratio,
  tone = "accent",
}: {
  label: string;
  value: string;
  ratio: number;
  tone?: "accent" | "warning";
}) {
  const clamped = Math.min(Math.max(ratio, 0), 1);

  return (
    <Card className="pad-card px-4">
      <div className="flex items-baseline justify-between">
        <p className="text-label font-bold tracking-[0.1em] text-text-muted">
          {label}
        </p>
        <p
          className={`text-body font-bold tabular-nums ${
            tone === "warning" ? "text-warning" : "text-accent"
          }`}
        >
          {value}
        </p>
      </div>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-surface-chip-alt"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped * 100)}
        aria-label={label}
      >
        <div
          className={`h-full rounded-full ${
            tone === "warning"
              ? "bg-gradient-to-r from-warning to-danger"
              : "bg-gradient-to-r from-accent to-accent-purple"
          }`}
          style={{ width: `${clamped * 100}%` }}
        />
      </div>
    </Card>
  );
}
