export function Badge({
  children,
  tone = "dim",
}: {
  children: React.ReactNode;
  tone?: "dim" | "cyan" | "amber" | "red" | "green";
}) {
  const toneClasses: Record<string, string> = {
    dim: "bg-base-panel2 text-signal-dim border-base-line",
    cyan: "bg-signal-cyan/10 text-signal-cyan border-signal-cyan/40",
    amber: "bg-signal-amber/10 text-signal-amber border-signal-amber/40",
    red: "bg-signal-red/10 text-signal-red border-signal-red/40",
    green: "bg-signal-green/10 text-signal-green border-signal-green/40",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs ${toneClasses[tone]}`}
    >
      {children}
    </span>
  );
}
