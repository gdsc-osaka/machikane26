import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Inter, JetBrains_Mono } from "next/font/google";
import { StaffSessionProvider } from "@/features/staff/session-management/StaffSessionProvider";
import { StaffAuthGate } from "@/features/staff/components/StaffAuthGate";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-staff-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-staff-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "研究室モニター | スタッフ管理サイト",
  description: "宇宙観測研究室 スタッフ管理サイト",
};

/**
 * スタッフ画面だけの見た目をここで閉じる。
 *
 * ルートのレイアウトは参加者Webなど他の画面も使うので触らない。
 * font-sans / font-mono が指す変数をこの階層だけ差し替えることで、
 * 既存のクラス名を変えずにフォントを切り替えている。
 */
export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <div
      className={`${inter.variable} ${jetbrainsMono.variable} min-h-screen bg-base-bg text-[#dfe6e9]`}
      style={
        {
          "--font-sans": "var(--font-staff-sans)",
          "--font-mono": "var(--font-staff-mono)",
        } as React.CSSProperties
      }
    >
      <StaffAuthGate><StaffSessionProvider>{children}</StaffSessionProvider></StaffAuthGate>
    </div>
  );
}
