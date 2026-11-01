import type { GameAction, GameActionEvent, GameActionFacts, GameActionResponse } from "../domain/game-actions";
import { planGameAction, planIntegrationSessionPreparation } from "../domain/game-actions";
import { TEAM_IDS } from "../domain/ids";
import type { GameSessionState, TeamState } from "../domain/game-state";
import {
	HARDWARE_RELAY_RETRY_INTERVAL_MS, hardwareDeliveryId, hardwareOutboxKey,
	isHardwareGameEvent, type HardwareOutboxRecord,
} from "./hardware-outbox";
import { STOP_WAVE_EFFECT_DURATION_MS, STOP_WAVE_EFFECT_START_DELAY_MS } from "../config/game-timing";
import { INTERFERENCE_DURATION_MS } from "../config/game";
import type { StopWaveTiming } from "../domain/stop-wave";

const SESSION_STATE_KEY = "game_session_state";
export const INTERFERENCE_SYNC_KEY = "pending_interference_sync";
export interface PendingInterferenceSync { sessionId: string; stateVersion: number; nextAttemptAt: number }


/**
 * Shape and key shared by every processed request: the game actions below and the Participant
 * answers (storage/participant-requests.ts). One requestId maps to one record whatever its kind,
 * so reusing a requestId for a different request is a CONFLICT on either path
 * (a different requestType or fingerprint never replays the other record).
 */
export interface ProcessedRequestBase {
	requestId: string;
	requestType: string;
	/** SHA-256 of the canonical request: type, target, payload and actor. */
	fingerprint: string;
	stateVersion: number;
	processedAt: string;
}

export function processedRequestKey(requestId: string): string {
	return `processed_request:${requestId}`;
}

export async function sha256Fingerprint(canonicalRequest: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalRequest));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

interface ProcessedRequestRecord extends ProcessedRequestBase {
	requestType: GameAction["kind"] | "prepareIntegrationSession";
	response: StoredGameActionResponse;
}

export type StoredGameActionResponse = GameActionResponse | { ok: false; stateVersion: number; code: "CONFLICT" };

export interface GameActionExecution {
	response: StoredGameActionResponse;
	events: readonly GameActionEvent[];
	changed: boolean;
	replayed: boolean;
	session: GameSessionState | null;
	teams: readonly TeamState[];
}

export interface IntegrationPreparationExecution {
	response: StoredGameActionResponse;
	session: GameSessionState | null;
	teams: readonly TeamState[];
	changed: boolean;
	replayed: boolean;
}

function actorFingerprint(action: GameAction): readonly unknown[] {
	const actor = action.actor;
	return [actor.kind, actor.principalId, actor.sessionId, actor.teamId];
}

export async function requestFingerprint(action: GameAction): Promise<string> {
	const canonicalRequest = JSON.stringify([
		action.kind,
		action.sessionId,
		"teamId" in action ? action.teamId : null,
		action.kind === "setFinalPuzzleStep" ? { targetStep: action.targetStep } : {},
		actorFingerprint(action),
	]);
	return sha256Fingerprint(canonicalRequest);
}

async function preparationFingerprint(sessionId: string): Promise<string> {
	const canonicalRequest = JSON.stringify([
		"prepareIntegrationSession", sessionId, null, {},
		["operator", "ar-integration-operator", sessionId, null],
	]);
	return sha256Fingerprint(canonicalRequest);
}

function unchangedFailure(response: GameActionResponse): boolean {
	return !response.ok && (response.code === "FORBIDDEN" || response.code === "SESSION_NOT_FOUND");
}

export async function executeGameAction(
	storage: DurableObjectStorage,
	action: GameAction,
	timestamp = new Date().toISOString(),
	timingOrFacts: StopWaveTiming | (() => GameActionFacts) = { startDelayMs: STOP_WAVE_EFFECT_START_DELAY_MS, durationMs: STOP_WAVE_EFFECT_DURATION_MS },
): Promise<GameActionExecution> {
	const stopWaveTiming = typeof timingOrFacts === "function"
		? { startDelayMs: STOP_WAVE_EFFECT_START_DELAY_MS, durationMs: STOP_WAVE_EFFECT_DURATION_MS } : timingOrFacts;
	const evaluateFacts = typeof timingOrFacts === "function" ? timingOrFacts : () => ({
		targetArConnected: false, currentDeviceSwitchReady: false, participatingTeamIds: TEAM_IDS,
	});
	const fingerprint = await requestFingerprint(action);
	const requestKey = processedRequestKey(action.requestId);

	return storage.transaction(async (transaction) => {
		const pendingStart = await transaction.get<{ action: { requestId: string }; fingerprint: string }>("start_game_intent");
		if (pendingStart?.action.requestId === action.requestId && pendingStart.fingerprint !== fingerprint) {
			const current = await transaction.get<GameSessionState>(SESSION_STATE_KEY) ?? null;
			return { response: { ok: false, stateVersion: current?.stateVersion ?? 0, code: "CONFLICT" },
				events: [], changed: false, replayed: false, session: current, teams: [] };
		}
		const existing = await transaction.get<ProcessedRequestRecord>(requestKey);
		if (existing !== undefined) {
			const session = await transaction.get<GameSessionState>(SESSION_STATE_KEY) ?? null;
			const teams: TeamState[] = [];
			for (const teamId of TEAM_IDS) {
				const team = await transaction.get<TeamState>(`team_state:${teamId}`);
				if (team !== undefined) teams.push(team);
			}
			if (existing.fingerprint !== fingerprint) {
				return {
					response: { ok: false, stateVersion: existing.stateVersion, code: "CONFLICT" },
					events: [], changed: false, replayed: false, session, teams,
				};
			}
			return { response: existing.response, events: [], changed: false, replayed: true, session, teams };
		}

		const session = await transaction.get<GameSessionState>(SESSION_STATE_KEY);
		if (session === undefined || session.sessionId !== action.sessionId) {
			return { response: { ok: false, stateVersion: session?.stateVersion ?? 0, code: "SESSION_NOT_FOUND" }, events: [], changed: false, replayed: false, session: session ?? null, teams: [] };
		}

		const teams: TeamState[] = [];
		for (const teamId of TEAM_IDS) {
			const team = await transaction.get<TeamState>(`team_state:${teamId}`);
			if (team !== undefined) teams.push(team);
		}
		const plan = planGameAction(action, session, teams, timestamp, stopWaveTiming, evaluateFacts());
		if (unchangedFailure(plan.response)) {
			return { response: plan.response, events: [], changed: false, replayed: false, session: plan.session, teams: plan.teams };
		}

		if (plan.changed) {
			const started = plan.events.find((event) => event.kind === "interferenceStarted");
			if (started !== undefined) {
				// State, deadline and recovery work must survive or roll back together.
				const deadline = plan.session.interferenceEndsAt ?? new Date(Date.parse(started.occurredAt) + INTERFERENCE_DURATION_MS).toISOString();
				plan.session.interferenceEndsAt = deadline;
				const nextAttemptAt = Date.parse(timestamp) + HARDWARE_RELAY_RETRY_INTERVAL_MS;
				await transaction.put<PendingInterferenceSync>(INTERFERENCE_SYNC_KEY, {
					sessionId: started.sessionId, stateVersion: started.stateVersion, nextAttemptAt,
				});
				const alarm = await transaction.getAlarm();
				const earliest = Math.min(Date.parse(deadline), nextAttemptAt);
				if (alarm === null || earliest < alarm) await transaction.setAlarm(earliest);
			}
			await transaction.put(SESSION_STATE_KEY, plan.session);
			if (action.kind === "startStopWaveEffect") {
				const deadline = Date.parse(plan.session.stopWaveEffectEndsAt!);
				const alarm = await transaction.getAlarm();
				if (alarm === null || deadline < alarm) await transaction.setAlarm(deadline);
			}
			if ("teamId" in action) {
				const changedTeam = plan.teams.find((team) => team.teamId === action.teamId);
				if (changedTeam !== undefined) await transaction.put(`team_state:${action.teamId}`, changedTeam);
			}
			let hardwareOrdinal = 0;
			for (const event of plan.events) {
				if (!isHardwareGameEvent(event)) continue;
				const ordinal = hardwareOrdinal++;
				const deliveryId = hardwareDeliveryId(event, ordinal);
				await transaction.put<HardwareOutboxRecord>(hardwareOutboxKey(event, ordinal), {
					deliveryId, event, createdAt: timestamp, ordinal, attempts: 0,
					nextAttemptAt: Date.parse(timestamp) + HARDWARE_RELAY_RETRY_INTERVAL_MS,
				});
			}
		}
		await transaction.put<ProcessedRequestRecord>(requestKey, {
			requestId: action.requestId,
			requestType: action.kind,
			fingerprint,
			response: plan.response,
			stateVersion: plan.response.stateVersion,
			processedAt: timestamp,
		});
		return { response: plan.response, events: plan.events, changed: plan.changed, replayed: false, session: plan.session, teams: plan.teams };
	});
}

/** Prepare a fresh integration session and seed all four teams atomically. */
export async function prepareIntegrationSession(
	storage: DurableObjectStorage,
	sessionId: string,
	requestId: string,
	timestamp = new Date().toISOString(),
): Promise<IntegrationPreparationExecution> {
	const fingerprint = await preparationFingerprint(sessionId);
	const requestKey = processedRequestKey(requestId);

	return storage.transaction(async (transaction) => {
		const pendingStart = await transaction.get<{ action: { requestId: string } }>("start_game_intent");
		if (pendingStart?.action.requestId === requestId) {
			return { response: { ok: false, stateVersion: 0, code: "CONFLICT" },
				session: null, teams: [], changed: false, replayed: false };
		}
		const existingRequest = await transaction.get<ProcessedRequestRecord>(requestKey);
		if (existingRequest !== undefined) {
			if (existingRequest.fingerprint !== fingerprint || existingRequest.requestType !== "prepareIntegrationSession") {
				return {
					response: { ok: false, stateVersion: existingRequest.stateVersion, code: "CONFLICT" },
					session: null, teams: [], changed: false, replayed: false,
				};
			}
			const session = await transaction.get<GameSessionState>(SESSION_STATE_KEY) ?? null;
			const teams = [] as TeamState[];
			for (const teamId of TEAM_IDS) {
				const team = await transaction.get<TeamState>(`team_state:${teamId}`);
				if (team !== undefined) teams.push(team);
			}
			return { response: existingRequest.response, session, teams, changed: false, replayed: true };
		}

		const session = await transaction.get<GameSessionState>(SESSION_STATE_KEY) ?? null;
		const storedTeams: TeamState[] = [];
		for (const teamId of TEAM_IDS) {
			const team = await transaction.get<TeamState>(`team_state:${teamId}`);
			if (team !== undefined) storedTeams.push(team);
		}
		const plan = planIntegrationSessionPreparation(sessionId, session, storedTeams, timestamp);
		if (!plan.allowed) {
			return {
				response: { ok: false, stateVersion: plan.stateVersion, code: "INVALID_STATE" },
				session, teams: storedTeams, changed: false, replayed: false,
			};
		}

		if (plan.changed) {
			await transaction.put(SESSION_STATE_KEY, plan.session);
			for (const team of plan.teams) await transaction.put(`team_state:${team.teamId}`, team);
		}
		const response = { ok: true as const, stateVersion: plan.session.stateVersion };
		await transaction.put<ProcessedRequestRecord>(requestKey, {
			requestId,
			requestType: "prepareIntegrationSession",
			fingerprint,
			response,
			stateVersion: response.stateVersion,
			processedAt: timestamp,
		});
		return { response, session: plan.session, teams: plan.teams, changed: plan.changed, replayed: false };
	});
}
