import type { GameAction } from "../domain/game-actions";
import type { AuditEntry } from "../storage/audit-log";
import type { GameActionExecution } from "../storage/processed-requests";
import { createGameActionEventDelivery } from "./game-action-messages";

const STAFF_REQUEST_TYPES: Partial<Record<GameAction["kind"], string>> = {
	startGame: "GAME_START_REQUESTED",
	startAnalysis: "ANALYSIS_START_REQUESTED",
	rewindPhase: "PHASE_REWIND_REQUESTED",
	startInterference: "INTERFERENCE_START_REQUESTED",
	forceClearInterference: "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED",
	markTeamReady: "TEAM_READY_OVERRIDE_REQUESTED",
	setFinalPuzzleStep: "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED",
	adjustInterferenceDeadline: "INTERFERENCE_DEADLINE_ADJUST_REQUESTED",
};

/** A single audit adapter for Staff actions and the equivalent operator rescue commands. */
export function createGameActionAuditEntries(action: GameAction, execution: GameActionExecution): readonly AuditEntry[] {
	if (action.actor.kind !== "staff"
		&& !(action.actor.kind === "operator" && (action.kind === "setFinalPuzzleStep" || action.kind === "forceClearInterference"))) return [];
	const type = STAFF_REQUEST_TYPES[action.kind];
	if (type === undefined) return [];
	return [{
		kind: "REQUEST", type, teamId: "teamId" in action ? action.teamId : null,
		requestId: action.requestId,
		...(execution.response.ok ? { stateVersion: execution.response.stateVersion } : { errorCode: execution.response.code }),
		outcome: !execution.response.ok ? "REJECTED" : execution.changed ? "APPLIED" : "NOOP",
	}, ...execution.events.map((event): AuditEntry => ({
		kind: "EVENT", type: createGameActionEventDelivery(event).message.type,
		teamId: "teamId" in event ? event.teamId : null, stateVersion: event.stateVersion,
	}))];
}
