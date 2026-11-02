import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AfterStoryDeadlineGate } from "@/features/participant";

/** URLを知っている人なら誰でも読める公開ページ。検索エンジンには載せない。 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AfterStoryLayout({ children }: { children: ReactNode }) {
  return <AfterStoryDeadlineGate>{children}</AfterStoryDeadlineGate>;
}
