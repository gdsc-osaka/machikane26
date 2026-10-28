import type { ArIdentity, StaffIdentity } from "../auth/identity";
import type { GameAction } from "../domain/game-actions";
import type { ClientMessage } from "../protocol/transport";

export type ArGameActionMessage = Extract<
	ClientMessage,
	{ type: "INTERFERENCE_REMOVAL_PRESENTED" | "FINAL_PUZZLE_COMPLETED" }
>;

export type StaffGameActionMessage = Extract<ClientMessage, {
	type: "INTERFERENCE_START_REQUESTED" | "FINAL_TRANSMISSION_REQUESTED" | "STOP_WAVE_EFFECT_REQUESTED";
}>;

export function createStaffGameAction(message: StaffGameActionMessage, identity: StaffIdentity, sessionId: string): GameAction {
	const kind = {
		INTERFERENCE_START_REQUESTED: "startInterference",
		FINAL_TRANSMISSION_REQUESTED: "startFinalTransmission",
		STOP_WAVE_EFFECT_REQUESTED: "startStopWaveEffect",
	} as const;
	return {
		kind: kind[message.type],
		requestId: message.requestId,
		sessionId,
		actor: { kind: "staff", principalId: identity.staffSessionId, sessionId, teamId: null },
	};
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
