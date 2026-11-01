import type { Metadata } from "next";
import type { ReactNode } from "react";

/**
 * 進行担当の端末が開く画面。ゲーム開始から停止波までの合図をここだけで出す。
 *
 * チームごとの様子と救済は /staff/teams、開場前の準備は /staff が持つ。
 */
export const metadata: Metadata = {
  title: "進行 | スタッフ管理サイト",
  description: "宇宙観測ゲーム 手動演出用",
};

export default function StaffCueLayout({ children }: { children: ReactNode }) {
  return children;
}
