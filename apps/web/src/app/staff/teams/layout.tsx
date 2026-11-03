import type { Metadata } from "next";
import type { ReactNode } from "react";

/**
 * 進行担当と復旧担当は別の端末・別タブでこの画面と /staff/cue を開く。
 * タブの見出しで見分けられるよう、この画面だけの題名を与える。
 */
export const metadata: Metadata = {
  title: "チーム状況 | スタッフ管理サイト",
  description: "宇宙観測ゲーム チームの進行と復旧操作",
};

export default function StaffTeamsLayout({ children }: { children: ReactNode }) {
  return children;
}
