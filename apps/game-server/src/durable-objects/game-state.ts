import { DurableObject } from "cloudflare:workers";
import { identityTeamId, isIdentityExpired, type DeviceIdentity, type ParticipantIdentity } from "../auth/identity";
import { sha256Hex } from "../auth/tokens";
import { createArGameAction, createStaffGameAction } from "../application/game-action-commands";
import {
	createGameActionEventDelivery, createGameActionResultMessage, type GameActionEventDelivery,
} from "../application/game-action-messages";
import { connectionConfig, WEBSOCKET_PATH } from "../config/connection";
import { isId, isTeamId, TEAM_IDS, type TeamId } from "../domain/ids";
import type { GameAction } from "../domain/game-actions";
import { createInitialTeamState, type GameSessionState, type TeamState } from "../domain/game-state";
import type { RuntimeEnv } from "../env";
import { TRANSPORT_POLICY } from "../config/transport";
import { createEnvelope } from "../protocol/envelope";
import { authorizeMessage } from "../protocol/permissions";
import { parseMessage, PROTOCOL_VERSION, requestIdOf, safeClose, sendJson, type ErrorCode, type WebSocketMessage } from "../protocol/transport";
import type { StaffStateSyncPayload } from "../protocol/generated/messages";
import { issueJoinCode } from "../storage/participant-access";
import { findTeamPuzzleConfig, insertObservation, observationPointExists } from "../storage/puzzle";
import { authenticateArDevice } from "../storage/devices";
import type { GameConnectionNotice } from "./device-manager";
import { deviceManager } from "./device-manager-stub";
import { executeGameAction, prepareIntegrationSession, type GameActionExecution, type IntegrationPreparationExecution } from "../storage/processed-requests";
import {
	getAttachment, helloExpired, INTERNAL_WEB_CONNECTION_HEADER, readWebConnection,
	receivesSessionEvent, receivesTeamEvent, ASSIGNMENT_CHANGED_CLOSE_CODE, REPLACED_CONNECTION_CLOSE_CODE,
	type ConnectionAttachment, type DeviceConnection,
} from "../websocket/connection";

// Current protocol deadline; A-6 will read session metadata through the D1 repository.
const AFTER_STORY_AVAILABLE_UNTIL = "2026-12-31T15:00:00.000Z";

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
type ParticipantRequest = MessageOf<"OBSERVATION_SUBMITTED" | "INTERFERENCE_SETTINGS_SUBMITTED" | "COORDINATES_SUBMITTED">;

/**
 * A Participant request already answered; a resend with the same requestId gets the saved result
 * (database-design 3.3). Game actions keep their own record shape in storage/processed-requests.ts
 * under the same key, so reusing a requestId across the two is a CONFLICT either way.
 */
interface ProcessedRequest {
	requestType: string;
	requestHash: string;
	resultType: string;
	resultPayload: unknown;
	stateVersion: number;
	processedAt: string;
}

type ProcessedRecord = (resultType: string, resultPayload: unknown, stateVersion: number) => ProcessedRequest;

function processedRequestKey(requestId: string): string {
	return `processed_request:${requestId}`;
}

function teamStateKey(teamId: TeamId): string {
	return `team_state:${teamId}`;
}

/** Key order must not change the hash, so objects are serialized with sorted keys. */
function canonicalJson(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	if (typeof value === "object" && value !== null) {
		const entries = Object.keys(value).sort()
			.map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`);
		return `{${entries.join(",")}}`;
	}
	return JSON.stringify(value);
}

type StaffRequest = MessageOf<"PARTICIPANT_JOIN_QR_REQUESTED">;

function requestHash(message: ParticipantRequest | StaffRequest): Promise<string> {
	return sha256Hex(canonicalJson({ type: message.type, sessionId: message.sessionId, teamId: message.teamId, payload: message.payload }));
}

function initialSessionState(sessionId: string): GameSessionState {
	return { sessionId, status: "WAITING", phase: "OBSERVATION", stateVersion: 0, updatedAt: now() };
}

export class GameState extends DurableObject<RuntimeEnv> {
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
		const execution = await executeGameAction(this.ctx.storage, action);
		this.dispatchGameActionEvents(action.sessionId, execution.events.map(createGameActionEventDelivery));
		return execution;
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
			if (message.type === "PARTICIPANT_JOIN_QR_REQUESTED") return await this.handleJoinQrRequest(socket, attachment, message);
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
			if (message.type === "INTERFERENCE_START_REQUESTED") {
				const identity = attachment.identity;
				if (identity?.role !== "STAFF_WEB") {
					this.sendError(socket, attachment, message.requestId, "FORBIDDEN", "An authenticated Staff connection is required.", false);
					return;
				}
				const action = createStaffGameAction(message, identity, attachment.sessionId);
				const execution = await this.applyGameAction(action);
				if (!execution.response.ok) {
					this.sendError(socket, attachment, message.requestId, execution.response.code, "The game action was rejected.", false);
					return;
				}
				const result = createGameActionResultMessage(action, execution.response);
				if (result === null) throw new Error("No RESULT message is defined for INTERFERENCE_START_REQUESTED");
				sendJson(socket, result);
				return;
			}
			// Recognized and authorized, but handlers for other game messages are not implemented yet.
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
		const deadlines = this.ctx.getWebSockets().flatMap((socket) => {
			const attachment = getAttachment(socket);
			return socket.readyState === 1 && attachment?.identity === null ? [attachment.helloDeadline ?? Date.now()] : [];
		});
		if (deadlines.length === 0) return;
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
		await this.scheduleHelloAlarm();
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
				// D1 unavailable (or migration 0003 not applied): a registered device cannot be verified,
				// but the shared-token path keeps working as before.
				console.error("Could not look up the AR device in D1");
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
			device = { assignmentVersion: assigned.assignmentVersion, switchId: assigned.switchId, connectionId: crypto.randomUUID() };
		} else {
			const expectedToken = role === "AR" ? this.env.AR_DEVICE_TOKEN : this.env.HARDWARE_DEVICE_TOKEN;
			if (expectedToken === undefined || payload.deviceToken !== expectedToken) return reject("The device token is not accepted.");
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
	 */
	async closeRevokedParticipantSockets(teamId: TeamId, currentAccessId: string): Promise<void> {
		for (const socket of this.ctx.getWebSockets()) {
			const identity = getAttachment(socket)?.identity;
			if (identity?.role === "PARTICIPANT_WEB" && identity.teamId === teamId && identity.participantAccessId !== currentAccessId) {
				safeClose(socket, REPLACED_CONNECTION_CLOSE_CODE, "Participant access was reissued");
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

	private broadcast(message: WebSocketMessage, receives: (attachment: ConnectionAttachment) => boolean): void {
		for (const socket of this.ctx.getWebSockets()) {
			const attachment = getAttachment(socket);
			// sendJson closes only the failing socket, so one broken peer does not stop the others.
			if (socket.readyState === 1 && attachment !== null && receives(attachment)) sendJson(socket, message);
		}
	}

	/** Reads without writing, so a rejected request leaves storage untouched. */
	private async readState(sessionId: string): Promise<GameSessionState> {
		const state = await this.getState();
		if (state !== null && state.sessionId !== sessionId) throw new Error("Durable Object sessionId does not match the requested session");
		return state ?? initialSessionState(sessionId);
	}

	private async readTeam(teamId: TeamId): Promise<TeamState> {
		return (await this.getTeamState(teamId)) ?? createInitialTeamState(teamId, now());
	}

	private async handleParticipantRequest(socket: WebSocket, attachment: ConnectionAttachment, message: ParticipantRequest): Promise<void> {
		// authorizeMessage has already matched role, session and team against the Cookie identity.
		const identity = attachment.identity as ParticipantIdentity;
		const hash = await requestHash(message);
		const processed = await this.ctx.storage.get<ProcessedRequest>(processedRequestKey(message.requestId));
		if (processed !== undefined) {
			if (processed.requestHash !== hash || processed.requestType !== message.type) {
				this.sendError(socket, attachment, message.requestId, "CONFLICT", "The requestId was already used for a different request.", false);
				return;
			}
			// A resend after a lost result: return the saved result without applying the request again.
			sendJson(socket, {
				protocolVersion: PROTOCOL_VERSION, type: processed.resultType, requestId: message.requestId,
				sessionId: attachment.sessionId, teamId: identity.teamId, timestamp: now(),
				stateVersion: processed.stateVersion, payload: processed.resultPayload,
			});
			return;
		}
		const record: ProcessedRecord = (resultType, resultPayload, stateVersion) => ({
			requestType: message.type, requestHash: hash, resultType, resultPayload, stateVersion, processedAt: now(),
		});
		if (message.type === "OBSERVATION_SUBMITTED") return this.handleObservation(socket, attachment, identity, message, record);
		if (message.type === "INTERFERENCE_SETTINGS_SUBMITTED") return this.handleInterferenceSettings(socket, attachment, identity, message, record);
		return this.handleCoordinates(socket, attachment, identity, message, record);
	}

	/**
	 * Staff issues the team's QR join code and the Server shows its join URL on the team's AR
	 * (message-catalog 7.1 / 7.2). The raw code goes only to the AR; Staff gets the expiry.
	 */
	private async handleJoinQrRequest(socket: WebSocket, attachment: ConnectionAttachment, message: StaffRequest): Promise<void> {
		const { teamId } = message.payload;
		const hash = await requestHash(message);
		const processed = await this.ctx.storage.get<ProcessedRequest>(processedRequestKey(message.requestId));
		if (processed !== undefined) {
			if (processed.requestHash !== hash || processed.requestType !== message.type) {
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
		const state = await this.readState(attachment.sessionId);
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
		if (manager !== null && !(await manager.recordQrIssue(managed[0].notice, { issueRequestId: message.requestId, expiresAt: issued.expiresAt }))) {
			// The device switched away while the code was issued: do not show it on the old assignment.
			this.sendError(socket, attachment, message.requestId, "INVALID_STATE", "The AR assignment changed while the QR was issued.", false);
			return;
		}
		const config = connectionConfig(this.env.APP_ENV, this.env.DEV_ALLOWED_ORIGINS);
		const joinUrl = `${config.webOrigin}/join?code=${encodeURIComponent(issued.joinCode)}`;
		const payload = { ok: true as const, teamId, expiresAt: issued.expiresAt };
		await this.ctx.storage.put(processedRequestKey(message.requestId), {
			requestType: message.type, requestHash: hash, resultType: "PARTICIPANT_JOIN_QR_REQUESTED_RESULT",
			resultPayload: payload, stateVersion: state.stateVersion, processedAt: now(),
		} satisfies ProcessedRequest);
		sendJson(socket, createEnvelope("PARTICIPANT_JOIN_QR_REQUESTED_RESULT", {
			sessionId: attachment.sessionId, teamId: null, requestId: message.requestId, stateVersion: state.stateVersion, payload,
		}));
		// The raw code is not stored, so a reconnecting AR does not get it again in STATE_SYNC; Staff issues a new one.
		const qr = createEnvelope("PARTICIPANT_JOIN_QR_SET", {
			sessionId: attachment.sessionId, teamId, stateVersion: state.stateVersion,
			payload: { issueRequestId: message.requestId, joinUrl, expiresAt: issued.expiresAt },
		});
		if (manager === null) this.broadcast(qr, receivesQr);
		else if (managed[0].target.readyState === 1) sendJson(managed[0].target, qr);
	}

	private async handleObservation(
		socket: WebSocket,
		attachment: ConnectionAttachment,
		identity: ParticipantIdentity,
		message: MessageOf<"OBSERVATION_SUBMITTED">,
		record: ProcessedRecord,
	): Promise<void> {
		const state = await this.readState(attachment.sessionId);
		if (state.status !== "ACTIVE" || state.phase !== "OBSERVATION") {
			this.sendError(socket, attachment, message.requestId, "INVALID_STATE", "Observations are accepted only during OBSERVATION.", false);
			return;
		}
		const db = this.env.game_server_db;
		if (!(await observationPointExists(db, message.payload.pointId))) {
			this.sendError(socket, attachment, message.requestId, "INVALID_MESSAGE", "Unknown observation point.", false, { field: "pointId" });
			return;
		}
		const config = await findTeamPuzzleConfig(db, attachment.sessionId, identity.teamId);
		if (config === null || config.observationYaw === null) {
			console.error("Small puzzle answer is missing for the connected team");
			this.sendError(socket, attachment, message.requestId, "INTERNAL_ERROR", "The team puzzle is not configured.", false);
			return;
		}
		// D1 is the record of Observations; the request succeeds only after the INSERT (database-design 6.2).
		// Every answer is kept as history, right or wrong.
		const saved = await insertObservation(db, attachment.sessionId, message.requestId, {
			observationId: crypto.randomUUID(), teamId: identity.teamId, ...message.payload, submittedAt: now(),
		});
		// The small puzzle: only whether the yaw matches is returned, never the answer (message-catalog 3.1).
		const correct = saved.yaw === config.observationYaw;
		const payload = { ok: true as const, observationId: saved.observationId, submittedAt: saved.submittedAt, correct };
		await this.ctx.storage.put(processedRequestKey(message.requestId), record("OBSERVATION_SUBMITTED_RESULT", payload, state.stateVersion));
		sendJson(socket, createEnvelope("OBSERVATION_SUBMITTED_RESULT", {
			sessionId: attachment.sessionId, teamId: identity.teamId, requestId: message.requestId,
			stateVersion: state.stateVersion, payload,
		}));
		// Other teams build on the shared Observations, so a wrong angle is not shared (message-catalog 3.2).
		if (!correct) return;
		this.broadcast(createEnvelope("OBSERVATION_RECORDED", {
			sessionId: attachment.sessionId, teamId: saved.teamId, stateVersion: state.stateVersion, payload: { ...saved },
		}), (target) => receivesSessionEvent(target, attachment.sessionId, ["PARTICIPANT_WEB"]));
	}

	/**
	 * Reads the session and team, checks `accepts`, then loads the team's answers from D1 and
	 * checks again: other requests can run while the D1 query is in flight.
	 */
	private async loadForAnswer(
		socket: WebSocket,
		attachment: ConnectionAttachment,
		identity: ParticipantIdentity,
		requestId: string,
		accepts: (state: GameSessionState, team: TeamState) => boolean,
	) {
		const read = async () => {
			const state = await this.readState(attachment.sessionId);
			const team = await this.readTeam(identity.teamId);
			return accepts(state, team) ? { state, team } : null;
		};
		const rejectState = () => {
			this.sendError(socket, attachment, requestId, "INVALID_STATE", "This answer is not accepted now.", false);
			return null;
		};
		if ((await read()) === null) return rejectState();
		const config = await findTeamPuzzleConfig(this.env.game_server_db, attachment.sessionId, identity.teamId);
		if (config === null) {
			// A setup problem on the Server, not the participant's registration (TEAM_NOT_FOUND would read
			// as "registration not found" on the Web). Retrying does not help until staff register the config.
			console.error("Team puzzle config is missing for the connected team");
			this.sendError(socket, attachment, requestId, "INTERNAL_ERROR", "The team puzzle is not configured.", false);
			return null;
		}
		const current = await read();
		return current === null ? rejectState() : { ...current, config };
	}

	private async handleInterferenceSettings(
		socket: WebSocket,
		attachment: ConnectionAttachment,
		identity: ParticipantIdentity,
		message: MessageOf<"INTERFERENCE_SETTINGS_SUBMITTED">,
		record: ProcessedRecord,
	): Promise<void> {
		// Once both answers are correct the inputs are locked (message-catalog 4.2).
		const loaded = await this.loadForAnswer(socket, attachment, identity, message.requestId,
			(state, team) => state.status === "ACTIVE" && state.phase === "INTERFERENCE" && !team.interferenceCleared);
		if (loaded === null) return;
		const { wavelength, sensitivity } = message.payload;
		const cleared = wavelength === loaded.config.wavelength && sensitivity === loaded.config.sensitivity;
		const updatedAt = now();
		const state = { ...loaded.state, stateVersion: loaded.state.stateVersion + 1, updatedAt };
		// The stored field is named `sync` (domain/game-state.ts).
		const team: TeamState = { ...loaded.team, wavelength, sync: sensitivity, interferenceCleared: cleared, updatedAt };
		const payload = { ok: true as const, wavelength, sensitivity, interferenceCleared: cleared };
		// A multi-key put is atomic: state, team and the processed request are saved together.
		await this.ctx.storage.put({
			game_session_state: state,
			[teamStateKey(identity.teamId)]: team,
			[processedRequestKey(message.requestId)]: record("INTERFERENCE_SETTINGS_SUBMITTED_RESULT", payload, state.stateVersion),
		});
		sendJson(socket, createEnvelope("INTERFERENCE_SETTINGS_SUBMITTED_RESULT", {
			sessionId: attachment.sessionId, teamId: identity.teamId, requestId: message.requestId,
			stateVersion: state.stateVersion, payload,
		}));
		if (!cleared) return;
		// The team's AR removes the noise and then reports INTERFERENCE_REMOVAL_PRESENTED (message-catalog 4.3).
		this.broadcast(createEnvelope("INTERFERENCE_CLEARED", {
			sessionId: attachment.sessionId, teamId: identity.teamId, stateVersion: state.stateVersion, payload: { cleared: true },
		}), (target) => receivesTeamEvent(target, attachment.sessionId, identity.teamId, ["AR"]));
	}

	private async handleCoordinates(
		socket: WebSocket,
		attachment: ConnectionAttachment,
		identity: ParticipantIdentity,
		message: MessageOf<"COORDINATES_SUBMITTED">,
		record: ProcessedRecord,
	): Promise<void> {
		const loaded = await this.loadForAnswer(socket, attachment, identity, message.requestId,
			(state, team) => state.phase !== "FINISHED" && team.coordinatesRevealed && !team.ready);
		if (loaded === null) return;
		if (loaded.config.coordinateFormat !== "degrees") {
			this.sendError(socket, attachment, message.requestId, "INVALID_STATE", "Coordinate settings need to be updated by staff.", false, { field: "coordinateFormat" });
			return;
		}
		const { ra, dec } = message.payload.coordinates;
		const raCorrect = ra === loaded.config.ra;
		const decCorrect = dec === loaded.config.dec;
		const correct = raCorrect && decCorrect;
		// The answer itself is never returned; only which side matched (message-catalog 5.5).
		const payload = { correct, raCorrect, decCorrect };
		const updatedAt = now();
		const state = correct ? { ...loaded.state, stateVersion: loaded.state.stateVersion + 1, updatedAt } : loaded.state;
		const processed = record("COORDINATES_SUBMITTED_RESULT", payload, state.stateVersion);
		if (correct) {
			await this.ctx.storage.put({
				game_session_state: state,
				[teamStateKey(identity.teamId)]: { ...loaded.team, ready: true, updatedAt } satisfies TeamState,
				[processedRequestKey(message.requestId)]: processed,
			});
		} else {
			await this.ctx.storage.put(processedRequestKey(message.requestId), processed);
		}
		sendJson(socket, createEnvelope("COORDINATES_SUBMITTED_RESULT", {
			sessionId: attachment.sessionId, teamId: identity.teamId, requestId: message.requestId,
			stateVersion: state.stateVersion, payload,
		}));
		if (!correct) return;
		this.broadcast(createEnvelope("TEAM_READY", {
			sessionId: attachment.sessionId, teamId: identity.teamId, stateVersion: state.stateVersion, payload: { ready: true },
		}), (target) => receivesTeamEvent(target, attachment.sessionId, identity.teamId, ["PARTICIPANT_WEB"])
			|| receivesSessionEvent(target, attachment.sessionId, ["STAFF_WEB"]));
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
			payload = {
				role: identity.role, sessionStatus: state.status, phase: state.phase, teamId: identity.teamId,
				wavelength: teamState?.wavelength ?? null, sensitivity: teamState?.sync ?? null,
				interferenceCleared: teamState?.interferenceCleared ?? false,
				finalPuzzleUnlocked: teamState?.finalPuzzleUnlocked ?? false,
				coordinatesRevealed: teamState?.coordinatesRevealed ?? false,
				ready: teamState?.ready ?? false, result: teamState?.result ?? null,
				afterStoryAvailableUntil: AFTER_STORY_AVAILABLE_UNTIL, ...stopWave,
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

	private dispatchGameActionEvents(sessionId: string, events: readonly GameActionEventDelivery[]): void {
		if (events.length === 0) return;
		for (const socket of this.ctx.getWebSockets()) {
			if (socket.readyState !== 1) continue;
			const attachment = getAttachment(socket);
			if (attachment === null) continue;
			for (const event of events) {
				const shouldReceive = event.audiences.some((audience) => audience.scope === "session"
					? receivesSessionEvent(attachment, sessionId, audience.roles)
					: receivesTeamEvent(attachment, sessionId, audience.teamId, audience.roles));
				if (shouldReceive) sendJson(socket, event.message);
			}
		}
	}
}

