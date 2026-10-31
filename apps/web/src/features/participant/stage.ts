import type { ParticipantStateSyncPayload } from "@machikane26/ts-contracts";
import type { TeamRouteKey } from "@/content/participant/routes";

/**
 * Server の状態から決まる「いまの段階」。
 *
 * 参加者 Web から次の段階へ進むボタンは置かない。段階は Server（スタッフ操作・AR の完了）が進め、
 * Web はそれに合わせて画面を切り替える（参加者用webフロー「参加者用webからは直接いけないようにする」）。
 */
export type Stage =
  | "connecting"
  | "standby"
  | "mission1"
  | "analysis"
  | "mission2"
  | "mission3"
  | "target"
  | "transmission"
  | "ended"
  | "clear";

/** A scheduled or playing stop wave is not a confirmed clear. */
export function completionKind(snapshot: ParticipantStateSyncPayload | null): "pending" | "ended" | "clear" {
  if (!snapshot) return "pending";
  if (snapshot.gameClearedAt) return "clear";
  if (snapshot.sessionStatus === "FINISHED" || snapshot.phase === "FINISHED") return "ended";
  return "pending";
}

export function resolveStage(snapshot: ParticipantStateSyncPayload | null): Stage {
  if (!snapshot) return "connecting";
  const completion = completionKind(snapshot);
  if (completion === "clear" || completion === "ended") return completion;
  if (snapshot.phase === "FINAL_TRANSMISSION" || snapshot.stopWaveEffectStarted) {
    return "transmission";
  }
  if (snapshot.sessionStatus === "WAITING") return "standby";

  switch (snapshot.phase) {
    case "OBSERVATION":
      return "mission1";
    case "ANALYSIS":
      return "analysis";
    case "INTERFERENCE":
      if (!snapshot.finalPuzzleUnlocked) return "mission2";
      return snapshot.coordinatesRevealed ? "target" : "mission3";
  }
  return "ended";
}

/**
 * 段階ごとに開いてよい画面。先頭が、段階が変わったときに移る画面。
 * 説明とガイドのように同じ段階の画面どうしは、ボタンで自由に行き来できる。
 */
const STAGE_ROUTES: Record<Exclude<Stage, "connecting">, readonly TeamRouteKey[]> = {
  standby: ["standby"],
  mission1: ["mission1", "mission1Guide"],
  analysis: ["mission1Summary"],
  mission2: ["mission2", "mission2Settings", "mission2Guide"],
  mission3: ["mission3", "mission3Guide"],
  // 解析が 100% になったら座標入力へ（参加者用webフロー 7c）。説明とガイドにも戻れる
  target: ["mission3Target", "mission3TargetMismatch", "mission3", "mission3Guide"],
  // クリア画面へは GAME_CLEARED / 確定 snapshot で進む。
  transmission: ["mission3StopSignal"],
  ended: ["complete"],
  clear: ["complete"],
};

export function allowedRoutes(stage: Stage): readonly TeamRouteKey[] {
  if (stage === "connecting") return [];
  return STAGE_ROUTES[stage];
}
