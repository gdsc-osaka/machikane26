"use client";

import { AnalysisMeter } from "@/app/(participant)/_components/analysis-meter";
import { SubButton } from "@/app/(participant)/_components/ui";
import { useTeamRoutes } from "@/app/(participant)/_components/use-team";
import { useParticipantState } from "@/features/participant";

/** Server から大謎の完了（FINAL_PUZZLE_COMPLETION_CONFIRMED）が届いたら 100% にする */
export function LiveAnalysisMeter({ hint }: { hint?: string }) {
  const { snapshot } = useParticipantState();
  return <AnalysisMeter percent={snapshot?.coordinatesRevealed ? 100 : null} hint={hint} />;
}

/** 解析が終わったら座標入力へのボタンを出す（段階が変わると StageGuard が自動でも移す） */
export function TargetLink() {
  const { snapshot } = useParticipantState();
  const routes = useTeamRoutes();
  if (!snapshot?.coordinatesRevealed) return null;
  return <SubButton href={routes.mission3Target}>座標を入力する</SubButton>;
}
