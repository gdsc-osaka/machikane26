import type { ArIdentity, StaffIdentity } from "../auth/identity";
import type { GameAction } from "../domain/game-actions";
import type { ClientMessage } from "../protocol/transport";

export type ArGameActionMessage = Extract<
	ClientMessage,
	{ type: "INTERFERENCE_REMOVAL_PRESENTED" | "FINAL_PUZZLE_COMPLETED" }
>;

export type StaffGameActionMessage = Extract<
	ClientMessage,
	{
		type: "INTERFERENCE_START_REQUESTED"
		| "GAME_START_REQUESTED"
		| "ANALYSIS_START_REQUESTED"
		| "PHASE_REWIND_REQUESTED"
		| "FINAL_TRANSMISSION_REQUESTED" | "STOP_WAVE_EFFECT_REQUESTED"
		| "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED"
		| "TEAM_READY_OVERRIDE_REQUESTED"
		| "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED"
		| "INTERFERENCE_DEADLINE_ADJUST_REQUESTED"
	}
>;

export function createStaffGameAction(message: StaffGameActionMessage, identity: StaffIdentity, sessionId: string): GameAction {
	// Staffは特定のteamに属さない。対象teamはEnvelopeではなくpayloadで指定する（#29）。
	const actor = { kind: "staff" as const, principalId: identity.staffSessionId, sessionId, teamId: null };

	switch (message.type) {
		case "GAME_START_REQUESTED":
			return { kind: "startGame", requestId: message.requestId, sessionId, actor };
		case "ANALYSIS_START_REQUESTED":
			return { kind: "startAnalysis", requestId: message.requestId, sessionId, actor };
		case "PHASE_REWIND_REQUESTED":
			return { kind: "rewindPhase", requestId: message.requestId, sessionId, fromPhase: message.payload.fromPhase, actor };
		case "FINAL_TRANSMISSION_REQUESTED":
			return { kind: "startFinalTransmission", requestId: message.requestId, sessionId, actor };
		case "STOP_WAVE_EFFECT_REQUESTED":
			return { kind: "startStopWaveEffect", requestId: message.requestId, sessionId, actor };
		case "INTERFERENCE_START_REQUESTED":
			return { kind: "startInterference", requestId: message.requestId, sessionId, actor };
		case "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED":
			return {
				kind: "forceClearInterference",
				requestId: message.requestId,
				sessionId,
				teamId: message.payload.teamId,
				actor,
			};
		case "TEAM_READY_OVERRIDE_REQUESTED":
			return {
				kind: "markTeamReady",
				requestId: message.requestId,
				sessionId,
				teamId: message.payload.teamId,
				actor,
			};
		case "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED":
			return {
				kind: "setFinalPuzzleStep",
				requestId: message.requestId,
				sessionId,
				teamId: message.payload.teamId,
				targetStep: message.payload.targetStep,
				actor,
			};
		case "INTERFERENCE_DEADLINE_ADJUST_REQUESTED":
			return {
				kind: "adjustInterferenceDeadline",
				requestId: message.requestId,
				sessionId,
				deltaSec: message.payload.deltaSec,
				actor,
			};
	}
}

export function createArGameAction(message: ArGameActionMessage, identity: ArIdentity): GameAction | null {
	const assignment = identity.assignment;
	if (assignment === null) return null;

	const actor = {
		kind: "ar" as const,
		principalId: identity.clientId,
		sessionId: assignment.sessionId,
		teamId: assignment.teamId,
	};

	switch (message.type) {
		case "INTERFERENCE_REMOVAL_PRESENTED":
			return {
				kind: "interferenceRemovalPresented",
				requestId: message.requestId,
				sessionId: assignment.sessionId,
				teamId: assignment.teamId,
				actor,
			};
		case "FINAL_PUZZLE_COMPLETED":
			return {
				kind: "finalPuzzleCompleted",
				requestId: message.requestId,
				sessionId: assignment.sessionId,
				teamId: assignment.teamId,
				actor,
			};
	}
}
