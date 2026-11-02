// Stable Staff API facade: only the authenticated management API selects the game session.
import type { GameApi } from "./GameApi";
import { mockGameApi, puzzleConfig } from "./mockApi";
import { createWsGameApi } from "./wsGameApi";
import type { TeamId } from "@machikane/core";
import { staffWebSocketEndpoint } from "./staff-connection";

export const isMock = process.env.NEXT_PUBLIC_STAFF_MODE === "mock";
let ws: ReturnType<typeof createWsGameApi> | null = null;
let target: string | null = null;
let writable = false;
let startAllowed = false;
let unsubscribe: (() => void) | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function setStaffSessionTarget(sessionId: string | null, allowOperations: boolean, allowGameStart = false): void {
  if (isMock) return;
  writable = allowOperations;
  startAllowed = allowGameStart;
  if (target === sessionId) { notify(); return; }
  unsubscribe?.();
  ws?.dispose();
  ws = null;
  target = sessionId;
  if (sessionId !== null) {
    ws = createWsGameApi({ url: staffWebSocketEndpoint(window.location.href), sessionId, puzzle: { points: puzzleConfig.points, teams: [] }, connections: [] });
    unsubscribe = ws.subscribe(notify);
  }
  notify();
}

function readable(): GameApi {
  if (isMock) return mockGameApi;
  if (!ws) throw new Error("現在のセッションを確認しています。");
  return ws;
}
function active(): GameApi {
  if (!isMock && (!writable || !isConnected())) throw new Error("接続と現在のセッションを確認できるまで操作できません。");
  return readable();
}
function startable(): GameApi {
  if (!isMock && (!startAllowed || !isConnected())) throw new Error("接続と開始前のセッションを確認できるまでゲームを開始できません。");
  return readable();
}
export const api: GameApi = {
  getSnapshot: () => readable().getSnapshot(),
  subscribe(listener) {
    if (isMock) return mockGameApi.subscribe(listener);
    listeners.add(listener);
    listener();
    return () => { listeners.delete(listener); };
  },
  joinTeam: (team) => active().joinTeam(team),
  startGame: () => startable().startGame(),
  startAnalysis: () => active().startAnalysis(),
  startInterference: () => active().startInterference(),
  adjustInterferenceDeadline: (deltaSec) => active().adjustInterferenceDeadline(deltaSec),
  requestFinalTransmission: () => active().requestFinalTransmission(),
  startStopWaveEffect: () => active().startStopWaveEffect(),
  rewindPhase: (fromPhase) => active().rewindPhase(fromPhase),
  forceClearInterference: (team) => active().forceClearInterference(team),
  setFinalPuzzleStep: (team, step) => active().setFinalPuzzleStep(team, step),
  markTeamReady: (team) => active().markTeamReady(team),
  updateSettings: (team, patch) => active().updateSettings(team, patch),
  resetTeam: (team) => active().resetTeam(team),
  resetSession: () => active().resetSession(),
  submitObservation: (input) => active().submitObservation(input),
};

/** QR発行はWAITING中の現sessionに送る運営操作。通常のゲーム操作許可とは分ける。 */
export function issueParticipantJoinQr(sessionId: string, teamId: TeamId, requestId: string): Promise<void> {
  if (isMock) return Promise.reject(new Error("モック表示では参加QRを発行できません。"));
  if (target !== sessionId || ws === null) return Promise.reject(new Error("対象sessionのServer接続を確認できません。"));
  if (!ws.ready()) return Promise.reject(new Error("Staff WebSocketの同期完了を待っています。"));
  return ws.requestParticipantJoinQr(teamId, requestId).then(() => undefined);
}

export function isConnected(): boolean {
  return isMock || ws?.ready() === true;
}

export function pauseStaffOperations(): void { writable = false; startAllowed = false; notify(); }

/** #52's authentication gate owns logout, expiry and invalidation. */
export function disposeStaffApi(): void { setStaffSessionTarget(null, false); }
