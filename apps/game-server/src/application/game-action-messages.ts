import type { ClientRole } from "../auth/identity";
import { SYNCED_EFFECT_START_DELAY_MS } from "../config/game-timing";
import type { GameAction, GameActionEvent, GameActionResponse } from "../domain/game-actions";
import type { TeamId } from "../domain/ids";
import { REWIND_TARGET_PHASE } from "../domain/phase-rewind";
import { createEnvelope } from "../protocol/envelope";
import type { WebSocketMessage } from "../protocol/transport";

export type AudienceSelector =
	| { scope: "session"; roles: readonly ClientRole[] }
	| { scope: "team"; teamId: TeamId; roles: readonly ClientRole[] };

export interface GameActionEventDelivery {
	message: WebSocketMessage;
	audiences: readonly AudienceSelector[];
}

export function createGameActionResultMessage(
	action: GameAction,
	response: GameActionResponse,
	timestamp = new Date().toISOString(),
): WebSocketMessage | null {
	if (!response.ok) return null;

	switch (action.kind) {
		case "startGame":
			return createEnvelope("GAME_START_REQUESTED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: null,
				stateVersion: response.stateVersion,
				payload: { ok: true, sessionStatus: "ACTIVE", phase: "OBSERVATION" },
			}, timestamp);
		case "startAnalysis":
			return createEnvelope("ANALYSIS_START_REQUESTED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: null,
				stateVersion: response.stateVersion, payload: { ok: true, phase: "ANALYSIS" },
			}, timestamp);
		case "rewindPhase":
			return createEnvelope("PHASE_REWIND_REQUESTED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: null,
				stateVersion: response.stateVersion, payload: { ok: true, phase: REWIND_TARGET_PHASE[action.fromPhase] },
			}, timestamp);
		case "startStopWaveEffect":
			if (response.stopWave === undefined) return null;
			return createEnvelope("STOP_WAVE_EFFECT_REQUESTED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: null,
				stateVersion: response.stateVersion, payload: { ok: true, started: true, ...response.stopWave },
			}, timestamp);
		case "startFinalTransmission":
			return createEnvelope("FINAL_TRANSMISSION_REQUESTED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: null,
				stateVersion: response.stateVersion, payload: { ok: true, phase: "FINAL_TRANSMISSION" },
			}, timestamp);
		case "startInterference":
			return createEnvelope("INTERFERENCE_START_REQUESTED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: null,
				stateVersion: response.stateVersion, payload: { ok: true, phase: "INTERFERENCE" },
			}, timestamp);
		case "forceClearInterference":
			// 運営APIのoperatorはHTTPで答えるのでprotocolのRESULTを持たない。Staffにだけ返す。
			if (action.actor.kind !== "staff") return null;
			return createEnvelope("INTERFERENCE_CLEAR_OVERRIDE_REQUESTED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: null,
				stateVersion: response.stateVersion, payload: { ok: true, teamId: action.teamId },
			}, timestamp);
		case "adjustInterferenceDeadline":
			if (response.interference === undefined) return null;
			return createEnvelope("INTERFERENCE_DEADLINE_ADJUST_REQUESTED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: null,
				stateVersion: response.stateVersion,
				payload: {
					ok: true,
					interferenceStartedAt: response.interference.startedAt,
					interferenceEndsAt: response.interference.endsAt,
				},
			}, timestamp);
		case "confirmInterferenceCleared":
			return null;
		case "interferenceRemovalPresented":
			return createEnvelope("INTERFERENCE_REMOVAL_PRESENTED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: action.teamId,
				stateVersion: response.stateVersion, payload: { ok: true, finalPuzzleUnlocked: true },
			}, timestamp);
		case "markTeamReady":
			return createEnvelope("TEAM_READY_OVERRIDE_REQUESTED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: null,
				stateVersion: response.stateVersion, payload: { ok: true, teamId: action.teamId },
			}, timestamp);
		case "setFinalPuzzleStep":
			return createEnvelope("FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: null,
				stateVersion: response.stateVersion,
				payload: { ok: true, teamId: action.teamId, targetStep: action.targetStep },
			}, timestamp);
		case "finalPuzzleCompleted":
			return createEnvelope("FINAL_PUZZLE_COMPLETED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: action.teamId,
				stateVersion: response.stateVersion, payload: { accepted: true },
			}, timestamp);
	}
}

/**
 * TEAM_READY。参加者が自分で座標を入れたときと、Staffが代理で立てたときの両方から使う。
 * 同じmessageを2か所で組むと、片方だけ宛先が変わったときに気づけない。
 */
export function createTeamReadyDelivery(
	sessionId: string,
	teamId: TeamId,
	stateVersion: number,
	timestamp?: string,
): GameActionEventDelivery {
	return {
		message: createEnvelope("TEAM_READY", { sessionId, teamId, stateVersion, payload: { ready: true } }, timestamp),
		audiences: [
			{ scope: "team", teamId, roles: ["PARTICIPANT_WEB"] },
			{ scope: "session", roles: ["STAFF_WEB"] },
		],
	};
}

/**
 * Shared start time for an instant effect that AR, LED and sound play together. Derived from the
 * committed occurredAt, so a Hardware relay retry carries the same time instead of a later one.
 */
function syncedEffectAt(occurredAt: string): string {
	return new Date(Date.parse(occurredAt) + SYNCED_EFFECT_START_DELAY_MS).toISOString();
}

export function createGameActionEventDelivery(event: GameActionEvent): GameActionEventDelivery {
	switch (event.kind) {
		case "stopWaveEffectStarted":
			return {
				message: createEnvelope("STOP_WAVE_EFFECT_STARTED", {
					sessionId: event.sessionId, teamId: null, stateVersion: event.stateVersion,
					payload: { started: true, startedAt: event.startedAt, endsAt: event.endsAt },
				}, event.occurredAt),
				audiences: [{ scope: "session", roles: ["PARTICIPANT_WEB", "STAFF_WEB", "AR"] }],
			};
		case "gameCleared":
			return {
				message: createEnvelope("GAME_CLEARED", {
					sessionId: event.sessionId, teamId: null, stateVersion: event.stateVersion,
					payload: { clearedAt: event.clearedAt },
				}, event.occurredAt),
				audiences: [{ scope: "session", roles: ["PARTICIPANT_WEB", "STAFF_WEB"] }],
			};
		case "finalTransmissionStarted":
			return {
				message: createEnvelope("FINAL_TRANSMISSION_STARTED", {
					sessionId: event.sessionId, teamId: null, stateVersion: event.stateVersion,
					payload: { phase: "FINAL_TRANSMISSION" },
				}, event.occurredAt),
				audiences: [{ scope: "session", roles: ["PARTICIPANT_WEB", "STAFF_WEB", "AR"] }],
			};
		case "interferenceStarted":
			return {
				message: createEnvelope("INTERFERENCE_STARTED", {
					sessionId: event.sessionId, teamId: null, stateVersion: event.stateVersion,
					payload: { phase: "INTERFERENCE", effectAt: syncedEffectAt(event.occurredAt) },
				}, event.occurredAt),
				audiences: [{ scope: "session", roles: ["PARTICIPANT_WEB", "STAFF_WEB", "AR", "HARDWARE"] }],
			};
		case "interferenceCleared":
			return {
				message: createEnvelope("INTERFERENCE_CLEARED", {
					sessionId: event.sessionId, teamId: event.teamId, stateVersion: event.stateVersion,
					payload: { cleared: true },
				}, event.occurredAt),
				audiences: [{ scope: "team", teamId: event.teamId, roles: ["AR"] }],
			};
		case "teamInterferenceCompleted":
			return {
				message: createEnvelope("INTERFERENCE_COMPLETED", {
					sessionId: event.sessionId, teamId: event.teamId, stateVersion: event.stateVersion,
					payload: { completed: true, effectType: "SUCCESS_SOUND" },
				}, event.occurredAt),
				audiences: [{ scope: "session", roles: ["HARDWARE"] }],
			};
		case "allTeamsInterferenceCompleted":
			return {
				message: createEnvelope("INTERFERENCE_ALL_TEAMS_COMPLETED", {
					sessionId: event.sessionId, teamId: null, stateVersion: event.stateVersion,
					payload: { completed: true, effectType: "DIM_LIGHT", effectAt: syncedEffectAt(event.occurredAt) },
				}, event.occurredAt),
				audiences: [{ scope: "session", roles: ["HARDWARE"] }],
			};
		case "finalPuzzleUnlocked":
			return {
				message: createEnvelope("FINAL_PUZZLE_UNLOCKED", {
					sessionId: event.sessionId, teamId: event.teamId, stateVersion: event.stateVersion,
					payload: { unlocked: true },
				}, event.occurredAt),
				audiences: [{ scope: "team", teamId: event.teamId, roles: ["PARTICIPANT_WEB"] }],
			};
		case "teamReady":
			// 代理で立てたことは配信の形に出さない。参加者のときとまったく同じmessage。
			return createTeamReadyDelivery(event.sessionId, event.teamId, event.stateVersion, event.occurredAt);
		case "finalPuzzleStepSet":
			// 宛先は対象teamのARだけ。進捗はAR内にあるので、ほかのclientには関係しない。
			return {
				message: createEnvelope("FINAL_PUZZLE_STEP_SET", {
					sessionId: event.sessionId, teamId: event.teamId, stateVersion: event.stateVersion,
					payload: { step: event.targetStep, overrideRequestId: event.overrideRequestId },
				}, event.occurredAt),
				audiences: [{ scope: "team", teamId: event.teamId, roles: ["AR"] }],
			};
		case "finalPuzzleCompletionConfirmed":
			return {
				message: createEnvelope("FINAL_PUZZLE_COMPLETION_CONFIRMED", {
					sessionId: event.sessionId, teamId: event.teamId, stateVersion: event.stateVersion,
					payload: { coordinatesRevealed: true },
				}, event.occurredAt),
				audiences: [
					{ scope: "team", teamId: event.teamId, roles: ["PARTICIPANT_WEB"] },
					{ scope: "session", roles: ["STAFF_WEB"] },
				],
			};
	}
}
