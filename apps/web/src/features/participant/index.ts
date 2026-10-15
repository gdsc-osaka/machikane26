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
export { ConnectionOverlay } from "./components/connection-overlay";
export { DevPanel } from "./components/dev-panel";
export { resolveStage, allowedRoutes, type Stage } from "./stage";
export type { ParticipantGameState } from "./state";
export {
  NotSyncedError,
  UnsupportedOperationError,
  type InterferenceValues,
  type ParticipantGameClient,
} from "./client";
