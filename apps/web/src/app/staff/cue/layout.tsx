import type { Metadata } from "next";

/**
 * 演出担当の端末だけがこの画面を開く。
 *
 * 進行確認とバグ対策は /staff が持つ。こちらには合図を出す操作しか置かない。
 */
export const metadata: Metadata = {
  title: "演出キュー | スタッフ管理サイト",
  description: "宇宙観測ゲーム 手動演出用",
};

export default function StaffCueLayout({ children }: LayoutProps<"/staff/cue">) {
  return children;
}
