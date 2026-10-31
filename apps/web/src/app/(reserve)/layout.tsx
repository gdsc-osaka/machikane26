import type { ReactNode } from "react";
import { SpaceBackground } from "@/app/(participant)/_components/space-background";
import { LabLogoIcon, SparkleIcon } from "@/app/(participant)/_components/icons";

/**
 * 予約画面の枠。参加者画面と同じ世界観で揃えるが、ヘッダーは予約専用にする。
 * 参加者側の SiteHeader はチーム表示を含み、ゲーム進行の文脈に属するため使わない。
 * 予約からゲーム画面へ入る導線は置かない（予約とゲーム入場は別の経路）。
 */
export default function ReserveLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SpaceBackground />
      <header className="sticky top-0 z-10 bg-gradient-to-r from-header-from to-header-to">
        <div className="mx-auto flex h-[50px] w-full max-w-[393px] items-center gap-2 px-4">
          <LabLogoIcon className="h-[44px] w-[52px] shrink-0 text-white" />
          <span className="text-header font-bold tracking-[0.06em] text-white">宇宙観測研究室</span>
          <SparkleIcon className="h-3 w-3 shrink-0 text-white/85" />
        </div>
        <div className="h-[1.5px] bg-gradient-to-r from-accent-bright/20 via-[#5ab8ff] to-accent-purple/20" />
      </header>
      <main className="mx-auto flex w-full max-w-[393px] flex-1 flex-col pad-page px-4">
        {children}
      </main>
    </>
  );
}
