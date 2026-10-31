import type { Metadata } from "next";
import { NormalExplanation } from "../_components/normal-explanation";

export const metadata: Metadata = {
  title: "NORMAL 謎解き解説",
  description: "研究員の記録を補正し、元素記号・惑星の英語名・色相環から観測条件を読み解きます。",
  robots: { index: false, follow: false },
};

export default function NormalExplanationPage() {
  return <NormalExplanation />;
}
