import { TEAM_IDS, type TeamId } from "./ids";
import { createInitialTeamState, type GameSessionState, type TeamState } from "./game-state";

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

export type GameAction =
	| (GameActionBase & { kind: "startInterference" })
	| (GameActionBase & { kind: "confirmInterferenceCleared"; teamId: TeamId })
	| (GameActionBase & { kind: "interferenceRemovalPresented"; teamId: TeamId })
	| (GameActionBase & { kind: "finalPuzzleCompleted"; teamId: TeamId })
	| (GameActionBase & { kind: "markTeamReady"; teamId: TeamId })
	// targetStep は完了済みStep数。schemaは整数の1〜3しか通さないが、段階の数を決めているのは
	// ここなので、範囲の確認もここで行う（型を絞って境界で落とすと、理由がINTERNAL_ERRORになる）。
	| (GameActionBase & { kind: "setFinalPuzzleStep"; teamId: TeamId; targetStep: number });

export type GameActionEvent =
	| { kind: "interferenceStarted"; sessionId: string; stateVersion: number; occurredAt: string }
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

export type GameActionResponse =
	| { ok: true; stateVersion: number }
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
	if (action.kind === "startInterference") return (action.actor.kind === "staff" || action.actor.kind === "operator") && action.actor.teamId === null;
	// 運営APIのoperatorと、Staffの中謎クリア扱い（INTERFERENCE_CLEAR_OVERRIDE_REQUESTED）。
	// どちらも対象teamはactionのteamIdで示し、actor自身はteamに紐づかない。
	if (action.kind === "confirmInterferenceCleared") {
		return (action.actor.kind === "operator" || action.actor.kind === "staff") && action.actor.teamId === null;
	}
	// 座標の正解扱い（TEAM_READY_OVERRIDE_REQUESTED）。Staffだけが送り、対象teamはactionのteamId。
	if (action.kind === "markTeamReady") return action.actor.kind === "staff" && action.actor.teamId === null;
	// 大謎のStep指定（FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED）。Staffだけが送る。
	if (action.kind === "setFinalPuzzleStep") return action.actor.kind === "staff" && action.actor.teamId === null;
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
): GameActionPlan {
	const teams = TEAM_IDS.map((teamId) => storedTeams.find((team) => team.teamId === teamId) ?? createInitialTeamState(teamId, session.updatedAt));
	if (!actionAllowed(action)) return rejected(session, teams, "FORBIDDEN");
	if (session.sessionId !== action.sessionId) return rejected(session, teams, "SESSION_NOT_FOUND");
	if (session.status !== "ACTIVE") return rejected(session, teams);

	const mutableTeams = teams.map((team) => ({ ...team }));
	const versionedSession = { ...session, stateVersion: session.stateVersion + 1, updatedAt: timestamp };

	if (action.kind === "startInterference") {
		if (session.phase === "INTERFERENCE") return accepted(session, teams, [], false);
		if (session.phase !== "ANALYSIS") return rejected(session, teams);
		versionedSession.phase = "INTERFERENCE";
		return accepted(versionedSession, teams, [{
			kind: "interferenceStarted", sessionId: action.sessionId,
			stateVersion: versionedSession.stateVersion, occurredAt: timestamp,
		}], true);
	}

	const team = mutableTeams.find((entry) => entry.teamId === action.teamId)!;

	// 座標の正解扱いは、通常の COORDINATES_SUBMITTED と同じ条件に揃える。
	// acceptsCoordinates は phase を INTERFERENCE に限らないので、ここも限らない。
	// 代理操作のほうが参加者より厳しいと、最終送信が始まってから遅れたteamを拾えない。
	if (action.kind === "markTeamReady") {
		if (team.ready) return accepted(session, teams, [], false);
		if (session.phase === "FINISHED" || !team.coordinatesRevealed) return rejected(session, teams);
		team.ready = true;
		team.updatedAt = timestamp;
		return accepted(versionedSession, mutableTeams, [{
			kind: "teamReady", sessionId: action.sessionId, teamId: action.teamId,
			stateVersion: versionedSession.stateVersion, occurredAt: timestamp,
		}], true);
	}

	if (session.phase !== "INTERFERENCE") return rejected(session, teams);

	if (action.kind === "confirmInterferenceCleared") {
		if (team.interferenceCleared) return accepted(session, teams, [], false);
		team.interferenceCleared = true;
		team.updatedAt = timestamp;
		return accepted(versionedSession, mutableTeams, [{
			kind: "interferenceCleared", sessionId: action.sessionId, teamId: action.teamId,
			stateVersion: versionedSession.stateVersion, occurredAt: timestamp,
		}], true);
	}

	// Step指定はARへの指示。途中Stepはサーバーに持たない（ARのメモリにある）ので、
	// 1・2では状態を変えずeventだけ送る。3のときだけ大謎完了として座標を解禁する。
	// 指定した値はどこにも保存しない（再接続で過去の指示を自動適用しないため）。
	if (action.kind === "setFinalPuzzleStep") {
		if (!Number.isInteger(action.targetStep) || action.targetStep < 1 || action.targetStep > 3) {
			return rejected(session, teams);
		}
		if (!team.finalPuzzleUnlocked) return rejected(session, teams);
		const stepSet = {
			kind: "finalPuzzleStepSet" as const, sessionId: action.sessionId, teamId: action.teamId,
			targetStep: action.targetStep, overrideRequestId: action.requestId,
			stateVersion: session.stateVersion, occurredAt: timestamp,
		};
		if (action.targetStep !== 3 || team.coordinatesRevealed) {
			return accepted(session, teams, [stepSet], false);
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
		const events: GameActionEvent[] = [
			{
				kind: "teamInterferenceCompleted", sessionId: action.sessionId, teamId: action.teamId,
				stateVersion: versionedSession.stateVersion, occurredAt: timestamp,
			},
			{
				kind: "finalPuzzleUnlocked", sessionId: action.sessionId, teamId: action.teamId,
				stateVersion: versionedSession.stateVersion, occurredAt: timestamp,
			},
		];
		if (mutableTeams.every((entry) => entry.finalPuzzleUnlocked)) {
			events.push({
				kind: "allTeamsInterferenceCompleted", sessionId: action.sessionId,
				stateVersion: versionedSession.stateVersion, occurredAt: timestamp,
			});
		}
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
