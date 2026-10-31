import type { Metadata } from "next";
import { ReserveFlow } from "@/features/reserve/reserve-flow";

export const metadata: Metadata = {
  title: "参加予約｜星からの信号を解読せよ",
  description: "AR謎解き脱出ゲーム『星からの信号を解読せよ』の参加予約ページ。",
};

export default function ReservePage() {
  return <ReserveFlow />;
}
