import { resetMissionTimer } from "./mission-timer";
import { clearSessionPrefix } from "./session-state";
import { teamStoragePrefix } from "@/content/participant/answers";
import { teamSegment, type TeamId } from "@/content/participant/routes";

/**
 * 参加登録し直したときに、この端末に残っている前回の入力・残り時間を消す。
 */
export function resetLocalProgress(teamId: TeamId) {
  clearSessionPrefix(teamStoragePrefix(teamSegment(teamId)));
  resetMissionTimer();
}
