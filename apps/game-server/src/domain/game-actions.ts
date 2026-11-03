import { TEAM_IDS, type TeamId } from "./ids";
import { createInitialTeamState, type GameSessionState, type StopWaveSchedule, type TeamState } from "./game-state";
import { planStopWaveStart, type StopWaveTiming } from "./stop-wave";
import { planFinalTransmissionStart, planInterferenceDeadlineAdjust } from "./final-transmission";
import { planPhaseRewind, type RewindablePhase } from "./phase-rewind";

export type GameActionActor = {
	kind: "staff" | "operator" | "ar";
	principalId: string;
	sessionId: string;
	teamId: TeamId | null;
};

interface GameActionBase {
	requestId: string;
	sessionId: string;
	actor: GameActionActor;
}

export type FinalPuzzleStep = 1 | 2 | 3;

export function isFinalPuzzleStep(value: unknown): value is FinalPuzzleStep {
	return value === 1 || value === 2 || value === 3;
}

/** Runtime facts supplied by application adapters; domain rules do not call other Durable Objects. */
export interface GameActionFacts {
	targetArConnected: boolean;
	/** The DeviceManager's current session switch matches and has completed AR/QR readiness. */
	currentDeviceSwitchReady: boolean;
	/**
	 * Teams that joined this session through the QR, added as they join.
	 *
	 * The session always holds four TeamStates (TEAM_IDS), so "every team cleared" never became
	 * true unless all four played. Completion is judged against the teams that actually joined.
	 * Defaults to TEAM_IDS so callers that do not supply it keep the previous behaviour.
	 */
	participatingTeamIds: readonly TeamId[];
}

export type GameAction =
	| (GameActionBase & { kind: "startGame" })
	| (GameActionBase & { kind: "startAnalysis" })
	| (GameActionBase & { kind: "startInterference" })
	| (GameActionBase & { kind: "startFinalTransmission" })
	| (GameActionBase & { kind: "startStopWaveEffect" })
	// Staffの押し間違いを1段階だけ戻す（domain/phase-rewind.ts）。fromPhase は Staff が見ていた段階。
	| (GameActionBase & { kind: "rewindPhase"; fromPhase: RewindablePhase })
	| (GameActionBase & { kind: "confirmInterferenceCleared"; teamId: TeamId })
	| (GameActionBase & { kind: "forceClearInterference"; teamId: TeamId })
	| (GameActionBase & { kind: "interferenceRemovalPresented"; teamId: TeamId })
	| (GameActionBase & { kind: "finalPuzzleCompleted"; teamId: TeamId })
	| (GameActionBase & { kind: "markTeamReady"; teamId: TeamId })
	// 制限時間（interferenceEndsAt）を秒単位で延長（正）・短縮（負）する。Staffだけが送る。
	| (GameActionBase & { kind: "adjustInterferenceDeadline"; deltaSec: number })
	// targetStep は完了済みStep数。schemaは整数の1〜3しか通さないが、段階の数を決めているのは
	// ここなので、範囲の確認もここで行う（型を絞って境界で落とすと、理由がINTERNAL_ERRORになる）。
	| (GameActionBase & { kind: "setFinalPuzzleStep"; teamId: TeamId; targetStep: number });

export type GameActionEvent =
	| { kind: "interferenceStarted"; sessionId: string; stateVersion: number; occurredAt: string }
	| { kind: "finalTransmissionStarted"; sessionId: string; stateVersion: number; occurredAt: string }
	| ({ kind: "stopWaveEffectStarted"; sessionId: string; stateVersion: number; occurredAt: string } & StopWaveSchedule)
	| { kind: "gameCleared"; sessionId: string; stateVersion: number; occurredAt: string; clearedAt: string }
	| { kind: "interferenceCleared"; sessionId: string; teamId: TeamId; stateVersion: number; occurredAt: string }
	| { kind: "teamInterferenceCompleted"; sessionId: string; teamId: TeamId; stateVersion: number; occurredAt: string }
	| { kind: "allTeamsInterferenceCompleted"; sessionId: string; stateVersion: number; occurredAt: string }
	| { kind: "finalPuzzleUnlocked"; sessionId: string; teamId: TeamId; stateVersion: number; occurredAt: string }
	| { kind: "finalPuzzleCompletionConfirmed"; sessionId: string; teamId: TeamId; stateVersion: number; occurredAt: string }
	| { kind: "teamReady"; sessionId: string; teamId: TeamId; stateVersion: number; occurredAt: string }
	| {
		kind: "finalPuzzleStepSet"; sessionId: string; teamId: TeamId; targetStep: number;
		overrideRequestId: string; stateVersion: number; occurredAt: string;
	};

export type GameActionFailureCode = "FORBIDDEN" | "SESSION_NOT_FOUND" | "INVALID_STATE";

export interface InterferenceTimeLimit {
	startedAt: string;
	endsAt: string;
}

export type GameActionResponse =
	| { ok: true; stateVersion: number; stopWave?: StopWaveSchedule; interference?: InterferenceTimeLimit }
	| { ok: false; stateVersion: number; code: GameActionFailureCode };

export interface GameActionPlan {
	response: GameActionResponse;
	session: GameSessionState;
	teams: readonly TeamState[];
	events: readonly GameActionEvent[];
	changed: boolean;
}

export type IntegrationPreparationPlan = {
	allowed: true;
	session: GameSessionState;
	teams: readonly TeamState[];
	changed: boolean;
} | {
	allowed: false;
	stateVersion: number;
};

/**
 * Prepare only a fresh, dedicated integration session. Repeating preparation
 * after it has entered ANALYSIS is safe, while any game progress is preserved
 * by refusing to reset the session.
 */
export function planIntegrationSessionPreparation(
	sessionId: string,
	session: GameSessionState | null,
	storedTeams: readonly TeamState[],
	timestamp: string,
): IntegrationPreparationPlan {
	const stateVersion = session?.stateVersion ?? 0;
	if (session !== null && session.sessionId !== sessionId) return { allowed: false, stateVersion };
	const teams = TEAM_IDS.map((teamId) => storedTeams.find((team) => team.teamId === teamId) ?? createInitialTeamState(teamId, timestamp));
	const teamsAreFresh = teams.every((team) => team.wavelength === null && team.sync === null
		&& !team.interferenceCleared && !team.finalPuzzleUnlocked && !team.coordinatesRevealed
		&& !team.ready && team.result === null);
	if (!teamsAreFresh) return { allowed: false, stateVersion };

	const alreadyPrepared = session?.status === "ACTIVE" && session.phase === "ANALYSIS" && session.stateVersion === 1;
	if (alreadyPrepared) return { allowed: true, session, teams, changed: false };

	const canPrepare = session === null
		|| (session.status === "WAITING" && session.phase === "OBSERVATION" && session.stateVersion === 0);
	if (!canPrepare) return { allowed: false, stateVersion };

	return {
		allowed: true,
		session: {
			sessionId,
			status: "ACTIVE",
			phase: "ANALYSIS",
			stateVersion: 1,
			updatedAt: timestamp,
		},
		teams,
		changed: true,
	};
}

function actionAllowed(action: GameAction): boolean {
	if (action.actor.sessionId !== action.sessionId) return false;
	if (action.kind === "startGame") return action.actor.kind === "staff" && action.actor.teamId === null;
	if (action.kind === "startAnalysis") return action.actor.kind === "staff" && action.actor.teamId === null;
	if (action.kind === "startInterference") return (action.actor.kind === "staff" || action.actor.kind === "operator") && action.actor.teamId === null;
	// The original operator clear tests the AR removal round trip; Staff force-clear bypasses it.
	if (action.kind === "confirmInterferenceCleared") {
		return action.actor.kind === "operator" && action.actor.teamId === null;
	}
	if (action.kind === "forceClearInterference" || action.kind === "setFinalPuzzleStep") {
		return (action.actor.kind === "staff" || action.actor.kind === "operator") && action.actor.teamId === null;
	}
	// 座標の正解扱い（TEAM_READY_OVERRIDE_REQUESTED）。Staffだけが送り、対象teamはactionのteamId。
	if (action.kind === "markTeamReady") return action.actor.kind === "staff" && action.actor.teamId === null;
	if (action.kind === "adjustInterferenceDeadline") return action.actor.kind === "staff" && action.actor.teamId === null;
	if (action.kind === "rewindPhase") return action.actor.kind === "staff" && action.actor.teamId === null;
	// The operator HTTP gateway limits these actions to the configured integration session.
	if (action.kind === "startFinalTransmission" || action.kind === "startStopWaveEffect") return (action.actor.kind === "staff" || action.actor.kind === "operator") && action.actor.teamId === null;
	return action.actor.kind === "ar" && action.actor.teamId === action.teamId;
}

function rejected(
	session: GameSessionState,
	teams: readonly TeamState[],
	code: GameActionFailureCode = "INVALID_STATE",
): GameActionPlan {
	return { response: { ok: false, stateVersion: session.stateVersion, code }, session, teams, events: [], changed: false };
}

function accepted(
	session: GameSessionState,
	teams: readonly TeamState[],
	events: readonly GameActionEvent[],
	changed: boolean,
): GameActionPlan {
	return { response: { ok: true, stateVersion: session.stateVersion }, session, teams, events, changed };
}

export function planGameAction(
	action: GameAction,
	session: GameSessionState,
	storedTeams: readonly TeamState[],
	timestamp: string,
	stopWaveTiming: StopWaveTiming,
	facts: GameActionFacts = { targetArConnected: false, currentDeviceSwitchReady: false, participatingTeamIds: TEAM_IDS },
): GameActionPlan {
	const teams = TEAM_IDS.map((teamId) => storedTeams.find((team) => team.teamId === teamId) ?? createInitialTeamState(teamId, session.updatedAt));
	if (!actionAllowed(action)) return rejected(session, teams, "FORBIDDEN");
	if (session.sessionId !== action.sessionId) return rejected(session, teams, "SESSION_NOT_FOUND");
	if (action.kind === "startGame") {
		if (session.status === "ACTIVE" && session.phase === "OBSERVATION") return accepted(session, teams, [], false);
		if (session.status !== "WAITING" || session.phase !== "OBSERVATION") return rejected(session, teams);
		if (!facts.currentDeviceSwitchReady) return rejected(session, teams);
		return accepted({ ...session, status: "ACTIVE", stateVersion: session.stateVersion + 1, updatedAt: timestamp }, teams, [], true);
	}
	if (session.status !== "ACTIVE") return rejected(session, teams);
	if (action.kind === "startAnalysis") {
		if (session.phase === "ANALYSIS") return accepted(session, teams, [], false);
		if (session.phase !== "OBSERVATION") return rejected(session, teams);
		return accepted({ ...session, phase: "ANALYSIS", stateVersion: session.stateVersion + 1, updatedAt: timestamp }, teams, [], true);
	}
	if (action.kind === "startStopWaveEffect") return planStopWaveStart(session, teams, timestamp, stopWaveTiming);
	if (action.kind === "rewindPhase") return planPhaseRewind(session, teams, action.fromPhase, timestamp);
	if (session.gameClearedAt !== undefined) return rejected(session, teams);

	const mutableTeams = teams.map((team) => ({ ...team }));
	const versionedSession = { ...session, stateVersion: session.stateVersion + 1, updatedAt: timestamp };

	if (action.kind === "startFinalTransmission") return planFinalTransmissionStart(session, teams, timestamp);

	if (action.kind === "startInterference") {
		if (session.phase === "INTERFERENCE") return accepted(session, teams, [], false);
		if (session.phase !== "ANALYSIS") return rejected(session, teams);
		versionedSession.phase = "INTERFERENCE";
		return accepted(versionedSession, teams, [{
			kind: "interferenceStarted", sessionId: action.sessionId,
			stateVersion: versionedSession.stateVersion, occurredAt: timestamp,
		}], true);
	}

	if (action.kind === "adjustInterferenceDeadline") {
		return planInterferenceDeadlineAdjust(session, teams, action.deltaSec, timestamp);
	}

	const team = mutableTeams.find((entry) => entry.teamId === action.teamId)!;

	// 座標の正解扱いは、通常の COORDINATES_SUBMITTED と同じ条件に揃える。
	// acceptsCoordinates は phase を INTERFERENCE に限らないので、ここも限らない。
	// 代理操作のほうが参加者より厳しいと、最終送信が始まってから遅れたteamを拾えない。
	if (action.kind === "markTeamReady") {
		if (session.phase === "FINISHED") return rejected(session, teams);
		if (team.ready) return accepted(session, teams, [], false);
		if (!team.coordinatesRevealed) return rejected(session, teams);
		team.ready = true;
		team.updatedAt = timestamp;
		return accepted(versionedSession, mutableTeams, [{
			kind: "teamReady", sessionId: action.sessionId, teamId: action.teamId,
			stateVersion: versionedSession.stateVersion, occurredAt: timestamp,
		}], true);
	}

	if (session.phase !== "INTERFERENCE") return rejected(session, teams);

	if (action.kind === "forceClearInterference") {
		if (session.stopWaveEffectStartedAt !== undefined) return rejected(session, teams);
		if (team.interferenceCleared && team.finalPuzzleUnlocked) return accepted(session, teams, [], false);
		const needsCompletion = !team.finalPuzzleUnlocked;
		team.interferenceCleared = true;
		team.finalPuzzleUnlocked = true;
		team.updatedAt = timestamp;
		return accepted(versionedSession, mutableTeams, [
			{ kind: "interferenceCleared", sessionId: action.sessionId, teamId: action.teamId,
				stateVersion: versionedSession.stateVersion, occurredAt: timestamp },
			...(needsCompletion ? interferenceCompletionEvents(action.sessionId, action.teamId,
				versionedSession.stateVersion, mutableTeams, timestamp, facts.participatingTeamIds) : []),
		], true);
	}

	if (action.kind === "confirmInterferenceCleared") {
		if (team.interferenceCleared) return accepted(session, teams, [], false);
		team.interferenceCleared = true;
		team.updatedAt = timestamp;
		return accepted(versionedSession, mutableTeams, [{
			kind: "interferenceCleared", sessionId: action.sessionId, teamId: action.teamId,
			stateVersion: versionedSession.stateVersion, occurredAt: timestamp,
		}], true);
	}

	// Save command ordering, not the AR's current Step. Only Step 3 reveals coordinates.
	if (action.kind === "setFinalPuzzleStep") {
		if (!isFinalPuzzleStep(action.targetStep) || !facts.targetArConnected || !team.finalPuzzleUnlocked
			|| session.stopWaveEffectStartedAt !== undefined || (team.coordinatesRevealed && action.targetStep !== 3)) {
			return rejected(session, teams);
		}
		const stepSet = {
			kind: "finalPuzzleStepSet" as const, sessionId: action.sessionId, teamId: action.teamId,
			targetStep: action.targetStep, overrideRequestId: action.requestId,
			stateVersion: versionedSession.stateVersion, occurredAt: timestamp,
		};
		if (action.targetStep !== 3 || team.coordinatesRevealed) {
			return accepted(versionedSession, teams, [stepSet], true);
		}
		team.coordinatesRevealed = true;
		team.updatedAt = timestamp;
		return accepted(versionedSession, mutableTeams, [
			{ ...stepSet, stateVersion: versionedSession.stateVersion },
			{
				kind: "finalPuzzleCompletionConfirmed", sessionId: action.sessionId, teamId: action.teamId,
				stateVersion: versionedSession.stateVersion, occurredAt: timestamp,
			},
		], true);
	}

	if (action.kind === "interferenceRemovalPresented") {
		if (team.finalPuzzleUnlocked) return accepted(session, teams, [], false);
		if (!team.interferenceCleared) return rejected(session, teams);
		team.finalPuzzleUnlocked = true;
		team.updatedAt = timestamp;
		const events = interferenceCompletionEvents(action.sessionId, action.teamId,
			versionedSession.stateVersion, mutableTeams, timestamp, facts.participatingTeamIds);
		return accepted(versionedSession, mutableTeams, events, true);
	}

	if (team.coordinatesRevealed) return accepted(session, teams, [], false);
	if (!team.finalPuzzleUnlocked) return rejected(session, teams);
	team.coordinatesRevealed = true;
	team.updatedAt = timestamp;
	return accepted(versionedSession, mutableTeams, [{
		kind: "finalPuzzleCompletionConfirmed", sessionId: action.sessionId, teamId: action.teamId,
		stateVersion: versionedSession.stateVersion, occurredAt: timestamp,
	}], true);
}

/** Shared by the normal AR acknowledgement and Staff force-clear. */
function interferenceCompletionEvents(
	sessionId: string, teamId: TeamId, stateVersion: number, teams: readonly TeamState[], occurredAt: string,
	participatingTeamIds: readonly TeamId[],
): GameActionEvent[] {
	const events: GameActionEvent[] = [
		{ kind: "teamInterferenceCompleted", sessionId, teamId, stateVersion, occurredAt },
		{ kind: "finalPuzzleUnlocked", sessionId, teamId, stateVersion, occurredAt },
	];
	const participating = teams.filter((team) => participatingTeamIds.includes(team.teamId));
	// Nobody recorded as joined means the session is driven entirely by Staff (integration runs).
	// Fall back to all four so force-clearing every team still dims, as it did before this change.
	const judged = participating.length > 0 ? participating : teams;
	// The dim belongs to the moment a judged team finishes and leaves none outstanding. Completions
	// by teams outside `judged` (Staff tidying up a team nobody played) change nothing, so they do
	// not relay the effect again. The event reaches Hardware only.
	if (judged.some((team) => team.teamId === teamId) && judged.every((team) => team.finalPuzzleUnlocked)) {
		events.push({ kind: "allTeamsInterferenceCompleted", sessionId, stateVersion, occurredAt });
	}
	return events;
}
