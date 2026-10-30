import { createInitialTeamState, type GameSessionState, type TeamState } from "../domain/game-state";
import type { TeamId } from "../domain/ids";
import { processedRequestKey, sha256Fingerprint, type ProcessedRequestBase } from "./processed-requests";

// DO Storage (SQLite-backed key/value API) for Participant answers. Keys are shared with the
// game actions in processed-requests.ts.

const SESSION_STATE_KEY = "game_session_state";

function teamStateKey(teamId: TeamId): string {
	return `team_state:${teamId}`;
}

function progressKey(teamId: TeamId): string {
	return `participant_progress:${teamId}`;
}

/**
 * What the team last sent, so a reload can show it again (Participant STATE_SYNC). Kept apart from
 * TeamState: it is Participant-only and never goes into the Staff or AR snapshots.
 */
export interface ParticipantProgress {
	observation: { yaw: number; correct: boolean } | null;
	coordinatesSubmission: { coordinates: { ra: number; dec: number }; raCorrect: boolean; decCorrect: boolean } | null;
}

export const EMPTY_PROGRESS: ParticipantProgress = { observation: null, coordinatesSubmission: null };

export async function readParticipantProgress(storage: Pick<DurableObjectStorage, "get">, teamId: TeamId): Promise<ParticipantProgress> {
	return { ...EMPTY_PROGRESS, ...(await storage.get<ParticipantProgress>(progressKey(teamId))) };
}

/** The RESULT sent for the request, saved so that a resend gets the same answer. */
export interface ParticipantProcessedRequest extends ProcessedRequestBase {
	result: { type: string; payload: unknown };
}

export type ProcessedLookup =
	| { kind: "new" }
	| { kind: "replay"; record: ParticipantProcessedRequest }
	| { kind: "conflict"; stateVersion: number };

/** Key order must not change the fingerprint, so objects are serialized with sorted keys. */
function canonicalJson(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	if (typeof value === "object" && value !== null) {
		const entries = Object.keys(value).sort()
			.map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`);
		return `{${entries.join(",")}}`;
	}
	return JSON.stringify(value);
}

/** Type, target, payload and the Participant Access that sent it. */
export function participantFingerprint(request: {
	type: string; sessionId: string; teamId: TeamId; payload: unknown; participantAccessId: string;
}): Promise<string> {
	return sha256Fingerprint(canonicalJson([
		request.type, request.sessionId, request.teamId, request.payload, ["participant", request.participantAccessId],
	]));
}

/**
 * Staff の代理操作。操作主体が違うので、同じ requestId を参加者の回答と使い回しても
 * fingerprint が一致せず CONFLICT になる（database-design 3.3）。
 */
export function staffFingerprint(request: {
	type: string; sessionId: string; teamId: TeamId; payload: unknown; staffSessionId: string;
}): Promise<string> {
	return sha256Fingerprint(canonicalJson([
		request.type, request.sessionId, request.teamId, request.payload, ["staff", request.staffSessionId],
	]));
}

function compare(existing: ProcessedRequestBase | undefined, type: string, fingerprint: string): ProcessedLookup {
	if (existing === undefined) return { kind: "new" };
	const record = existing as Partial<ParticipantProcessedRequest>;
	if (existing.requestType !== type || existing.fingerprint !== fingerprint || record.result === undefined) {
		return { kind: "conflict", stateVersion: existing.stateVersion };
	}
	return { kind: "replay", record: existing as ParticipantProcessedRequest };
}

export async function findProcessedRequest(
	storage: DurableObjectStorage, requestId: string, type: string, fingerprint: string,
): Promise<ProcessedLookup> {
	const pendingStart = await storage.get<{ action: { requestId: string } }>("start_game_intent");
	if (pendingStart?.action.requestId === requestId) return { kind: "conflict", stateVersion: 0 };
	return compare(await storage.get<ProcessedRequestBase>(processedRequestKey(requestId)), type, fingerprint);
}

/** Stored state, or the initial values when nothing is saved yet (read-only: nothing is written). */
export async function readParticipantState(
	storage: Pick<DurableObjectStorage, "get">, sessionId: string, teamId: TeamId, timestamp: string,
): Promise<{ session: GameSessionState; team: TeamState }> {
	const stored = await storage.get<GameSessionState>(SESSION_STATE_KEY);
	if (stored !== undefined && stored.sessionId !== sessionId) {
		throw new Error("Durable Object sessionId does not match the requested session");
	}
	const session = stored ?? { sessionId, status: "WAITING", phase: "OBSERVATION", stateVersion: 0, updatedAt: timestamp };
	const team = await storage.get<TeamState>(teamStateKey(teamId)) ?? createInitialTeamState(teamId, timestamp);
	return { session, team };
}

export type ParticipantDecision =
	| { kind: "reject" }
	| {
		kind: "commit"; result: { type: string; payload: unknown }; stateVersion: number;
		session?: GameSessionState; team?: TeamState; progress?: Partial<ParticipantProgress>;
	};

export type ParticipantCommit =
	| { kind: "committed"; record: ParticipantProcessedRequest; session: GameSessionState; team: TeamState }
	| { kind: "rejected" }
	| ProcessedLookup & { kind: "replay" | "conflict" };

/**
 * Re-reads the processed request and the current state inside one storage transaction, lets
 * `decide` apply the domain rule to that state, and saves the state change together with the
 * processed request. Run after any D1 I/O: other requests may have changed the team meanwhile.
 */
export async function commitParticipantRequest(
	storage: DurableObjectStorage,
	request: { requestId: string; type: string; fingerprint: string; sessionId: string; teamId: TeamId },
	timestamp: string,
	decide: (session: GameSessionState, team: TeamState) => ParticipantDecision,
): Promise<ParticipantCommit> {
	return storage.transaction(async (transaction) => {
		const pendingStart = await transaction.get<{ action: { requestId: string } }>("start_game_intent");
		if (pendingStart?.action.requestId === request.requestId) return { kind: "conflict", stateVersion: 0 };
		const lookup = compare(await transaction.get<ProcessedRequestBase>(processedRequestKey(request.requestId)), request.type, request.fingerprint);
		if (lookup.kind !== "new") return lookup;
		const current = await readParticipantState(transaction, request.sessionId, request.teamId, timestamp);
		const decision = decide(current.session, current.team);
		if (decision.kind === "reject") return { kind: "rejected" };
		const record: ParticipantProcessedRequest = {
			requestId: request.requestId, requestType: request.type, fingerprint: request.fingerprint,
			stateVersion: decision.stateVersion, processedAt: timestamp, result: decision.result,
		};
		const session = decision.session ?? current.session;
		const team = decision.team ?? current.team;
		if (decision.session !== undefined) await transaction.put(SESSION_STATE_KEY, session);
		if (decision.team !== undefined) await transaction.put(teamStateKey(request.teamId), team);
		if (decision.progress !== undefined) {
			const progress = await readParticipantProgress(transaction, request.teamId);
			await transaction.put(progressKey(request.teamId), { ...progress, ...decision.progress });
		}
		await transaction.put(processedRequestKey(request.requestId), record);
		return { kind: "committed", record, session, team };
	});
}
