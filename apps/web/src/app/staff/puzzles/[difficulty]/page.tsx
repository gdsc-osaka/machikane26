import Link from "next/link";
import { notFound } from "next/navigation";
import { EasyExplanation } from "@/app/(participant)/after-story/puzzles/_components/easy-explanation";
import { NormalExplanation } from "@/app/(participant)/after-story/puzzles/_components/normal-explanation";
import { HardExplanation } from "@/app/(participant)/after-story/puzzles/_components/hard-explanation";

const difficulties = ["easy", "normal", "hard"] as const;

export function generateStaticParams() {
  return difficulties.map(difficulty => ({ difficulty }));
}

export default async function StaffExplanationPage({ params }: { params: Promise<{ difficulty: string }> }) {
  const { difficulty } = await params;
  if (!difficulties.some(value => value === difficulty)) notFound();
  return <>
    <nav aria-label="解説の難易度" className="mb-4 grid grid-cols-3 gap-2">
      {difficulties.map(value => <Link key={value} href={`/staff/puzzles/${value}`}
        aria-current={difficulty === value ? "page" : undefined}
        className={`flex min-h-11 items-center justify-center rounded-lg border px-3 py-3 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-cyan ${difficulty === value
          ? "border-signal-cyan bg-signal-cyan/15 text-signal-cyan"
          : "border-base-line bg-base-panel text-white hover:border-signal-cyan/60 hover:bg-base-panel2"}`}>
        {value.toUpperCase()}
      </Link>)}
    </nav>
    {difficulty === "easy" ? <EasyExplanation staff /> : difficulty === "normal" ? <NormalExplanation staff /> : <HardExplanation staff />}
  </>;
}
