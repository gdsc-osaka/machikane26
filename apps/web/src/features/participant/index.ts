/**
 * 参加者 Web と Game Server のやり取り。
 *
 * 画面はここから hooks とコンポーネントだけを使う。通信の中身（WebSocket・モック）は
 * client.ts の interface の裏に隠れている。
 */
export {
  ParticipantGameProvider,
  useParticipantClient,
  useParticipantState,
} from "./provider";
export { StageGuard } from "./components/stage-guard";
export { StopWaveOverlay } from "./components/stop-wave-overlay";
export { ConnectionOverlay } from "./components/connection-overlay";
export { DevPanel } from "./components/dev-panel";
export { AfterStoryDeadlineGate } from "./components/after-story-deadline-gate";
export { AFTER_STORY_PUBLIC_UNTIL } from "./after-story-deadline";
export { useAfterStoryDeadline } from "./use-after-story-deadline";
export { clearMockProgress } from "./mock/mock-client";
export { isServerMode } from "./server-url";
export { serverNow } from "./server-time";
export {
  readJoinedTeam,
  redeemJoinCodeOnce,
  rememberJoinedTeam,
  type JoinFailure,
} from "./join";
export { resolveStage, allowedRoutes, type Stage } from "./stage";
export type { ParticipantGameState } from "./state";
export {
  describeRequestError,
  NotSyncedError,
  type InterferenceValues,
  type ParticipantGameClient,
} from "./client";
