import { DurableObject } from "cloudflare:workers";
import { identityTeamId, isIdentityExpired, type DeviceIdentity, type ParticipantIdentity } from "../auth/identity";
import { createArGameAction, createStaffGameAction } from "../application/game-action-commands";
import { createGameActionAuditEntries } from "../application/game-action-audit";
import {
	createGameActionEventDelivery, createGameActionResultMessage, type GameActionEventDelivery,
} from "../application/game-action-messages";
import { HARDWARE_HUB_INSTANCE_NAME, WEBSOCKET_PATH } from "../config/connection";
import { isId, isTeamId, TEAM_IDS, type TeamId } from "../domain/ids";
import type { GameAction } from "../domain/game-actions";
import { createInitialTeamState, type GameSessionState, type TeamState } from "../domain/game-state";
import type { RuntimeEnv } from "../env";
import { TRANSPORT_POLICY } from "../config/transport";
import { createEnvelope } from "../protocol/envelope";
import { authorizeMessage } from "../protocol/permissions";
import { parseMessage, requestIdOf, safeClose, sendJson, type ErrorCode, type WebSocketMessage } from "../protocol/transport";
import type { StaffStateSyncPayload } from "../protocol/generated/messages";
import { handleParticipantRequest, type ParticipantRequest } from "../application/participant-requests";
import { recordAudit } from "../storage/audit-log";
import { readParticipantProgress } from "../storage/participant-requests";
import { findAfterStoryAvailableUntil } from "../storage/game-sessions";
import { INTERFERENCE_DURATION_MS } from "../config/game";
import { executeGameAction, prepareIntegrationSession, type GameActionExecution, type IntegrationPreparationExecution } from "../storage/processed-requests";
import {
	HARDWARE_OUTBOX_PREFIX, HARDWARE_RELAY_MAX_AGE_MS, HARDWARE_RELAY_RETRY_INTERVAL_MS,
	type HardwareOutboxRecord,
} from "../storage/hardware-outbox";
import type { RelayHardwareEventRequest } from "./hardware-hub-routing";
import type { HardwareHub } from "./hardware-hub";
import {
	getAttachment, helloExpired, INTERNAL_WEB_CONNECTION_HEADER, readWebConnection,
	receivesSessionEvent, receivesTeamEvent, REPLACED_CONNECTION_CLOSE_CODE, REVOKED_ACCESS_CLOSE_CODE,
	type ConnectionAttachment,
} from "../websocket/connection";

// Current protocol deadline; A-6 will read session metadata through the D1 repository.
/** Used only when D1 has no row for the session (test sessions) or cannot be read (protocol default). */
const DEFAULT_AFTER_STORY_AVAILABLE_UNTIL = "2026-12-31T15:00:00.000Z";
const AFTER_STORY_KEY = "after_story_available_until";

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
function initialSessionState(sessionId: string): GameSessionState {
	return { sessionId, status: "WAITING", phase: "OBSERVATION", stateVersion: 0, updatedAt: now() };
}

export class GameState extends DurableObject<RuntimeEnv> {
	private hardwareOutboxFlush: Promise<void> = Promise.resolve();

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
		const execution = await this.executeAction(action);
		await this.publishAction(action, execution);
		return execution;
	}

	private async executeAction(action: GameAction): Promise<GameActionExecution> {
		const mayEnqueueHardwareEvent = action.kind === "startInterference"
			|| action.kind === "interferenceRemovalPresented" || action.kind === "forceClearInterference";
		// Arm the retry before committing the event outbox so a crash after the transaction cannot strand it.
		if (mayEnqueueHardwareEvent) await this.armHardwareOutboxAlarm();
		const execution = await executeGameAction(this.ctx.storage, action, now(), () => ({
			targetArConnected: action.kind === "setFinalPuzzleStep" && this.hasConnectedAr(action.sessionId, action.teamId),
		}));
		const started = execution.events.find((event) => event.kind === "interferenceStarted");
		if (started !== undefined) await this.fixInterferenceDeadline(started.occurredAt);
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
		this.dispatchGameActionEvents(action.sessionId, execution.events.map(createGameActionEventDelivery));
		// Game progress is already committed. A transient Hub failure must never reject that game action.
		try { await this.flushHardwareOutbox(true); }
		catch { console.error("Could not read or update the Hardware event outbox"); }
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
			if (Date.now() - Date.parse(record.createdAt) > HARDWARE_RELAY_MAX_AGE_MS) {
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
	 * later start never moves it (Participant STATE_SYNC `interferenceEndsAt`).
	 */
	private async fixInterferenceDeadline(startedAt: string): Promise<void> {
		await this.ctx.storage.transaction(async (transaction) => {
			const session = await transaction.get<GameSessionState>("game_session_state");
			if (session === undefined || session.interferenceEndsAt !== undefined) return;
			const interferenceEndsAt = new Date(Date.parse(startedAt) + INTERFERENCE_DURATION_MS).toISOString();
			await transaction.put("game_session_state", { ...session, interferenceEndsAt });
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
			if (webConnection === null) await this.scheduleHelloAlarm();
			if (webConnection !== null) await this.sendStateSync(server, getAttachment(server)!);

			return new Response(null, { status: 101, webSocket: client });
		}

		return new Response("Not found", { status: 404 });
	}

	async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): Promise<void> {
		if (socket.readyState !== 1) return;
		const attachment = getAttachment(socket);
		if (attachment === null) { safeClose(socket, 1008, "Invalid connection"); return; }
		if (helloExpired(attachment)) {
			this.sendError(socket, attachment, undefined, "UNAUTHENTICATED", "CLIENT_HELLO timed out.", false);
			safeClose(socket, 1008, "HELLO timeout");
			return;
		}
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
			if (message.type === "OBSERVATION_SUBMITTED" || message.type === "INTERFERENCE_SETTINGS_SUBMITTED"
				|| message.type === "COORDINATES_SUBMITTED") {
				return await this.handleParticipantRequest(socket, attachment, message);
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
			if (message.type === "INTERFERENCE_START_REQUESTED"
				|| message.type === "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED"
				|| message.type === "TEAM_READY_OVERRIDE_REQUESTED"
				|| message.type === "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED") {
				const identity = attachment.identity;
				if (identity?.role !== "STAFF_WEB") {
					this.sendError(socket, attachment, message.requestId, "FORBIDDEN", "An authenticated Staff connection is required.", false);
					return;
				}
				const action = createStaffGameAction(message, identity, attachment.sessionId);
				// Replay lookup precedes the live AR check. A saved success still succeeds offline.
				const execution = await this.executeAction(action);
				if (!execution.response.ok) {
					this.sendError(socket, attachment, message.requestId, execution.response.code, "The game action was rejected.", false);
				} else {
					const result = createGameActionResultMessage(action, execution.response);
					if (result === null) throw new Error(`No RESULT message is defined for ${message.type}`);
					sendJson(socket, result);
				}
				await this.publishAction(action, execution);
				return;
			}
			// Recognized and authorized, but handlers for other game messages are not implemented yet.
			this.sendError(socket, attachment, requestIdOf(message), "INVALID_STATE", "This operation is not available yet.", false);
		} catch {
			this.sendError(socket, attachment, requestIdOf(message), "INTERNAL_ERROR", "Request processing failed.", true);
			safeClose(socket, 1011, "Request processing failed");
		}
	}

	webSocketClose(socket: WebSocket, code: number): void { safeClose(socket, code, ""); }
	webSocketError(socket: WebSocket): void { safeClose(socket, 1011, "WebSocket error"); }

	private async scheduleHelloAlarm(): Promise<void> {
		const deadlines = this.ctx.getWebSockets().flatMap((socket) => {
			const attachment = getAttachment(socket);
			return socket.readyState === 1 && attachment?.identity === null ? [attachment.helloDeadline ?? Date.now()] : [];
		});
		const outbox = await this.ctx.storage.list<HardwareOutboxRecord>({ prefix: HARDWARE_OUTBOX_PREFIX });
		for (const record of outbox.values()) {
			if (Date.now() - Date.parse(record.createdAt) <= HARDWARE_RELAY_MAX_AGE_MS) deadlines.push(record.nextAttemptAt);
		}
		if (deadlines.length === 0) {
			await this.ctx.storage.deleteAlarm();
			return;
		}
		const next = Math.min(...deadlines);
		const existing = await this.ctx.storage.getAlarm();
		if (existing === null || next < existing) await this.ctx.storage.setAlarm(next);
	}

	async alarm(): Promise<void> {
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
		await this.scheduleHelloAlarm();
	}

	private async handleClientHello(
		socket: WebSocket,
		attachment: ConnectionAttachment,
		message: Extract<WebSocketMessage, { type: "CLIENT_HELLO" }>,
	): Promise<void> {
		const { requestId, payload } = message;

		const role = payload.role;
		const expectedToken = role === "AR" ? this.env.AR_DEVICE_TOKEN : this.env.HARDWARE_DEVICE_TOKEN;
		if (expectedToken === undefined || payload.deviceToken !== expectedToken) {
			this.sendError(socket, attachment, requestId, "UNAUTHENTICATED", "The device token is not accepted.", false);
			safeClose(socket, 1008, "Unauthenticated device");
			return;
		}

		const identity: DeviceIdentity = role === "AR" ? {
			role, clientId: payload.clientId, expiresAt: null,
			assignment: attachment.requestedTeamId === null ? null : { sessionId: attachment.sessionId, teamId: attachment.requestedTeamId },
		} : { role, clientId: payload.clientId, expiresAt: null };
		const authenticatedAttachment: ConnectionAttachment = { ...attachment, identity };
		socket.serializeAttachment(authenticatedAttachment);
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
	}

	/**
	 * Called by the Worker (DO RPC, not reachable from clients) after a QR join issued a new Access.
	 * The team's previous Access is already revoked in D1; close its live sockets now instead of
	 * letting them run until they disconnect (protocol-design 3.2: one Access per session and team).
	 */
	async closeRevokedParticipantSockets(teamId: TeamId, currentAccessId: string): Promise<void> {
		for (const socket of this.ctx.getWebSockets()) {
			const identity = getAttachment(socket)?.identity;
			if (identity?.role === "PARTICIPANT_WEB" && identity.teamId === teamId && identity.participantAccessId !== currentAccessId) {
				safeClose(socket, REVOKED_ACCESS_CLOSE_CODE, "Participant access was reissued");
			}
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
			this.dispatchGameActionEvents(attachment.sessionId, outcome.deliveries);
		}
		await recordAudit(this.env.game_server_db, attachment.sessionId, outcome.audit, now());
	}

	private async sendStateSync(socket: WebSocket, attachment: ConnectionAttachment): Promise<void> {
		const identity = attachment.identity;
		if (identity === null || isIdentityExpired(identity)) return;
		const state = (await this.getState()) ?? (await this.initialize(attachment.sessionId));
		let payload: MessageOf<"STATE_SYNC">["payload"];
		const stopWave = {
			stopWaveEffectStarted: false as const, stopWaveEffectStartedAt: null,
			stopWaveEffectEndsAt: null, gameClearedAt: null,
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
				interferenceEndsAt: state.interferenceEndsAt ?? null,
				observation: progress.observation,
				coordinatesSubmission: progress.coordinatesSubmission,
			};
		} else if (identity.role === "STAFF_WEB") {
			const teams = await Promise.all(TEAM_IDS.map((id) => this.getTeamState(id)));
			payload = {
				role: identity.role, sessionStatus: state.status, phase: state.phase,
				// Mapping the four fixed IDs can produce only 0..4 entries; runtime Schema
				// validation also enforces maxItems before sending the snapshot.
				// The stored field keeps the name `sync` (domain/game-state.ts); the wire field is `sensitivity`.
				teams: teams.filter((team): team is TeamState => team !== null)
					.map(({ updatedAt: _, sync, ...team }) => ({ ...team, sensitivity: sync })) as StaffStateSyncPayload["teams"],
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

	private dispatchGameActionEvents(sessionId: string, events: readonly GameActionEventDelivery[]): void {
		if (events.length === 0) return;
		for (const event of events) {
			for (const socket of this.ctx.getWebSockets()) {
				if (socket.readyState !== 1) continue;
				const attachment = getAttachment(socket);
				if (attachment === null) continue;
				const shouldReceive = event.audiences.some((audience) => audience.scope === "session"
					? receivesSessionEvent(attachment, sessionId, audience.roles)
					: receivesTeamEvent(attachment, sessionId, audience.teamId, audience.roles));
				if (shouldReceive) sendJson(socket, event.message);
			}
		}
	}
}

