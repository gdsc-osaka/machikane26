import { DurableObject } from "cloudflare:workers";
import { identityTeamId, isIdentityExpired, type DeviceIdentity } from "../auth/identity";
import { WEBSOCKET_PATH } from "../config/connection";
import { isId, isTeamId, type TeamId } from "../domain/ids";
import type { RuntimeEnv } from "../env";
import { TRANSPORT_POLICY } from "../config/transport";
import { authorizeMessage } from "../protocol/permissions";
import { parseMessage, requestIdOf, safeClose, sendJson, PROTOCOL_VERSION, type ErrorCode, type WebSocketMessage } from "../protocol/transport";
import type { ParticipantStateSyncPayload, StaffStateSyncPayload } from "../protocol/generated/messages";
import {
	getAttachment, helloExpired, INTERNAL_WEB_CONNECTION_HEADER, readWebConnection, receivesSessionEvent,
	type ConnectionAttachment,
} from "../websocket/connection";

// Current protocol deadline; A-6 will read session metadata through the D1 repository.
const AFTER_STORY_AVAILABLE_UNTIL = "2026-12-31T15:00:00.000Z";

type GameStatus = ParticipantStateSyncPayload["sessionStatus"];
type GamePhase = ParticipantStateSyncPayload["phase"];

interface GameSessionState {
	sessionId: string;
	status: GameStatus;
	phase: GamePhase;
	stateVersion: number;
	updatedAt: string;
}

interface TeamState {
	teamId: TeamId;
	wavelength: string | null;
	sync: string | null;
	interferenceCleared: boolean;
	finalPuzzleUnlocked: boolean;
	coordinatesRevealed: boolean;
	ready: boolean;
	result: ParticipantStateSyncPayload["result"];
	updatedAt: string;
}

interface ProcessedRequest {
	requestId: string;
	requestType: string;
	requestHash: string;
	resultType: string;
	resultPayload: unknown;
	stateVersion: number;
	processedAt: string;
}

type TestSignalResult =
	| { ok: true; state: GameSessionState }
	| { ok: false; code: "INVALID_STATE"; message: string };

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

function createEnvelope<T extends WebSocketMessage["type"]>(
	type: T,
	options: Omit<MessageOf<T>, "protocolVersion" | "type" | "timestamp">,
): MessageOf<T> {
	return {
		protocolVersion: PROTOCOL_VERSION,
		type,
		timestamp: now(),
		...options,
	} as MessageOf<T>;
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

		const state: GameSessionState = {
			sessionId,
			status: "WAITING",
			phase: "OBSERVATION",
			stateVersion: 0,
			updatedAt: now(),
		};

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

		const teamState: TeamState = {
			teamId,
			wavelength: null,
			sync: null,
			interferenceCleared: false,
			finalPuzzleUnlocked: false,
			coordinatesRevealed: false,
			ready: false,
			result: null,
			updatedAt: now(),
		};

		await this.ctx.storage.put(key, teamState);
		return teamState;
	}

	async getTeamState(teamId: TeamId): Promise<TeamState | null> {
		return (await this.ctx.storage.get<TeamState>(`team_state:${teamId}`)) ?? null;
	}

	async getProcessedRequest(requestId: string): Promise<ProcessedRequest | null> {
		return (await this.ctx.storage.get<ProcessedRequest>(`processed_request:${requestId}`)) ?? null;
	}

	async saveProcessedRequest(request: ProcessedRequest): Promise<void> {
		await this.ctx.storage.put(`processed_request:${request.requestId}`, request);
	}

	/** Test-only trigger. Production requires the Staff WebSocket request handler. */
	async triggerInterferenceTest(sessionId: string): Promise<TestSignalResult> {
		const current = await this.initialize(sessionId);

		if (current.phase === "FINISHED") {
			return {
				ok: false,
				code: "INVALID_STATE",
				message: "Finished sessions cannot start interference.",
			};
		}

		if (current.phase === "INTERFERENCE") {
			return {
				ok: false,
				code: "INVALID_STATE",
				message: "Interference has already started for this session.",
			};
		}

		const state: GameSessionState = {
			...current,
			status: "ACTIVE",
			phase: "INTERFERENCE",
			stateVersion: current.stateVersion + 1,
			updatedAt: now(),
		};

		await this.ctx.storage.put("game_session_state", state);

		const event = createEnvelope("INTERFERENCE_STARTED", {
			sessionId,
			teamId: null,
			stateVersion: state.stateVersion,
			payload: { phase: "INTERFERENCE" },
		});

		for (const socket of this.ctx.getWebSockets()) {
			const attachment = getAttachment(socket);
			if (attachment === null || !receivesSessionEvent(attachment, sessionId, ["PARTICIPANT_WEB", "STAFF_WEB", "AR", "HARDWARE"])) continue;
			sendJson(socket, event);
		}

		return { ok: true, state };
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

		if (request.method === "GET" && url.pathname === "/state") {
			return Response.json(await this.getState());
		}

		if (request.method === "POST" && url.pathname === "/internal/test/interference/start") {
			const sessionId = url.searchParams.get("sessionId");
			if (!isSessionId(sessionId)) {
				return Response.json({ error: "A valid sessionId query parameter is required." }, { status: 400 });
			}

			const result = await this.triggerInterferenceTest(sessionId);
			return Response.json(result, { status: result.ok ? 200 : 409 });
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
			// Recognized and authorized, but game handlers belong to A-7 / Web BE.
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
				wavelength: teamState?.wavelength ?? null, sync: teamState?.sync ?? null,
				interferenceCleared: teamState?.interferenceCleared ?? false,
				finalPuzzleUnlocked: teamState?.finalPuzzleUnlocked ?? false,
				coordinatesRevealed: teamState?.coordinatesRevealed ?? false,
				ready: teamState?.ready ?? false, result: teamState?.result ?? null,
				afterStoryAvailableUntil: AFTER_STORY_AVAILABLE_UNTIL, ...stopWave,
			};
		} else if (identity.role === "STAFF_WEB") {
			const teams = await Promise.all((["A", "B", "C", "D"] as const).map((id) => this.getTeamState(id)));
			payload = {
				role: identity.role, sessionStatus: state.status, phase: state.phase,
				// Mapping the four fixed IDs can produce only 0..4 entries; runtime Schema
				// validation also enforces maxItems before sending the snapshot.
				teams: teams.filter((team): team is TeamState => team !== null).map(({ updatedAt: _, ...team }) => team) as StaffStateSyncPayload["teams"],
				...stopWave,
			};
		} else if (identity.assignment === null) {
			payload = {
				role: "AR", assigned: false, phase: null, interferenceCleared: null,
				finalPuzzleUnlocked: null, coordinatesRevealed: null, revealedCoordinates: null,
				stopWaveEffectStarted: null, stopWaveEffectStartedAt: null,
				stopWaveEffectEndsAt: null, gameClearedAt: null,
			};
		} else {
			payload = {
				role: "AR", assigned: true, phase: state.phase,
				interferenceCleared: teamState?.interferenceCleared ?? false,
				finalPuzzleUnlocked: teamState?.finalPuzzleUnlocked ?? false,
				coordinatesRevealed: teamState?.coordinatesRevealed ?? false,
				revealedCoordinates: null, ...stopWave,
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
	): void {
		sendJson(
			socket,
			createEnvelope("ERROR", {
				sessionId: attachment.sessionId,
				teamId: identityTeamId(attachment.identity),
				requestId,
				payload: { code, message, retryable },
			}),
		);
	}
}

