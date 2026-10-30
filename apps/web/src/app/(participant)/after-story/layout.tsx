import type { ReactNode } from "react";
import { AfterStoryAccessGate } from "@/features/participant";

export default function AfterStoryLayout({ children }: { children: ReactNode }) {
  return <AfterStoryAccessGate>{children}</AfterStoryAccessGate>;
}
