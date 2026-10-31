import type { Metadata } from "next";
import { EasyExplanation } from "../_components/easy-explanation";

export const metadata: Metadata = {
  title: "EASY 謎解き解説",
  description: "研究員の報告と付箋、時計盤と星座早見表から、波長・感度と3回の観測条件を読み解きます。",
  robots: { index: false, follow: false },
};

export default function EasyExplanationPage() {
  return <EasyExplanation />;
}
