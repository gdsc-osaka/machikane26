import type { Metadata } from "next";
import { HardExplanation } from "../_components/hard-explanation";

export const metadata: Metadata = {
  title: "HARD 謎解き解説",
  description: "Prizmと元素記号、干支の方向、壁に映る残像から、波長と3回の観測条件を読み解きます。",
  robots: { index: false, follow: false },
};

export default function HardExplanationPage() {
  return <HardExplanation />;
}
