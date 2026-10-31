import type { Metadata } from "next";
import type { ReactNode } from "react";
import { StaffNav } from "@/features/staff/components/StaffNav";

export const metadata: Metadata = {
  title: "謎の解説 | スタッフ管理サイト",
  robots: { index: false, follow: false },
};

export default function StaffPuzzlesLayout({ children }: { children: ReactNode }) {
  return <>
    <StaffNav />
    <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <header className="mb-5 space-y-2">
        <p className="text-xs font-semibold tracking-widest text-signal-cyan">スタッフ資料</p>
        <h1 className="text-2xl font-bold text-white">謎の解説</h1>
        <p className="text-sm leading-relaxed text-signal-dim">参加者が選んだ難易度の解説を開いてください。画像はタップすると拡大できます。</p>
      </header>
      {children}
    </main>
  </>;
}
