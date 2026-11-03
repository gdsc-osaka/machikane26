import { DurableObject } from "cloudflare:workers";
import { identityTeamId, isIdentityExpired, type DeviceIdentity, type ParticipantIdentity } from "../auth/identity";
import { createArGameAction, createStaffGameAction } from "../application/game-action-commands";
import { createGameActionAuditEntries } from "../application/game-action-audit";
import {
	createGameActionEventDelivery, createGameActionResultMessage, type GameActionEventDelivery,
} from "../application/game-action-messages";
import { connectionConfig, HARDWARE_HUB_INSTANCE_NAME, WEBSOCKET_PATH } from "../config/connection";
import { isId, isTeamId, TEAM_IDS, type TeamId } from "../domain/ids";
import type { GameAction, GameActionFacts } from "../domain/game-actions";
import { createInitialGameSessionState, createInitialTeamState, type GameSessionState, type TeamState } from "../domain/game-state";
import type { RuntimeEnv } from "../env";
import { TRANSPORT_POLICY } from "../config/transport";
import { createEnvelope } from "../protocol/envelope";
import { authorizeMessage } from "../protocol/permissions";
import { sendTimeSyncResult } from "../protocol/time-sync";
import { parseMessage, PROTOCOL_VERSION, requestIdOf, safeClose, sendJson, type ErrorCode, type WebSocketMessage } from "../protocol/transport";
import type { StaffStateSyncPayload } from "../protocol/generated/messages";
import { issueJoinCode, isParticipantAccessCurrent } from "../storage/participant-access";
import { arCredentialHash, authenticateArDevice, findArDevice, isArConnectionCurrent } from "../storage/devices";
import type { GameConnectionNotice } from "./device-manager";
import { deviceManager } from "./device-manager-stub";
import { handleParticipantRequest, type ParticipantRequest } from "../application/participant-requests";
import { handleStaffTeamReset, type StaffTeamResetRequest } from "../application/staff-team-reset";
import { finishPreviousSessionForSwitch } from "../application/session-switch";
import { recordAudit } from "../storage/audit-log";
import { readParticipantProgress } from "../storage/participant-requests";
import { findAfterStoryAvailableUntil } from "../storage/game-sessions";
import { isStaffSessionActive } from "../storage/staff-session";
import { INTERFERENCE_DURATION_MS } from "../config/game";
import { interferenceStartedAt } from "../domain/final-transmission";
import {
	executeGameAction, prepareIntegrationSession, processedRequestKey, requestFingerprint, sha256Fingerprint,
	type GameActionExecution, type IntegrationPreparationExecution, type ProcessedRequestBase,
} from "../storage/processed-requests";
import {
	HARDWARE_OUTBOX_PREFIX, hardwareRelayDeadline, HARDWARE_RELAY_RETRY_INTERVAL_MS,
	type HardwareOutboxRecord,
} from "../storage/hardware-outbox";
import type { RelayHardwareEventRequest } from "./hardware-hub-routing";
import type { HardwareHub } from "./hardware-hub";
import { reconcileGameDeadlines } from "../storage/game-deadlines";
import {
	getAttachment, helloExpired, INTERNAL_WEB_CONNECTION_HEADER, readWebConnection,
	receivesSessionEvent, receivesTeamEvent, ASSIGNMENT_CHANGED_CLOSE_CODE, REPLACED_CONNECTION_CLOSE_CODE, REVOKED_ACCESS_CLOSE_CODE,
	type ConnectionAttachment, type DeviceConnection,
} from "../websocket/connection";

// Current protocol deadline; A-6 will read session metadata through the D1 repository.
/** Used only when D1 has no row for the session (test sessions) or cannot be read (protocol default). */
const DEFAULT_AFTER_STORY_AVAILABLE_UNTIL = "2026-12-31T15:00:00.000Z";
const AFTER_STORY_KEY = "after_story_available_until";
const START_GAME_INTENT_KEY = "start_game_intent";
/** Teams that joined this session through the QR (added as they join). */
const PARTICIPATING_TEAMS_KEY = "participating_teams";
const START_GAME_RETRY_MS = 1_000;

/** The Participant Access a QR just issued for the team, until its first connection announces the join. */
function pendingParticipantJoinKey(teamId: TeamId): string {
	return `pending_participant_join:${teamId}`;
}

interface StartGameIntent {
	action: Extract<GameAction, { kind: "startGame" }>;
	fingerprint: string;
}

function isSessionId(value: string | null): value is string {
	return isId(value);
}

function isUpgradeRequest(request: Request): boolean {
	return request.headers.get("Upgrade")?.toLowerCase() === "websocket";
}

function now(): string {
	return new Date().toISOString();
}

type MessageOf<T extends WebSocketMessage["type"]> = Extract<WebSocketMessage, { type: T }>;
type StaffRequest = MessageOf<"PARTICIPANT_JOIN_QR_REQUESTED">;

/** A Staff QR request already answered; same key and base shape as the other processed requests. */
interface ProcessedJoinQrRequest extends ProcessedRequestBase {
	resultType: "PARTICIPANT_JOIN_QR_REQUESTED_RESULT";
	resultPayload: unknown;
}

function initialSessionState(sessionId: string): GameSessionState {
	return createInitialGameSessionState(sessionId, now());
}

export class GameState extends DurableObject<RuntimeEnv> {
	private hardwareOutboxFlush: Promise<void> = Promise.resolve();
	private lifecycleLock: Promise<void> = Promise.resolve();
	private joinQrLock: Promise<void> = Promise.resolve();

	constructor(ctx: DurableObjectState, env: RuntimeEnv) {
		super(ctx, env);
	}

	async initialize(sessionId: string): Promise<GameSessionState> {
		const existing = await this.ctx.storage.get<GameSessionState>("game_session_state");

		if (existing !== undefined) {
			if (existing.sessionId !== sessionId) {
				throw new Error("Durable Object sessionId does not match the requested session");
			}
			return existing;
		}

		const state = initialSessionState(sessionId);
		await this.ctx.storage.put("game_session_state", state);
		return state;
	}

	async getState(): Promise<GameSessionState | null> {
		return (await this.ctx.storage.get<GameSessionState>("game_session_state")) ?? null;
	}

	/**
	 * Internal RPC used by DeviceManager after persisting a switch request and before updating D1
	 * assignments. The same call can be repeated after a partial failure.
	 */
	async finishForSessionSwitch(sessionId: string): Promise<GameSessionState> {
		return this.withLifecycleLock(async () => {
			// A switch that has begun wins over an unfinished start for this session.
			const pending = await this.ctx.storage.get<StartGameIntent>(START_GAME_INTENT_KEY);
			if (pending !== undefined) await this.cancelStartGameIntent(pending);
			await this.clearHardwareSourceForSession(sessionId);
			const state = await finishPreviousSessionForSwitch(this.ctx.storage, sessionId, now());
			for (const socket of this.ctx.getWebSockets()) {
				const attachment = getAttachment(socket);
				if (socket.readyState !== 1 || attachment === null || attachment.sessionId !== sessionId
					|| !receivesSessionEvent(attachment, sessionId, ["PARTICIPANT_WEB", "STAFF_WEB", "AR"])) continue;
				await this.sendStateSync(socket, attachment);
			}
			return state;
		});
	}

	async initializeTeam(teamId: TeamId): Promise<TeamState> {
		const key = `team_state:${teamId}`;
		const existing = await this.ctx.storage.get<TeamState>(key);

		if (existing !== undefined) return existing;

		const teamState = createInitialTeamState(teamId, now());

		await this.ctx.storage.put(key, teamState);
		return teamState;
	}

	async getTeamState(teamId: TeamId): Promise<TeamState | null> {
		return (await this.ctx.storage.get<TeamState>(`team_state:${teamId}`)) ?? null;
	}

	/**
	 * Persists one game action and its request result atomically, then dispatches
	 * its one-time events to authenticated recipients selected by the application adapter.
	 */
	async applyGameAction(action: GameAction): Promise<GameActionExecution> {
		if (action.kind === "startGame") {
			const execution = await this.executeStartGame(action);
			await this.publishAction(action, execution);
			return execution;
		}
		const execution = await this.executeAction(action);
		await this.publishAction(action, execution);
		return execution;
	}

	private async executeStartGame(action: Extract<GameAction, { kind: "startGame" }>): Promise<GameActionExecution> {
		return this.withLifecycleLock(async () => {
			const fingerprint = await requestFingerprint(action);
			const reservation = await this.ctx.storage.transaction(async (tx) => {
				const processed = await tx.get<ProcessedRequestBase>(processedRequestKey(action.requestId));
				if (processed !== undefined) return "processed" as const;
				const pending = await tx.get<StartGameIntent>(START_GAME_INTENT_KEY);
				if (pending !== undefined) return pending.fingerprint === fingerprint ? "pending" as const : "busy" as const;
				const current = await tx.get<GameSessionState>("game_session_state");
				if (current?.sessionId !== action.sessionId || current.status !== "WAITING" || current.phase !== "OBSERVATION"
					|| action.actor.kind !== "staff" || action.actor.teamId !== null) return "not-ready" as const;
				return "new" as const;
			});
			if (reservation === "processed") {
				const pending = await this.ctx.storage.get<StartGameIntent>(START_GAME_INTENT_KEY);
				return pending?.action.requestId === action.requestId && pending.fingerprint === fingerprint
					? this.completeStartGameIntent(pending) : this.executeAction(action);
			}
			if (reservation === "not-ready") return this.executeAction(action);
			if (reservation === "busy") return this.startGameBusy();
			if (reservation === "new") {
				if (!await this.currentDeviceSwitchReady(action.sessionId)) {
					return this.executeAction(action, { currentDeviceSwitchReady: false });
				}
				const reserved = await this.ctx.storage.transaction(async (tx) => {
					if (await tx.get(START_GAME_INTENT_KEY) !== undefined || await tx.get(processedRequestKey(action.requestId)) !== undefined) return false;
					await tx.put(START_GAME_INTENT_KEY, { action, fingerprint } satisfies StartGameIntent);
					const next = Date.now() + START_GAME_RETRY_MS;
					const alarm = await tx.getAlarm();
					if (alarm === null || next < alarm) await tx.setAlarm(next);
					return true;
				});
				if (!reserved) return this.executeAction(action);
			}
			return this.completeStartGameIntent({ action, fingerprint });
		});
	}

	private startGameBusy(): GameActionExecution {
		return { response: { ok: false, code: "INVALID_STATE", stateVersion: 0 }, events: [], changed: false,
			replayed: false, session: null, teams: [] };
	}

	private async currentDeviceSwitchReady(sessionId: string): Promise<boolean> {
		const deviceSwitch = await deviceManager(this.env).getSwitch("current");
		if (deviceSwitch === null || !deviceSwitch.current || deviceSwitch.replacedAt !== null
			|| deviceSwitch.targetSessionId !== sessionId || deviceSwitch.devices.some((device) => !device.assigned)) return false;
		// Require both actual live connections for the same team. Neither the list of teams that
		// joined in the past nor the historical all-devices READY flag proves they are still online.
		const sockets = this.ctx.getWebSockets().flatMap((socket) => {
			if (socket.readyState !== 1) return [];
			const attachment = getAttachment(socket);
			return attachment === null ? [] : [{ socket, attachment }];
		});
		for (const teamId of TEAM_IDS) {
			const participants = sockets.filter(({ attachment }) => receivesTeamEvent(attachment, sessionId, teamId, ["PARTICIPANT_WEB"]));
			const ars = sockets.filter(({ attachment }) => {
				const identity = attachment.identity;
				return identity?.role === "AR" && receivesTeamEvent(attachment, sessionId, teamId, ["AR"])
					&& (attachment.device === undefined || (attachment.device.switchId === deviceSwitch.switchId
						&& deviceSwitch.devices.some((device) => device.clientId === identity.clientId
							&& device.teamId === teamId && device.assigned && device.assignmentVersion === attachment.device?.assignmentVersion)));
			});
			for (const participant of participants) {
				const identity = participant.attachment.identity;
				if (identity?.role !== "PARTICIPANT_WEB" || !await isParticipantAccessCurrent(this.env.game_server_db,
					identity.participantAccessId, sessionId, teamId)) continue;
				for (const ar of ars) {
					if (!await this.connectionActive(ar.socket, ar.attachment)
						|| ar.socket.readyState !== 1 || participant.socket.readyState !== 1) continue;
					const current = await deviceManager(this.env).getSwitch("current");
					if (current !== null && current.current && current.replacedAt === null
						&& current.switchId === deviceSwitch.switchId && current.targetSessionId === sessionId
						&& current.devices.every((device) => device.assigned)
						&& await isParticipantAccessCurrent(this.env.game_server_db, identity.participantAccessId, sessionId, teamId)
						&& ar.socket.readyState === 1 && participant.socket.readyState === 1
						&& receivesTeamEvent(ar.attachment, sessionId, teamId, ["AR"])
						&& receivesTeamEvent(participant.attachment, sessionId, teamId, ["PARTICIPANT_WEB"])) return true;
				}
			}
		}
		return false;
	}

	private async completeStartGameIntent(intent: StartGameIntent): Promise<GameActionExecution> {
		if (await this.ctx.storage.get(processedRequestKey(intent.action.requestId)) !== undefined) {
			const execution = await this.executeAction(intent.action);
			if (!execution.response.ok) await this.cancelStartGameIntent(intent);
			return execution;
		}
		if (!await this.currentDeviceSwitchReady(intent.action.sessionId)) {
			await this.cancelStartGameIntent(intent);
			return this.executeAction(intent.action, { currentDeviceSwitchReady: false });
		}
		await this.setHardwareSourceForGameStart(intent.action.sessionId);
		if (!await this.currentDeviceSwitchReady(intent.action.sessionId)) {
			await this.cancelStartGameIntent(intent);
			return this.executeAction(intent.action, { currentDeviceSwitchReady: false });
		}
		const execution = await this.executeAction(intent.action, { currentDeviceSwitchReady: true });
		if (!execution.response.ok) throw new Error("Reserved game start could not be committed");
		return execution;
	}

	private async cancelStartGameIntent(intent: StartGameIntent): Promise<void> {
		await this.clearHardwareSourceForSession(intent.action.sessionId);
		await this.ctx.storage.delete(START_GAME_INTENT_KEY);
	}

	private async withLifecycleLock<T>(operation: () => Promise<T>): Promise<T> {
		const run = this.lifecycleLock.then(operation);
		this.lifecycleLock = run.then(() => undefined, () => undefined);
		return run;
	}

	private hardwareHub(): Pick<HardwareHub, "readRouteState" | "setActiveSourceSession"> {
		return this.env.HARDWARE_HUB.getByName(HARDWARE_HUB_INSTANCE_NAME) as unknown as Pick<
			HardwareHub, "readRouteState" | "setActiveSourceSession"
		>;
	}

	private async setHardwareSourceForGameStart(sessionId: string): Promise<void> {
		const hub = this.hardwareHub();
		for (let attempt = 0; attempt < 4; attempt++) {
			const route = await hub.readRouteState();
			if (route.activeSessionId === sessionId) return;
			const result = await hub.setActiveSourceSession({
				operationId: crypto.randomUUID(), expectedSessionId: route.activeSessionId, targetSessionId: sessionId,
			});
			if (result.status === "accepted" || result.status === "replayed") return;
		}
		throw new Error("The Hardware source session changed while starting the game.");
	}

	private async clearHardwareSourceForSession(sessionId: string): Promise<void> {
		const hub = this.hardwareHub();
		for (let attempt = 0; attempt < 4; attempt++) {
			const route = await hub.readRouteState();
			if (route.activeSessionId !== sessionId) return;
			const result = await hub.setActiveSourceSession({
				operationId: crypto.randomUUID(), expectedSessionId: sessionId, targetSessionId: null,
			});
			if (result.status === "accepted" || result.status === "replayed") return;
		}
		throw new Error("The Hardware source session changed while ending the session.");
	}

	/**
	 * Teams that joined this session through the QR.
	 *
	 * Kept outside the versioned session record so a connection can add to it without going through
	 * the action pipeline and bumping stateVersion.
	 */
	private async participatingTeamIds(): Promise<TeamId[]> {
		return (await this.ctx.storage.get<TeamId[]>(PARTICIPATING_TEAMS_KEY)) ?? [];
	}

	private async recordParticipatingTeam(teamId: TeamId): Promise<void> {
		const current = await this.participatingTeamIds();
		if (current.includes(teamId)) return;
		await this.ctx.storage.put(PARTICIPATING_TEAMS_KEY, [...current, teamId]);
	}

	private async executeAction(action: GameAction, facts: Partial<GameActionFacts> = {}): Promise<GameActionExecution> {
		await this.recoverGameDeadlines();
		const participatingTeamIds = await this.participatingTeamIds();
		const mayEnqueueHardwareEvent = action.kind === "startStopWaveEffect" || action.kind === "startInterference"
			|| action.kind === "interferenceRemovalPresented" || action.kind === "forceClearInterference";
		// Arm the retry before committing the event outbox so a crash after the transaction cannot strand it.
		if (mayEnqueueHardwareEvent) await this.armHardwareOutboxAlarm();
		const execution = await executeGameAction(this.ctx.storage, action, now(), () => ({
			targetArConnected: action.kind === "setFinalPuzzleStep" && this.hasConnectedAr(action.sessionId, action.teamId),
			currentDeviceSwitchReady: facts.currentDeviceSwitchReady ?? false,
			participatingTeamIds,
		}));
		const started = execution.events.find((event) => event.kind === "interferenceStarted");
		if (started !== undefined) await this.fixInterferenceDeadline(started.occurredAt);
		// Re-arm the Alarm for the moved limit now; a shortening into the past times out right here.
		// A team marked ready may have been the last one, which shows the stop-wave button right here.
		// A rewind to INTERFERENCE brings the time limit back, so its Alarm is armed again here.
		if (execution.changed && (action.kind === "adjustInterferenceDeadline" || action.kind === "markTeamReady"
			|| action.kind === "rewindPhase")) {
			await this.recoverGameDeadlines();
		}
		if (mayEnqueueHardwareEvent) {
			try { await this.scheduleHelloAlarm(); }
			catch { console.error("Could not schedule the Hardware relay retry alarm"); }
		}
		return execution;
	}

	private async armHardwareOutboxAlarm(): Promise<void> {
		const candidate = Date.now() + HARDWARE_RELAY_RETRY_INTERVAL_MS;
		const existing = await this.ctx.storage.getAlarm();
		if (existing === null || candidate < existing) await this.ctx.storage.setAlarm(candidate);
	}

	private async publishAction(action: GameAction, execution: GameActionExecution): Promise<void> {
		// Relay to Hardware alongside the socket fan-out, not after it. The relay has the longest path
		// (Hub RPC and its storage), so waiting for every socket first left LED and sound the last to hear
		// an effect. Game progress is already committed: a transient Hub failure must never reject that
		// game action.
		const hardwareRelay = this.flushHardwareOutbox(true)
			.catch(() => console.error("Could not read or update the Hardware event outbox"));
		await this.dispatchGameActionEvents(action.sessionId, execution.events.map(createGameActionEventDelivery));
		const pendingStart = action.kind === "startGame"
			? await this.ctx.storage.get<StartGameIntent>(START_GAME_INTENT_KEY) : undefined;
		if (execution.response.ok && (execution.changed || pendingStart?.action.requestId === action.requestId)
			&& action.kind === "startGame") {
			for (const socket of this.ctx.getWebSockets()) {
				const attachment = getAttachment(socket);
				if (socket.readyState !== 1 || attachment === null) continue;
				if (receivesSessionEvent(attachment, action.sessionId, ["PARTICIPANT_WEB", "STAFF_WEB", "AR"])) {
					await this.sendStateSync(socket, attachment);
				}
			}
		}
		// State sync must also be retried when the transition was already committed. If a previous
		// request saved ANALYSIS but failed while publishing STATE_SYNC, a no-op retry still needs
		// to bring Participant and Staff sockets up to date.
		if (execution.response.ok && action.kind === "startAnalysis") {
			for (const socket of this.ctx.getWebSockets()) {
				const attachment = getAttachment(socket);
				if (socket.readyState !== 1 || attachment === null) continue;
				if (receivesSessionEvent(attachment, action.sessionId, ["PARTICIPANT_WEB", "STAFF_WEB"])) {
					await this.sendStateSync(socket, attachment);
				}
			}
		}
		if (pendingStart?.action.requestId === action.requestId && execution.response.ok) {
			await this.ctx.storage.delete(START_GAME_INTENT_KEY);
		}
		await hardwareRelay;
		// A rewind sends no event of its own: every screen, AR included, follows the earlier phase from a
		// fresh STATE_SYNC. Retried like the analysis start, in case a previous publish failed.
		if (execution.response.ok && action.kind === "rewindPhase") {
			for (const socket of this.ctx.getWebSockets()) {
				const attachment = getAttachment(socket);
				if (socket.readyState !== 1 || attachment === null) continue;
				if (receivesSessionEvent(attachment, action.sessionId, ["PARTICIPANT_WEB", "STAFF_WEB", "AR"])) {
					await this.sendStateSync(socket, attachment);
				}
			}
		}
		// The moved limit reaches every Participant and Staff screen (NOVA included) as a fresh STATE_SYNC.
		if (execution.changed && action.kind === "adjustInterferenceDeadline") {
			for (const socket of this.ctx.getWebSockets()) {
				const attachment = getAttachment(socket);
				if (socket.readyState !== 1 || attachment === null) continue;
				if (receivesSessionEvent(attachment, action.sessionId, ["PARTICIPANT_WEB", "STAFF_WEB"])) {
					await this.sendStateSync(socket, attachment);
				}
			}
		}
		if (execution.changed && action.kind === "forceClearInterference") {
			for (const socket of this.ctx.getWebSockets()) {
				const attachment = getAttachment(socket);
				if (socket.readyState !== 1 || attachment === null) continue;
				if (receivesTeamEvent(attachment, action.sessionId, action.teamId, ["PARTICIPANT_WEB", "AR"])
					|| receivesSessionEvent(attachment, action.sessionId, ["STAFF_WEB"])) {
					await this.sendStateSync(socket, attachment);
				}
			}
		}
		await recordAudit(this.env.game_server_db, action.sessionId, createGameActionAuditEntries(action, execution), now());
	}

	private async flushHardwareOutbox(force = false): Promise<void> {
		const run = this.hardwareOutboxFlush.then(() => this.flushHardwareOutboxNow(force));
		this.hardwareOutboxFlush = run.catch(() => undefined);
		await run;
	}

	private async flushHardwareOutboxNow(force: boolean): Promise<void> {
		const records = await this.ctx.storage.list<HardwareOutboxRecord>({ prefix: HARDWARE_OUTBOX_PREFIX });
		for (const [key, record] of records) {
			if (!force && record.nextAttemptAt > Date.now()) continue;
			if (Date.now() >= hardwareRelayDeadline(record)) {
				await this.ctx.storage.delete(key);
				continue;
			}

			try {
				const hardwareDelivery = createGameActionEventDelivery(record.event);
				const request: RelayHardwareEventRequest = {
					deliveryId: record.deliveryId,
					sourceSessionId: record.event.sessionId,
					message: hardwareDelivery.message as RelayHardwareEventRequest["message"],
				};
				const hub = this.env.HARDWARE_HUB.getByName(HARDWARE_HUB_INSTANCE_NAME) as unknown as Pick<HardwareHub, "relayHardwareEvent">;
				const result = await hub.relayHardwareEvent(request);
				if (result.status === "accepted" || result.status === "duplicate" || result.status === "inactive"
					|| result.status === "invalid" || result.status === "conflict") {
					if (result.status === "conflict" || result.status === "invalid") console.error("Hardware event relay was rejected");
					await this.ctx.storage.delete(key);
				}
			} catch {
				const nextAttemptAt = Date.now() + HARDWARE_RELAY_RETRY_INTERVAL_MS;
				await this.ctx.storage.put<HardwareOutboxRecord>(key, {
					...record, attempts: record.attempts + 1, nextAttemptAt,
				});
				console.error("Hardware event relay failed; queued for retry");
			}
		}
		await this.scheduleHelloAlarm();
	}

	/**
	 * The Participant time limit counts from the interference start, once per session: a resend or a
	 * later start never moves it (Participant STATE_SYNC `interferenceEndsAt`). The Alarm is armed in the
	 * same transaction, so the Server moves to FINAL_TRANSMISSION at the deadline even with no client open.
	 */
	private async fixInterferenceDeadline(startedAt: string): Promise<void> {
		await this.ctx.storage.transaction(async (transaction) => {
			const session = await transaction.get<GameSessionState>("game_session_state");
			if (session === undefined || session.interferenceEndsAt !== undefined) return;
			const interferenceEndsAt = new Date(Date.parse(startedAt) + INTERFERENCE_DURATION_MS).toISOString();
			await transaction.put("game_session_state", { ...session, interferenceStartedAt: startedAt, interferenceEndsAt });
			const deadline = Date.parse(interferenceEndsAt);
			const existing = await transaction.getAlarm();
			if (existing === null || deadline < existing) await transaction.setAlarm(deadline);
		});
	}

	/** Internal Durable Object RPC for the narrowly scoped operator API. */
	async prepareIntegrationSession(sessionId: string, requestId: string): Promise<IntegrationPreparationExecution> {
		return prepareIntegrationSession(this.ctx.storage, sessionId, requestId);
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);

		if (request.method === "GET" && isUpgradeRequest(request) && url.pathname === WEBSOCKET_PATH) {
			const webConnection = readWebConnection(request);
			if (request.headers.has(INTERNAL_WEB_CONNECTION_HEADER) && webConnection === null) {
				return new Response("Invalid internal connection", { status: 403 });
			}
			if (webConnection !== null && isIdentityExpired(webConnection.identity)) {
				return new Response("Expired session", { status: 401 });
			}
			const sessionId = webConnection?.sessionId ?? url.searchParams.get("sessionId");
			const teamIdParam = url.searchParams.get("teamId");

			if (!isSessionId(sessionId)) {
				return Response.json({ error: "A valid sessionId query parameter is required." }, { status: 400 });
			}

			const teamId = teamIdParam === null ? null : isTeamId(teamIdParam) ? teamIdParam : null;
			if (teamIdParam !== null && teamId === null) {
				return Response.json({ error: "teamId must be A, B, C, or D." }, { status: 400 });
			}

			// One Participant Cookie keeps one live socket: the newer connection wins (protocol-design 3.2).
			if (webConnection?.identity.role === "PARTICIPANT_WEB") {
				this.closeReplacedParticipantSockets(webConnection.identity.participantAccessId);
			}

			// Device connections have not authenticated yet; do not create game state before HELLO.
			if (webConnection !== null) {
				await this.initialize(sessionId);
				const webTeamId = identityTeamId(webConnection.identity);
				if (webTeamId !== null) await this.initializeTeam(webTeamId);
				// A Participant can only authenticate after redeeming the QR, so arriving here is what
				// makes a team a participant of this session. Teams that join late count as well.
				if (webConnection.identity.role === "PARTICIPANT_WEB" && webTeamId !== null) {
					await this.recordParticipatingTeam(webTeamId);
				}
			}

			const pair = new WebSocketPair();
			const client = pair[0];
			const server = pair[1];

			this.ctx.acceptWebSocket(server);
			server.serializeAttachment({
				sessionId,
				requestedTeamId: webConnection === null ? teamId : null,
				identity: webConnection?.identity ?? null,
				...(webConnection === null ? { helloDeadline: Date.now() + TRANSPORT_POLICY.helloTimeoutMs } : {}),
			} satisfies ConnectionAttachment);
			if (webConnection === null) await this.recoverGameDeadlines();
			if (webConnection !== null) await this.sendStateSync(server, getAttachment(server)!);
			// The page is up with its first STATE_SYNC: the QR that brought it here is used up.
			if (webConnection?.identity.role === "PARTICIPANT_WEB") {
				await this.announceParticipantJoined(sessionId, webConnection.identity.teamId, webConnection.identity.participantAccessId);
			}

			return new Response(null, { status: 101, webSocket: client });
		}

		return new Response("Not found", { status: 404 });
	}

	async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): Promise<void> {
		// Before the revalidation below: its D1 round trip must not count as network delay in a clock sample.
		const receivedAt = Date.now();
		if (socket.readyState !== 1) return;
		const attachment = getAttachment(socket);
		if (attachment === null) { safeClose(socket, 1008, "Invalid connection"); return; }
		if (helloExpired(attachment)) {
			this.sendError(socket, attachment, undefined, "UNAUTHENTICATED", "CLIENT_HELLO timed out.", false);
			safeClose(socket, 1008, "HELLO timeout");
			return;
		}
		if (!await this.connectionActive(socket, attachment)) return;
		const parsed = parseMessage(raw);
		if (!parsed.ok) {
			this.sendError(socket, attachment, parsed.requestId, parsed.code, "Invalid protocol message.", false);
			if (parsed.closeCode !== undefined) safeClose(socket, parsed.closeCode, "Message too large");
			return;
		}
		const message = parsed.message;
		const denied = authorizeMessage(message, attachment);
		if (denied !== null) {
			this.sendError(socket, attachment, requestIdOf(message), denied, "Message is not allowed for this connection.", false);
			if (denied === "UNAUTHENTICATED") safeClose(socket, 1008, "Unauthenticated connection");
			return;
		}
		try {
			if (message.type === "CLIENT_HELLO") return await this.handleClientHello(socket, attachment, message);
			if (message.type === "STATE_SYNC_REQUESTED") return await this.sendStateSync(socket, attachment);
			if (message.type === "TIME_SYNC_REQUEST") return sendTimeSyncResult(socket, message.requestId, receivedAt);
			if (message.type === "OBSERVATION_SUBMITTED" || message.type === "INTERFERENCE_SETTINGS_SUBMITTED"
				|| message.type === "COORDINATES_SUBMITTED") {
				await this.recoverGameDeadlines();
				return await this.withLifecycleLock(() => this.handleParticipantRequest(socket, attachment, message));
			}
			if (message.type === "PARTICIPANT_JOIN_QR_REQUESTED") {
				return await this.withLifecycleLock(() => this.handleJoinQrRequest(socket, attachment, message));
			}
			if (message.type === "INTERFERENCE_REMOVAL_PRESENTED" || message.type === "FINAL_PUZZLE_COMPLETED") {
				const identity = attachment.identity;
				if (identity?.role !== "AR") {
					this.sendError(socket, attachment, message.requestId, "FORBIDDEN", "An assigned AR connection is required.", false);
					return;
				}
				const action = createArGameAction(message, identity);
				if (action === null) {
					this.sendError(socket, attachment, message.requestId, "FORBIDDEN", "An assigned AR connection is required.", false);
					return;
				}
				const execution = await this.applyGameAction(action);
				if (!execution.response.ok) {
					this.sendError(socket, attachment, message.requestId, execution.response.code, "The game action was rejected.", false);
					return;
				}
				const result = createGameActionResultMessage(action, execution.response);
				if (result === null) throw new Error("No RESULT message is defined for this AR game action");
				sendJson(socket, result);
				return;
			}
			if (message.type === "TEAM_RESET_REQUESTED") {
				return await this.withLifecycleLock(() => this.handleStaffTeamReset(socket, attachment, message));
			}
			if (message.type === "GAME_START_REQUESTED" || message.type === "ANALYSIS_START_REQUESTED" || message.type === "INTERFERENCE_START_REQUESTED" || message.type === "FINAL_TRANSMISSION_REQUESTED"
				|| message.type === "PHASE_REWIND_REQUESTED"
				|| message.type === "STOP_WAVE_EFFECT_REQUESTED"
				|| message.type === "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED"
				|| message.type === "TEAM_READY_OVERRIDE_REQUESTED"
				|| message.type === "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED"
				|| message.type === "INTERFERENCE_DEADLINE_ADJUST_REQUESTED") {
				const identity = attachment.identity;
				if (identity?.role !== "STAFF_WEB") {
					this.sendError(socket, attachment, message.requestId, "FORBIDDEN", "An authenticated Staff connection is required.", false);
					return;
				}
				const action = createStaffGameAction(message, identity, attachment.sessionId);
				// A successful start has already moved the session to ACTIVE, so replay skips the live switch check.
				const execution = action.kind === "startGame" ? await this.executeStartGame(action) : await this.executeAction(action);
				if (!execution.response.ok) {
					const errorMessage = action.kind === "startGame" && execution.response.code === "INVALID_STATE"
						? "ゲーム開始には端末の割り当てと、同じチームの参加者Web・ARの接続が必要です。セッションと接続を確認してください。"
						: "The game action was rejected.";
					this.sendError(socket, attachment, message.requestId, execution.response.code, errorMessage, false);
				} else {
					const result = createGameActionResultMessage(action, execution.response);
					if (result === null) throw new Error(`No RESULT message is defined for ${message.type}`);
					sendJson(socket, result);
				}
				await this.publishAction(action, execution);
				return;
			}
			// Recognized and authorized, but handlers for other game messages are not implemented yet.
			await this.recoverGameDeadlines();
			this.sendError(socket, attachment, requestIdOf(message), "INVALID_STATE", "This operation is not available yet.", false);
		} catch {
			this.sendError(socket, attachment, requestIdOf(message), "INTERNAL_ERROR", "Request processing failed.", true);
			safeClose(socket, 1011, "Request processing failed");
		}
	}

	async webSocketClose(socket: WebSocket, code: number): Promise<void> {
		safeClose(socket, code, "");
		const attachment = getAttachment(socket);
		if (attachment?.device !== undefined) await this.notifyDeviceManager(attachment, "closed");
	}
	webSocketError(socket: WebSocket): void { safeClose(socket, 1011, "WebSocket error"); }

	private async scheduleHelloAlarm(): Promise<void> {
		await this.recoverGameDeadlines();
	}

	private async recoverGameDeadlines(): Promise<void> {
		const deadlines = this.ctx.getWebSockets().flatMap((socket) => {
			const attachment = getAttachment(socket);
			return socket.readyState === 1 && attachment?.identity === null ? [attachment.helloDeadline ?? Date.now()] : [];
		});
		const outbox = await this.ctx.storage.list<HardwareOutboxRecord>({ prefix: HARDWARE_OUTBOX_PREFIX });
		for (const record of outbox.values()) {
			deadlines.push(Math.min(record.nextAttemptAt, hardwareRelayDeadline(record)));
		}
		if (await this.ctx.storage.get<StartGameIntent>(START_GAME_INTENT_KEY) !== undefined) {
			deadlines.push(Date.now() + START_GAME_RETRY_MS);
		}
		const events = await reconcileGameDeadlines(this.ctx.storage, deadlines, now(), await this.participatingTeamIds());
		for (const event of events) {
			await this.dispatchGameActionEvents(event.sessionId, [createGameActionEventDelivery(event)]);
		}
	}

	async alarm(): Promise<void> {
		try {
			const recovered = await this.withLifecycleLock(async () => {
				const intent = await this.ctx.storage.get<StartGameIntent>(START_GAME_INTENT_KEY);
				return intent === undefined ? null : { action: intent.action, execution: await this.completeStartGameIntent(intent) };
			});
			if (recovered !== null) await this.publishAction(recovered.action, recovered.execution);
		} catch { console.error("Could not recover a pending game start"); }
		for (const socket of this.ctx.getWebSockets()) {
			const attachment = getAttachment(socket);
			if (socket.readyState !== 1 || attachment === null || !helloExpired(attachment)) continue;
			this.sendError(socket, attachment, undefined, "UNAUTHENTICATED", "CLIENT_HELLO timed out.", false);
			safeClose(socket, 1008, "HELLO timeout");
		}
		try { await this.flushHardwareOutbox(); }
		catch {
			console.error("Could not read or update the Hardware event outbox during alarm retry");
			await this.armHardwareOutboxAlarm();
		}
		await this.recoverGameDeadlines();
	}

	private async handleClientHello(
		socket: WebSocket,
		attachment: ConnectionAttachment,
		message: Extract<WebSocketMessage, { type: "CLIENT_HELLO" }>,
	): Promise<void> {
		const { requestId, payload } = message;

		const role = payload.role;
		const reject = (message_: string) => {
			this.sendError(socket, attachment, requestId, "UNAUTHENTICATED", message_, false);
			safeClose(socket, 1008, "Unauthenticated device");
		};
		// A registered AR device must use its own credential, and may join only the session/team
		// D1 assigns to it (docs/qr-session-ar-spec.md 8). Unregistered clients keep the shared
		// test token with the URL assignment (AR integration tests and operator API).
		let registered: Awaited<ReturnType<typeof authenticateArDevice>> | null = null;
		if (role === "AR") {
			try {
				registered = await authenticateArDevice(this.env.game_server_db, payload.clientId, payload.deviceToken);
			} catch {
				console.error("Could not look up the AR device in D1");
				return reject("The AR device cannot be verified right now.");
			}
		}
		let device: DeviceConnection | undefined;
		if (registered !== null && (registered.ok || registered.reason !== "NOT_REGISTERED")) {
			if (!registered.ok) return reject("The device credential is not accepted.");
			const assigned = registered.device;
			if (assigned.assignment === null || assigned.switchId === null || !isId(assigned.switchId)
				|| assigned.assignment.sessionId !== attachment.sessionId || assigned.assignment.teamId !== attachment.requestedTeamId) {
				return reject("The device is not assigned to this session and team.");
			}
			device = { assignmentVersion: assigned.assignmentVersion, switchId: assigned.switchId,
				credentialHash: await arCredentialHash(payload.clientId, payload.deviceToken), connectionId: crypto.randomUUID() };
		} else {
			const expectedToken = role === "AR" ? this.env.AR_DEVICE_TOKEN : this.env.HARDWARE_DEVICE_TOKEN;
			if (!expectedToken || payload.deviceToken !== expectedToken) return reject("The device token is not accepted.");
		}

		const identity: DeviceIdentity = role === "AR" ? {
			role, clientId: payload.clientId, expiresAt: null,
			assignment: attachment.requestedTeamId === null ? null : { sessionId: attachment.sessionId, teamId: attachment.requestedTeamId },
		} : { role, clientId: payload.clientId, expiresAt: null };
		const authenticatedAttachment: ConnectionAttachment = { ...attachment, identity, ...(device === undefined ? {} : { device }) };
		socket.serializeAttachment(authenticatedAttachment);
		// One game socket per registered device. The old socket's close is reported first, so the
		// DeviceManager sees the new connection as a fresh one.
		if (device !== undefined) await this.closeOlderDeviceSockets(socket, payload.clientId);
		await this.initialize(attachment.sessionId);
		const teamId = identityTeamId(identity);
		if (teamId !== null) await this.initializeTeam(teamId);

		const assignedSessionId = identity.role === "AR" ? identity.assignment?.sessionId ?? null : null;
		const assignedTeamId = identityTeamId(identity);
		sendJson(
			socket,
			createEnvelope("CLIENT_HELLO_RESULT", {
				sessionId: assignedSessionId,
				teamId: assignedTeamId,
				requestId,
				payload: {
					accepted: true,
					role,
					clientId: payload.clientId,
					assignedSessionId,
					assignedTeamId,
				},
			}),
		);

		await this.sendStateSync(socket, authenticatedAttachment);
		// HELLO accepted and the first STATE_SYNC sent: the Server's own view of CONNECTED.
		if (device !== undefined) await this.notifyDeviceManager(authenticatedAttachment, "opened");
	}

	private async closeOlderDeviceSockets(current: WebSocket, clientId: string): Promise<void> {
		for (const socket of this.ctx.getWebSockets()) {
			const attachment = getAttachment(socket);
			if (socket === current || attachment?.device === undefined || attachment.identity?.role !== "AR" || attachment.identity.clientId !== clientId) continue;
			safeClose(socket, REPLACED_CONNECTION_CLOSE_CODE, "Replaced by a newer connection");
			await this.notifyDeviceManager(attachment, "closed");
		}
	}

	private deviceNotice(attachment: ConnectionAttachment): GameConnectionNotice | null {
		const identity = attachment.identity;
		if (attachment.device === undefined || identity?.role !== "AR" || identity.assignment === null) return null;
		return {
			clientId: identity.clientId, sessionId: identity.assignment.sessionId, teamId: identity.assignment.teamId,
			assignmentVersion: attachment.device.assignmentVersion, switchId: attachment.device.switchId,
			connectionId: attachment.device.connectionId,
		};
	}

	private async notifyDeviceManager(attachment: ConnectionAttachment, event: "opened" | "closed"): Promise<void> {
		const notice = this.deviceNotice(attachment);
		if (notice === null) return;
		try {
			const manager = deviceManager(this.env);
			if (event === "opened") await manager.gameConnectionOpened(notice);
			else await manager.gameConnectionClosed(notice);
		} catch {
			// The switch progress then shows the device as not connected; the AR reconnects or Staff retries.
			console.error("Could not report the AR game connection to the DeviceManager");
		}
	}

	/**
	 * Called by the DeviceManager (DO RPC) after a switch moved these devices to another session.
	 * D1 no longer admits them here; close their live sockets too (docs/qr-session-ar-spec.md 6.1).
	 */
	async closeDeviceSockets(clientIds: readonly string[]): Promise<void> {
		for (const socket of this.ctx.getWebSockets()) {
			const identity = getAttachment(socket)?.identity;
			if (identity?.role === "AR" && clientIds.includes(identity.clientId)) safeClose(socket, ASSIGNMENT_CHANGED_CLOSE_CODE, "Assignment changed");
		}
	}

	/** A delayed close must not tear down a newer connection by the same device. */
	async closeDeviceAssignments(assignments: readonly { clientId: string; assignmentVersion: number; switchId: string }[]): Promise<void> {
		for (const socket of this.ctx.getWebSockets()) {
			const attachment = getAttachment(socket);
			if (attachment?.identity?.role !== "AR" || attachment.device === undefined) continue;
			const { clientId } = attachment.identity;
			const { assignmentVersion, switchId } = attachment.device;
			if (assignments.some(item => item.clientId === clientId &&
				item.assignmentVersion === assignmentVersion && item.switchId === switchId))
				safeClose(socket, ASSIGNMENT_CHANGED_CLOSE_CODE, "Assignment changed");
		}
	}

	/**
	 * Called by the Worker for POST /api/admin/sessions after D1 has the session: initializes the
	 * session (WAITING / OBSERVATION) and teams A-D. Repeating it changes nothing.
	 */
	async prepareSession(sessionId: string): Promise<GameSessionState> {
		const state = await this.initialize(sessionId);
		for (const teamId of TEAM_IDS) await this.initializeTeam(teamId);
		return state;
	}

	/**
	 * Called by the Worker (DO RPC, not reachable from clients) after a QR join issued a new Access.
	 * The team's previous Access is already revoked in D1; close its live sockets now instead of
	 * letting them run until they disconnect (protocol-design 3.2: one Access per session and team).
	 * The new Access is remembered so that its first connection, and no other, announces the join.
	 */
	async participantAccessRedeemed(teamId: TeamId, currentAccessId: string): Promise<void> {
		await this.ctx.storage.put(pendingParticipantJoinKey(teamId), currentAccessId);
		for (const socket of this.ctx.getWebSockets()) {
			const identity = getAttachment(socket)?.identity;
			if (identity?.role === "PARTICIPANT_WEB" && identity.teamId === teamId && identity.participantAccessId !== currentAccessId) {
				safeClose(socket, REVOKED_ACCESS_CLOSE_CODE, "Participant access was reissued");
			}
		}
	}

	/**
	 * Only the first connection of the Access that a QR just issued: the team's AR hides the used QR
	 * and the Staff switch progress shows the team as joined. A reconnect, or an older Access (the
	 * phone before a handover), does nothing, so it cannot hide a QR issued after it joined.
	 */
	private async announceParticipantJoined(sessionId: string, teamId: TeamId, participantAccessId: string): Promise<void> {
		const key = pendingParticipantJoinKey(teamId);
		if (await this.ctx.storage.get<string>(key) !== participantAccessId) return;
		await this.ctx.storage.delete(key);
		const state = (await this.getState()) ?? initialSessionState(sessionId);
		const joined = createEnvelope("PARTICIPANT_JOINED", { sessionId, teamId, stateVersion: state.stateVersion, payload: {} });
		for (const target of this.ctx.getWebSockets()) {
			const attachment = getAttachment(target);
			if (target.readyState === 1 && attachment !== null && receivesTeamEvent(attachment, sessionId, teamId, ["AR"])) sendJson(target, joined);
		}
		try {
			await deviceManager(this.env).participantJoined(sessionId, teamId);
		} catch {
			// The AR has already hidden the QR; only the Staff view misses the joined state.
			console.error("Could not record the participant join for the AR device switch");
		}
	}

	private closeReplacedParticipantSockets(participantAccessId: string): void {
		for (const socket of this.ctx.getWebSockets()) {
			const identity = getAttachment(socket)?.identity;
			if (identity?.role === "PARTICIPANT_WEB" && identity.participantAccessId === participantAccessId) {
				safeClose(socket, REPLACED_CONNECTION_CLOSE_CODE, "Replaced by a newer connection");
			}
		}
	}

	private async handleParticipantRequest(socket: WebSocket, attachment: ConnectionAttachment, message: ParticipantRequest): Promise<void> {
		// authorizeMessage has already matched role, session and team against the Cookie identity.
		const identity = attachment.identity as ParticipantIdentity;
		const outcome = await handleParticipantRequest({
			storage: this.ctx.storage, db: this.env.game_server_db, identity, sessionId: attachment.sessionId, now,
		}, message);
		// The use case has saved everything before returning; send the result, then the events.
		if (outcome.kind === "error") {
			this.sendError(socket, attachment, message.requestId, outcome.code, outcome.message, outcome.retryable, outcome.details);
		} else {
			sendJson(socket, outcome.message);
			await this.dispatchGameActionEvents(attachment.sessionId, outcome.deliveries);
			// The coordinates that make the last team ready also show every team the stop-wave button.
			await this.recoverGameDeadlines();
		}
		await recordAudit(this.env.game_server_db, attachment.sessionId, outcome.audit, now());
		if (outcome.kind === "result") await this.pushStateSyncToStaff(attachment.sessionId);
	}

	/**
	 * 参加者の回答をStaff Webへ反映する。
	 *
	 * 小謎・中謎・座標の結果は送信元の参加者にだけ返すので、Staff宛てには何も飛ばない。
	 * eventが来なければ取り直しも走らず、Staffの画面は古いまま残る。保存が終わってから
	 * こちらから STATE_SYNC を送る。受け取る側は接続直後と同じ経路で扱い、古い
	 * stateVersion は捨てるので、新しい message を足さずに済む。
	 */
	private async pushStateSyncToStaff(sessionId: string): Promise<void> {
		for (const socket of this.ctx.getWebSockets()) {
			if (socket.readyState !== 1) continue;
			const attachment = getAttachment(socket);
			if (attachment === null) continue;
			if (!receivesSessionEvent(attachment, sessionId, ["STAFF_WEB"])) continue;
			await this.sendStateSync(socket, attachment);
		}
	}

	/**
	 * Staff issues the team's QR join code and the Server shows its join URL on the team's AR
	 * (message-catalog 7.1 / 7.2). The raw code goes only to the AR; Staff gets the expiry.
	 */
	private async handleJoinQrRequest(socket: WebSocket, attachment: ConnectionAttachment, message: StaffRequest): Promise<void> {
		// External D1 / DeviceManager awaits can interleave WebSocket messages. Serialize
		// the lookup, authorization and issue so concurrent Staff tabs cannot mint twice.
		const run = this.joinQrLock.then(async () => {
			if (socket.readyState !== 1 || !await this.connectionActive(socket, attachment)) return;
			await this.issueJoinQr(socket, attachment, message);
		});
		this.joinQrLock = run.catch(() => undefined);
		await run;
	}

	private async issueJoinQr(socket: WebSocket, attachment: ConnectionAttachment, message: StaffRequest): Promise<void> {
		const { teamId } = message.payload;
		const pendingStart = await this.ctx.storage.get<StartGameIntent>(START_GAME_INTENT_KEY);
		if (pendingStart?.action.requestId === message.requestId) {
			this.sendError(socket, attachment, message.requestId, "CONFLICT", "The requestId is reserved by a game start.", false);
			return;
		}
		const fingerprint = await sha256Fingerprint(JSON.stringify([message.type, attachment.sessionId, null, message.payload]));
		const processed = await this.ctx.storage.get<ProcessedJoinQrRequest>(processedRequestKey(message.requestId));
		if (processed !== undefined) {
			if (processed.fingerprint !== fingerprint || processed.requestType !== message.type) {
				this.sendError(socket, attachment, message.requestId, "CONFLICT", "The requestId was already used for a different request.", false);
				return;
			}
			// A resend gets the saved result; no new code is issued and the AR is not told again.
			sendJson(socket, {
				protocolVersion: PROTOCOL_VERSION, type: processed.resultType, requestId: message.requestId,
				sessionId: attachment.sessionId, teamId: null, timestamp: now(),
				stateVersion: processed.stateVersion, payload: processed.resultPayload,
			});
			return;
		}
		const receivesQr = (target: ConnectionAttachment) => receivesTeamEvent(target, attachment.sessionId, teamId, ["AR"]);
		// Read only: a rejected request leaves storage untouched.
		const state = (await this.getState()) ?? initialSessionState(attachment.sessionId);
		if (state.status === "FINISHED") {
			this.sendError(socket, attachment, message.requestId, "INVALID_STATE", "The session has finished.", false);
			return;
		}
		// Without the team's AR nobody can scan the code; do not revoke a QR that may still be on screen.
		const arSockets = this.ctx.getWebSockets().flatMap((target) => {
			const targetAttachment = getAttachment(target);
			return target.readyState === 1 && targetAttachment !== null && receivesQr(targetAttachment) ? [{ target, targetAttachment }] : [];
		});
		if (arSockets.length === 0) {
			this.sendError(socket, attachment, message.requestId, "INVALID_STATE", "The team's AR is not connected.", false);
			return;
		}
		// A registered device gets a QR only after the DeviceManager verified its CONNECTED for the
		// current switch; the issue is recorded there before the QR is sent, so READY can be matched
		// (docs/qr-session-ar-spec.md 6.3). Unregistered test clients keep the plain #34 behaviour.
		const managed = arSockets.flatMap(({ target, targetAttachment }) => {
			const notice = this.deviceNotice(targetAttachment);
			return notice === null ? [] : [{ target, notice }];
		});
		const manager = managed.length > 0 ? deviceManager(this.env) : null;
		if (manager !== null) {
			const authorized = await manager.authorizeQrIssue(managed[0].notice);
			if (!authorized.ok) {
				this.sendError(socket, attachment, message.requestId, "INVALID_STATE", authorized.message, false);
				return;
			}
		}
		const issued = await issueJoinCode(this.env.game_server_db, attachment.sessionId, teamId);
		if (!issued.ok) {
			this.sendError(socket, attachment, message.requestId, "TEAM_NOT_FOUND", "The team is not registered for this session.", false);
			return;
		}
		let delivered = false;
		try {
			if (manager !== null && !(await manager.recordQrIssue(managed[0].notice, { issueRequestId: message.requestId, expiresAt: issued.expiresAt }))) {
				// The device switched away while the code was issued: do not show it on the old assignment.
				this.sendError(socket, attachment, message.requestId, "INVALID_STATE", "The AR assignment changed while the QR was issued.", false);
				return;
			}
			const config = connectionConfig(this.env.APP_ENV, this.env.DEV_ALLOWED_ORIGINS);
			const joinUrl = `${config.webOrigin}/join?code=${encodeURIComponent(issued.joinCode)}`;
			const payload = { ok: true as const, teamId, expiresAt: issued.expiresAt };
			await this.ctx.storage.put(processedRequestKey(message.requestId), {
				requestId: message.requestId, requestType: message.type, fingerprint, resultType: "PARTICIPANT_JOIN_QR_REQUESTED_RESULT",
				resultPayload: payload, stateVersion: state.stateVersion, processedAt: now(),
			} satisfies ProcessedJoinQrRequest);
			sendJson(socket, createEnvelope("PARTICIPANT_JOIN_QR_REQUESTED_RESULT", {
				sessionId: attachment.sessionId, teamId: null, requestId: message.requestId, stateVersion: state.stateVersion, payload,
			}));
			// The raw code is not stored, so a reconnecting AR does not get it again in STATE_SYNC; Staff issues a new one.
			const qr = createEnvelope("PARTICIPANT_JOIN_QR_SET", {
				sessionId: attachment.sessionId, teamId, stateVersion: state.stateVersion,
				payload: { issueRequestId: message.requestId, joinUrl, expiresAt: issued.expiresAt },
			});
			const targets = manager === null ? arSockets.map(({ target }) => target) : [managed[0].target];
			for (const target of targets) {
				const targetAttachment = getAttachment(target);
				if (target.readyState === 1 && targetAttachment !== null && await this.connectionActive(target, targetAttachment)
					&& target.readyState === 1 && sendJson(target, qr)) delivered = true;
			}
		} finally {
			// The issue was recorded before sending so READY can be verified. If sending
			// fails, retain its ID but unlock reissue instead of waiting for its expiry.
			if (manager !== null && !delivered) await manager.recordQrDeliveryFailure(managed[0].notice, message.requestId);
		}
	}

	/**
	 * Staff の代理入力と teamリセット。参加者の回答と同じ受け口の形にしてある。
	 *
	 * 進行状態だけで済む操作（中謎クリア扱いなど）は applyGameAction の経路を通るが、
	 * こちらは D1 の正解照合・観測の保存・監査まで要るので、参加者の回答と同じ
	 * ユースケースの形で扱う。
	 */
	private async handleStaffTeamReset(socket: WebSocket, attachment: ConnectionAttachment, message: StaffTeamResetRequest): Promise<void> {
		const identity = attachment.identity;
		if (identity?.role !== "STAFF_WEB") {
			this.sendError(socket, attachment, message.requestId, "FORBIDDEN", "An authenticated Staff connection is required.", false);
			return;
		}
		const outcome = await handleStaffTeamReset({
			storage: this.ctx.storage, identity, sessionId: attachment.sessionId, now,
		}, message);
		if (outcome.kind === "error") {
			this.sendError(socket, attachment, message.requestId, outcome.code, outcome.message, outcome.retryable, outcome.details);
		} else {
			sendJson(socket, outcome.message);
			await this.dispatchGameActionEvents(attachment.sessionId, outcome.deliveries);
		}
		await recordAudit(this.env.game_server_db, attachment.sessionId, outcome.audit, now());
	}

	private async sendStateSync(socket: WebSocket, attachment: ConnectionAttachment): Promise<void> {
		if (!await this.connectionActive(socket, attachment)) return;
		const identity = attachment.identity;
		if (identity === null || isIdentityExpired(identity)) return;
		await this.recoverGameDeadlines();
		const state = (await this.getState()) ?? (await this.initialize(attachment.sessionId));
		let payload: MessageOf<"STATE_SYNC">["payload"];
		const stopWave = {
			stopWaveEffectStarted: state.stopWaveEffectStartedAt !== undefined,
			stopWaveEffectStartedAt: state.stopWaveEffectStartedAt ?? null,
			stopWaveEffectEndsAt: state.stopWaveEffectEndsAt ?? null,
			gameClearedAt: state.gameClearedAt ?? null,
		};
		const teamId = identityTeamId(identity);
		const teamState = teamId === null ? null : await this.getTeamState(teamId);

		if (identity.role === "HARDWARE") {
			payload = {
				role: "HARDWARE",
				activeEffects: [],
			};
		} else if (identity.role === "PARTICIPANT_WEB") {
			// Everything from the saved state: no fixed false/null for the stop wave, clear or deadline.
			const progress = await readParticipantProgress(this.ctx.storage, identity.teamId);
			payload = {
				role: identity.role, sessionStatus: state.status, phase: state.phase, teamId: identity.teamId,
				wavelength: teamState?.wavelength ?? null, sensitivity: teamState?.sync ?? null,
				interferenceCleared: teamState?.interferenceCleared ?? false,
				finalPuzzleUnlocked: teamState?.finalPuzzleUnlocked ?? false,
				coordinatesRevealed: teamState?.coordinatesRevealed ?? false,
				ready: teamState?.ready ?? false, result: teamState?.result ?? null,
				afterStoryAvailableUntil: await this.afterStoryAvailableUntil(attachment.sessionId),
				stopWaveEffectStarted: state.stopWaveEffectStartedAt !== undefined,
				stopWaveEffectStartedAt: state.stopWaveEffectStartedAt ?? null,
				stopWaveEffectEndsAt: state.stopWaveEffectEndsAt ?? null,
				gameClearedAt: state.gameClearedAt ?? null,
				interferenceStartedAt: interferenceStartedAt(state),
				interferenceEndsAt: state.interferenceEndsAt ?? null,
				observation: progress.observation,
				coordinatesSubmission: progress.coordinatesSubmission,
			};
		} else if (identity.role === "STAFF_WEB") {
			// 参加者が最後に入れた値も一緒に返す。代理入力の前に何が入っているかを見るため
			// （正解は返さない。Staff画面も公開JSから配られる）。
			const teams = await Promise.all(TEAM_IDS.map(async (id) => ({
				state: await this.getTeamState(id),
				progress: await readParticipantProgress(this.ctx.storage, id),
			})));
			payload = {
				role: identity.role, sessionStatus: state.status, phase: state.phase,
				// Mapping the four fixed IDs can produce only 0..4 entries; runtime Schema
				// validation also enforces maxItems before sending the snapshot.
				// The stored field keeps the name `sync` (domain/game-state.ts); the wire field is `sensitivity`.
				teams: teams.filter((team): team is typeof team & { state: TeamState } => team.state !== null)
					.map(({ state: { updatedAt: _, sync, ...team }, progress }) => ({
						...team, sensitivity: sync,
						observation: progress.observation,
						coordinatesSubmission: progress.coordinatesSubmission,
					})) as StaffStateSyncPayload["teams"],
				// QRから入場したチーム。NOVAの自動進行や完了判定が、参加していないチームに
				// 引きずられないようにするための正本（domain/game-actions.ts も同じ値を使う）。
				// teams と同じく、4つの固定IDの部分集合しか作れない。送信前のSchema検証でも
				// maxItems を確認している（生成型は長さごとのタプルになるため型だけ合わせる）。
				participatingTeamIds: (await this.participatingTeamIds()) as StaffStateSyncPayload["participatingTeamIds"],
				finalTransmissionReason: state.finalTransmissionReason ?? null,
				interferenceStartedAt: interferenceStartedAt(state),
				interferenceEndsAt: state.interferenceEndsAt ?? null,
				...stopWave,
			};
		} else if (identity.assignment === null) {
			payload = {
				role: "AR", assigned: false, phase: null, interferenceCleared: null,
				finalPuzzleUnlocked: null, coordinatesRevealed: null,
				stopWaveEffectStarted: null, stopWaveEffectStartedAt: null,
				stopWaveEffectEndsAt: null, gameClearedAt: null,
			};
		} else {
			payload = {
				role: "AR", assigned: true, phase: state.phase,
				interferenceCleared: teamState?.interferenceCleared ?? false,
				finalPuzzleUnlocked: teamState?.finalPuzzleUnlocked ?? false,
				coordinatesRevealed: teamState?.coordinatesRevealed ?? false,
				...stopWave,
			};
		}

		sendJson(
			socket,
			createEnvelope("STATE_SYNC", {
				sessionId: identity.role === "HARDWARE" || (identity.role === "AR" && identity.assignment === null) ? null : attachment.sessionId,
				teamId,
				stateVersion: state.stateVersion,
				payload,
			}),
		);
	}

	/**
	 * The after-story deadline of this session from D1 `game_sessions` (the same value the Participant
	 * Cookie expires at). Read once and kept in DO Storage; the session row does not change.
	 */
	private async afterStoryAvailableUntil(sessionId: string): Promise<string> {
		const cached = await this.ctx.storage.get<string>(AFTER_STORY_KEY);
		if (cached !== undefined) return cached;
		try {
			const fromD1 = await findAfterStoryAvailableUntil(this.env.game_server_db, sessionId);
			if (fromD1 !== null) {
				await this.ctx.storage.put(AFTER_STORY_KEY, fromD1);
				return fromD1;
			}
		} catch {
			console.error("Could not read the after-story deadline from D1; using the default");
		}
		return DEFAULT_AFTER_STORY_AVAILABLE_UNTIL;
	}

	private sendError(
		socket: WebSocket,
		attachment: ConnectionAttachment,
		requestId: string | undefined,
		code: ErrorCode,
		message: string,
		retryable: boolean,
		details?: { field: string },
	): void {
		sendJson(
			socket,
			createEnvelope("ERROR", {
				sessionId: attachment.sessionId,
				teamId: identityTeamId(attachment.identity),
				requestId,
				payload: { code, message, retryable, ...(details === undefined ? {} : { details }) },
			}),
		);
	}

	/** 対象teamのARが認証済みで接続中か。Step指定の送り先が実在することの確認。 */
	private hasConnectedAr(sessionId: string, teamId: TeamId | null): boolean {
		if (teamId === null) return false;
		return this.ctx.getWebSockets().some((socket) => {
			if (socket.readyState !== 1) return false;
			const attachment = getAttachment(socket);
			return attachment !== null && receivesTeamEvent(attachment, sessionId, teamId, ["AR"]);
		});
	}

	private async connectionActive(socket: WebSocket, attachment: ConnectionAttachment): Promise<boolean> {
		const identity = attachment.identity;
		if (identity?.role === "AR") {
			try {
				const valid = attachment.device === undefined
					? await findArDevice(this.env.game_server_db, identity.clientId) === null
					: identity.assignment !== null && await isArConnectionCurrent(
						this.env.game_server_db, identity.clientId, attachment.device.credentialHash,
						identity.assignment.sessionId, identity.assignment.teamId,
						attachment.device.assignmentVersion, attachment.device.switchId,
					);
				if (valid) return true;
			} catch {
				console.error("AR connection could not be revalidated");
			}
			safeClose(socket, ASSIGNMENT_CHANGED_CLOSE_CODE, "AR credential or assignment changed");
			return false;
		}
		if (identity?.role !== "STAFF_WEB") return true;
		try {
			if (await isStaffSessionActive(this.env.game_server_db, identity.staffSessionId)) return true;
		} catch {
			console.error("Staff session could not be revalidated");
		}
		safeClose(socket, 1008, "Staff session is no longer active");
		return false;
	}

	private async dispatchGameActionEvents(sessionId: string, events: readonly GameActionEventDelivery[]): Promise<void> {
		if (events.length === 0) return;
		const receives = (attachment: ConnectionAttachment, event: GameActionEventDelivery) => event.audiences.some((audience) =>
			audience.scope === "session"
				? receivesSessionEvent(attachment, sessionId, audience.roles)
				: receivesTeamEvent(attachment, sessionId, audience.teamId, audience.roles));
		const recipients = this.ctx.getWebSockets().flatMap((socket) => {
			if (socket.readyState !== 1) return [];
			const attachment = getAttachment(socket);
			return attachment !== null && events.some((event) => receives(attachment, event)) ? [{ socket, attachment }] : [];
		});
		// Revalidate all recipients at once, and once per action rather than once per event. Checking them
		// one at a time made each AR wait for the D1 round trips of every socket ahead of it, so devices
		// that should start together received the same event at different times.
		const active = await Promise.all(recipients.map(({ socket, attachment }) => this.connectionActive(socket, attachment)));
		for (const event of events) {
			recipients.forEach(({ socket, attachment }, index) => {
				if (active[index] && receives(attachment, event)) sendJson(socket, event.message);
			});
		}
	}
}

