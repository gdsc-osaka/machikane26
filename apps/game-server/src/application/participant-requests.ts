import type { ParticipantIdentity } from "../auth/identity";
import {
	acceptsCoordinates, acceptsInterferenceSettings, acceptsObservation, judgeObservation,
	planCoordinates, planInterferenceSettings,
} from "../domain/participant-answers";
import type { GameSessionState, TeamState } from "../domain/game-state";
import { createEnvelope } from "../protocol/envelope";
import type { ClientMessage, ErrorCode, WebSocketMessage } from "../protocol/transport";
import type { AuditEntry } from "../storage/audit-log";
import {
	commitParticipantRequest, findProcessedRequest, participantFingerprint, readParticipantState,
	type ParticipantCommit, type ParticipantDecision,
} from "../storage/participant-requests";
import { findTeamPuzzleConfig, insertObservation, observationPointExists, type TeamPuzzleConfig } from "../storage/puzzle";
import type { GameActionEventDelivery } from "./game-action-messages";

// Participant answer use cases: Mission 1 (Observation), Mission 2 (Interference settings) and the
// coordinates. They load state and answers, apply the domain rules, save through storage, and
// return what to send. They never touch a WebSocket; the Durable Object sends the result and the
// deliveries after the save has succeeded.

export type ParticipantRequest = Extract<ClientMessage, {
	type: "OBSERVATION_SUBMITTED" | "INTERFERENCE_SETTINGS_SUBMITTED" | "COORDINATES_SUBMITTED";
}>;

export interface ParticipantRequestContext {
	readonly storage: DurableObjectStorage;
	readonly db: D1Database;
	readonly identity: ParticipantIdentity;
	readonly sessionId: string;
	readonly now: () => string;
}

export type ParticipantOutcome =
	| {
		readonly kind: "result";
		readonly message: WebSocketMessage;
		readonly deliveries: readonly GameActionEventDelivery[];
		readonly audit: readonly AuditEntry[];
	}
	| {
		readonly kind: "error";
		readonly code: ErrorCode;
		readonly message: string;
		readonly retryable: boolean;
		readonly details?: { field: string };
		readonly audit: readonly AuditEntry[];
	};

interface Request {
	readonly message: ParticipantRequest;
	readonly fingerprint: string;
	readonly context: ParticipantRequestContext;
}

function rejectedAudit(request: Request, code: ErrorCode): AuditEntry[] {
	return [{
		kind: "REQUEST", type: request.message.type, teamId: request.context.identity.teamId,
		requestId: request.message.requestId, outcome: "REJECTED", errorCode: code,
	}];
}

function failure(request: Request, code: ErrorCode, message: string, details?: { field: string }): ParticipantOutcome {
	return { kind: "error", code, message, retryable: false, ...(details === undefined ? {} : { details }), audit: rejectedAudit(request, code) };
}

const notAcceptedNow = (request: Request) => failure(request, "INVALID_STATE", "This answer is not accepted now.");
const conflict = (request: Request) => failure(request, "CONFLICT", "The requestId was already used for a different request.");

/** A setup problem on the Server, not the participant's registration; retrying does not help. */
function missingAnswers(request: Request): ParticipantOutcome {
	console.error("Team puzzle config is missing for the connected team");
	return failure(request, "INTERNAL_ERROR", "The team puzzle is not configured.");
}

function resultMessage(request: Request, result: { type: string; payload: unknown }, stateVersion: number): WebSocketMessage {
	const { message, context } = request;
	return createEnvelope(result.type as "OBSERVATION_SUBMITTED_RESULT", {
		requestId: message.requestId, sessionId: context.sessionId, teamId: context.identity.teamId,
		stateVersion, payload: result.payload as never,
	});
}

/** Maps a storage commit to the outcome; replay/conflict can also be found inside the transaction. */
function settle(
	request: Request,
	commit: ParticipantCommit,
	onCommitted: (session: GameSessionState, team: TeamState) => Omit<Extract<ParticipantOutcome, { kind: "result" }>, "kind" | "message">,
): ParticipantOutcome {
	if (commit.kind === "rejected") return notAcceptedNow(request);
	if (commit.kind === "conflict") return conflict(request);
	if (commit.kind === "replay") {
		return { kind: "result", message: resultMessage(request, commit.record.result, commit.record.stateVersion), deliveries: [], audit: [] };
	}
	return {
		kind: "result",
		message: resultMessage(request, commit.record.result, commit.record.stateVersion),
		...onCommitted(commit.session, commit.team),
	};
}

async function loadAnswers(request: Request): Promise<TeamPuzzleConfig | null> {
	return findTeamPuzzleConfig(request.context.db, request.context.sessionId, request.context.identity.teamId);
}

function commit(request: Request, decide: (session: GameSessionState, team: TeamState) => ParticipantDecision) {
	const { message, context } = request;
	return commitParticipantRequest(context.storage, {
		requestId: message.requestId, type: message.type, fingerprint: request.fingerprint,
		sessionId: context.sessionId, teamId: context.identity.teamId,
	}, context.now(), decide);
}

async function submitObservation(request: Request & { message: Extract<ParticipantRequest, { type: "OBSERVATION_SUBMITTED" }> }): Promise<ParticipantOutcome> {
	const { message, context } = request;
	if (!(await observationPointExists(context.db, message.payload.pointId))) {
		return failure(request, "INVALID_MESSAGE", "Unknown observation point.", { field: "pointId" });
	}
	const answers = await loadAnswers(request);
	if (answers === null || answers.observationYaw === null) return missingAnswers(request);

	// D1 is the record of Observations, right or wrong; the request succeeds only after the INSERT
	// (database-design 6.2). A resend whose DO record was lost finds the row saved first: if that
	// row holds a different input, the requestId was reused, and the new input is not judged.
	const saved = await insertObservation(context.db, context.sessionId, message.requestId, {
		observationId: crypto.randomUUID(), teamId: context.identity.teamId, ...message.payload, submittedAt: context.now(),
	});
	if (saved.teamId !== context.identity.teamId || saved.pointId !== message.payload.pointId || saved.yaw !== message.payload.yaw) {
		return conflict(request);
	}
	const correct = judgeObservation(saved.yaw, { yaw: answers.observationYaw });
	const payload = { ok: true as const, observationId: saved.observationId, submittedAt: saved.submittedAt, correct };
	return settle(request, await commit(request, (session) => acceptsObservation(session)
		? {
			kind: "commit", result: { type: "OBSERVATION_SUBMITTED_RESULT", payload }, stateVersion: session.stateVersion,
			progress: { observation: { yaw: saved.yaw, correct } },
		}
		: { kind: "reject" }), () => ({
		// The small-puzzle result goes back to the sender only; it is not shared with other teams.
		deliveries: [],
		audit: [{
			kind: "REQUEST", type: message.type, teamId: context.identity.teamId, requestId: message.requestId,
			outcome: correct ? "APPLIED" : "INCORRECT", payload: { correct },
		}],
	}));
}

async function submitInterferenceSettings(request: Request & { message: Extract<ParticipantRequest, { type: "INTERFERENCE_SETTINGS_SUBMITTED" }> }): Promise<ParticipantOutcome> {
	const { message, context } = request;
	const answers = await loadAnswers(request);
	if (answers === null) return missingAnswers(request);
	return settle(request, await commit(request, (session, team) => {
		if (!acceptsInterferenceSettings(session, team)) return { kind: "reject" };
		const plan = planInterferenceSettings(session, team, message.payload, answers, context.now());
		const payload = { ok: true as const, ...message.payload, interferenceCleared: plan.cleared };
		return {
			kind: "commit", result: { type: "INTERFERENCE_SETTINGS_SUBMITTED_RESULT", payload },
			stateVersion: plan.session.stateVersion, session: plan.session, team: plan.team,
		};
	}), (session, team) => {
		const teamId = context.identity.teamId;
		const audit: AuditEntry[] = [{
			kind: "REQUEST", type: message.type, teamId, requestId: message.requestId, stateVersion: session.stateVersion,
			outcome: team.interferenceCleared ? "APPLIED" : "INCORRECT", payload: { interferenceCleared: team.interferenceCleared },
		}];
		if (!team.interferenceCleared) return { deliveries: [], audit };
		// The team's AR removes the noise and then reports INTERFERENCE_REMOVAL_PRESENTED (message-catalog 4.3).
		return {
			deliveries: [{
				message: createEnvelope("INTERFERENCE_CLEARED", {
					sessionId: context.sessionId, teamId, stateVersion: session.stateVersion, payload: { cleared: true },
				}),
				audiences: [{ scope: "team", teamId, roles: ["AR"] }],
			}],
			audit: [...audit, { kind: "EVENT", type: "INTERFERENCE_CLEARED", teamId, stateVersion: session.stateVersion }],
		};
	});
}

async function submitCoordinates(request: Request & { message: Extract<ParticipantRequest, { type: "COORDINATES_SUBMITTED" }> }): Promise<ParticipantOutcome> {
	const { message, context } = request;
	const answers = await loadAnswers(request);
	if (answers === null) return missingAnswers(request);
	// Answers saved before migration 0004 are in hours/unsigned degrees; never judge them as degrees.
	if (answers.coordinateFormat !== "degrees") return failure(request, "INVALID_STATE", "Coordinate settings need to be updated by staff.");
	return settle(request, await commit(request, (session, team) => {
		if (!acceptsCoordinates(session, team)) return { kind: "reject" };
		const plan = planCoordinates(session, team, message.payload.coordinates, answers, context.now());
		const payload = { correct: plan.correct, raCorrect: plan.raCorrect, decCorrect: plan.decCorrect };
		const progress = { coordinatesSubmission: { coordinates: message.payload.coordinates, raCorrect: plan.raCorrect, decCorrect: plan.decCorrect } };
		return plan.correct
			? { kind: "commit", result: { type: "COORDINATES_SUBMITTED_RESULT", payload }, stateVersion: plan.session.stateVersion, session: plan.session, team: plan.team, progress }
			: { kind: "commit", result: { type: "COORDINATES_SUBMITTED_RESULT", payload }, stateVersion: plan.session.stateVersion, progress };
	}), (session, team) => {
		const teamId = context.identity.teamId;
		const audit: AuditEntry[] = [{
			kind: "REQUEST", type: message.type, teamId, requestId: message.requestId, stateVersion: session.stateVersion,
			outcome: team.ready ? "APPLIED" : "INCORRECT",
		}];
		if (!team.ready) return { deliveries: [], audit };
		return {
			deliveries: [{
				message: createEnvelope("TEAM_READY", {
					sessionId: context.sessionId, teamId, stateVersion: session.stateVersion, payload: { ready: true },
				}),
				audiences: [{ scope: "team", teamId, roles: ["PARTICIPANT_WEB"] }, { scope: "session", roles: ["STAFF_WEB"] }],
			}],
			audit: [...audit, { kind: "EVENT", type: "TEAM_READY", teamId, stateVersion: session.stateVersion }],
		};
	});
}

/** Resend → the saved RESULT; a reused requestId → CONFLICT; otherwise the use case for the type. */
export async function handleParticipantRequest(context: ParticipantRequestContext, message: ParticipantRequest): Promise<ParticipantOutcome> {
	const fingerprint = await participantFingerprint({
		type: message.type, sessionId: context.sessionId, teamId: context.identity.teamId,
		payload: message.payload, participantAccessId: context.identity.participantAccessId,
	});
	const request: Request = { message, fingerprint, context };
	const lookup = await findProcessedRequest(context.storage, message.requestId, message.type, fingerprint);
	if (lookup.kind === "conflict") return conflict(request);
	if (lookup.kind === "replay") {
		return { kind: "result", message: resultMessage(request, lookup.record.result, lookup.record.stateVersion), deliveries: [], audit: [] };
	}

	// Refuse early, before any D1 I/O; the save re-checks the same rule inside its transaction.
	const { session, team } = await readParticipantState(context.storage, context.sessionId, context.identity.teamId, context.now());
	switch (message.type) {
		case "OBSERVATION_SUBMITTED":
			if (!acceptsObservation(session)) return notAcceptedNow(request);
			return submitObservation({ ...request, message });
		case "INTERFERENCE_SETTINGS_SUBMITTED":
			if (!acceptsInterferenceSettings(session, team)) return notAcceptedNow(request);
			return submitInterferenceSettings({ ...request, message });
		case "COORDINATES_SUBMITTED":
			if (!acceptsCoordinates(session, team)) return notAcceptedNow(request);
			return submitCoordinates({ ...request, message });
	}
}
