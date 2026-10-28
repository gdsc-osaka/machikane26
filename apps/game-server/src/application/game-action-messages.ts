import type { ClientRole } from "../auth/identity";
import type { GameAction, GameActionEvent, GameActionResponse } from "../domain/game-actions";
import type { TeamId } from "../domain/ids";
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
		case "confirmInterferenceCleared":
			return null;
		case "interferenceRemovalPresented":
			return createEnvelope("INTERFERENCE_REMOVAL_PRESENTED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: action.teamId,
				stateVersion: response.stateVersion, payload: { ok: true, finalPuzzleUnlocked: true },
			}, timestamp);
		case "finalPuzzleCompleted":
			return createEnvelope("FINAL_PUZZLE_COMPLETED_RESULT", {
				requestId: action.requestId, sessionId: action.sessionId, teamId: action.teamId,
				stateVersion: response.stateVersion, payload: { accepted: true },
			}, timestamp);
	}
}

export function createGameActionEventDelivery(event: GameActionEvent): GameActionEventDelivery {
	switch (event.kind) {
		case "stopWaveEffectStarted":
			return {
				message: createEnvelope("STOP_WAVE_EFFECT_STARTED", {
					sessionId: event.sessionId, teamId: null, stateVersion: event.stateVersion,
					payload: { started: true, startedAt: event.startedAt, endsAt: event.endsAt },
				}, event.occurredAt),
				audiences: [{ scope: "session", roles: ["PARTICIPANT_WEB", "STAFF_WEB", "AR", "HARDWARE"] }],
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
					payload: { phase: "INTERFERENCE" },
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
					payload: { completed: true, effectType: "DIM_LIGHT" },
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
