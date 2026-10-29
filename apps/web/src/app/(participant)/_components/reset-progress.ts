import { resetMissionTimer } from "./mission-timer";
import { clearSessionPrefix } from "./session-state";
import { clearMockProgress } from "@/features/participant";
import { teamStoragePrefix } from "@/content/participant/inputs";
import { teamSegment, type TeamId } from "@/content/participant/routes";

/**
 * 参加登録し直したときに、この端末に残っている前回の入力・残り時間・（モックの）進行を消す。
 * Server の状態には触れない（本物の Server では、進行は STATE_SYNC から戻る）。
 */
export function resetLocalProgress(teamId: TeamId) {
  clearSessionPrefix(teamStoragePrefix(teamSegment(teamId)));
  resetMissionTimer();
  clearMockProgress(teamId);
}
