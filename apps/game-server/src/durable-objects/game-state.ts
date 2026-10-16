import { DurableObject } from "cloudflare:workers";
import { identityTeamId, isIdentityExpired, type DeviceIdentity } from "../auth/identity";
import { WEBSOCKET_PATH } from "../config/connection";
import { isId, isTeamId, type TeamId } from "../domain/ids";
import type { RuntimeEnv } from "../env";
import {
	getAttachment, INTERNAL_WEB_CONNECTION_HEADER, readWebConnection, receivesSessionEvent,
	type ConnectionAttachment,
} from "../websocket/connection";

const PROTOCOL_VERSION = "0.1" as const;
// Current protocol deadline; A-6 will read session metadata through the D1 repository.
const AFTER_STORY_AVAILABLE_UNTIL = "2026-12-31T15:00:00.000Z";

type GameStatus = "WAITING" | "ACTIVE" | "FINISHED";
type DeviceRole = "AR" | "HARDWARE";
type GamePhase =
	| "OBSERVATION"
	| "ANALYSIS"
	| "INTERFERENCE"
	| "FINAL_TRANSMISSION"
	| "FINISHED";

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
	result: "CLEARED" | "NOT_CLEARED" | null;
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

interface IncomingMessage {
	protocolVersion?: unknown;
	type?: unknown;
	requestId?: unknown;
	sessionId?: unknown;
	teamId?: unknown;
	payload?: unknown;
}

type TestSignalResult =
	| { ok: true; state: GameSessionState }
	| { ok: false; code: "INVALID_STATE"; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDeviceRole(value: unknown): value is DeviceRole {
	return value === "AR" || value === "HARDWARE";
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

function createEnvelope(
	type: string,
	options: {
		sessionId: string | null;
		teamId: TeamId | null;
		payload: Record<string, unknown>;
		requestId?: string;
		stateVersion?: number;
	},
): Record<string, unknown> {
	const envelope: Record<string, unknown> = {
		protocolVersion: PROTOCOL_VERSION,
		type,
		sessionId: options.sessionId,
		teamId: options.teamId,
		timestamp: now(),
		payload: options.payload,
	};

	if (options.requestId !== undefined) envelope.requestId = options.requestId;
	if (options.stateVersion !== undefined) envelope.stateVersion = options.stateVersion;

	return envelope;
}

function sendJson(socket: WebSocket, message: Record<string, unknown>): void {
	socket.send(JSON.stringify(message));
}

function decodeMessage(raw: string | ArrayBuffer): IncomingMessage | null {
	try {
		const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
		const parsed: unknown = JSON.parse(text);
		return isRecord(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

function getRequestId(message: IncomingMessage): string | undefined {
	return typeof message.requestId === "string" && message.requestId.length > 0
		? message.requestId
		: undefined;
}

function getPayload(message: IncomingMessage): Record<string, unknown> | null {
	return isRecord(message.payload) ? message.payload : null;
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
			} satisfies ConnectionAttachment);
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

	webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): void | Promise<void> {
		const attachment = getAttachment(socket);
		if (attachment === null) return;

		const message = decodeMessage(raw);
		if (message === null) {
			this.sendError(socket, attachment, undefined, "INVALID_JSON", "Message must be valid JSON.", false);
			return;
		}

		if (attachment.identity === null) {
			return this.handleClientHello(socket, attachment, message);
		}
		if (isIdentityExpired(attachment.identity)) {
			this.sendError(socket, attachment, getRequestId(message), "UNAUTHENTICATED", "The session has expired.", false);
			socket.close(1008, "Expired session");
			return;
		}

		if (message.type === "STATE_SYNC_REQUESTED") {
			return this.sendStateSync(socket, attachment);
		}

		this.sendError(socket, attachment, getRequestId(message), "UNKNOWN_TYPE", "This message is not supported by the test slice.", false);
	}

	webSocketClose(): void {}

	private async handleClientHello(
		socket: WebSocket,
		attachment: ConnectionAttachment,
		message: IncomingMessage,
	): Promise<void> {
		const requestId = getRequestId(message);
		const payload = getPayload(message);

		if (
			message.protocolVersion !== PROTOCOL_VERSION ||
			message.type !== "CLIENT_HELLO" ||
			requestId === undefined ||
			message.sessionId !== null ||
			message.teamId !== null ||
			payload === null ||
			!isDeviceRole(payload.role) ||
			typeof payload.clientId !== "string" ||
			payload.clientId.length === 0 ||
			typeof payload.clientVersion !== "string" ||
			typeof payload.deviceToken !== "string" ||
			payload.deviceToken.length === 0
		) {
			this.sendError(socket, attachment, requestId, "INVALID_MESSAGE", "Invalid CLIENT_HELLO message.", false);
			return;
		}

		const role = payload.role;
		const expectedToken = role === "AR" ? this.env.AR_DEVICE_TOKEN : this.env.HARDWARE_DEVICE_TOKEN;
		if (expectedToken === undefined || payload.deviceToken !== expectedToken) {
			this.sendError(socket, attachment, requestId, "UNAUTHENTICATED", "The device token is not accepted.", false);
			socket.close(1008, "Unauthenticated device");
			return;
		}

		const identity: DeviceIdentity = role === "AR" ? {
			role, clientId: payload.clientId, expiresAt: null,
			assignment: attachment.requestedTeamId === null ? null : { sessionId: attachment.sessionId, teamId: attachment.requestedTeamId },
		} : { role, clientId: payload.clientId, expiresAt: null };
		const authenticatedAttachment: ConnectionAttachment = { ...attachment, identity };
		await this.initialize(attachment.sessionId);
		const teamId = identityTeamId(identity);
		if (teamId !== null) await this.initializeTeam(teamId);

		socket.serializeAttachment(authenticatedAttachment);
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
		let payload: Record<string, unknown>;
		const stopWave = {
			stopWaveEffectStarted: false, stopWaveEffectStartedAt: null,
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
				role: identity.role, sessionStatus: state.status, phase: state.phase, teamId,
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
				teams: teams.filter((team): team is TeamState => team !== null).map(({ updatedAt: _, ...team }) => team),
				...stopWave,
			};
		} else {
			const assigned = identity.assignment !== null;

			payload = {
				role: "AR",
				assigned,
				phase: assigned ? state.phase : null,
				interferenceCleared: assigned ? teamState?.interferenceCleared ?? false : null,
				finalPuzzleUnlocked: assigned ? teamState?.finalPuzzleUnlocked ?? false : null,
				coordinatesRevealed: assigned ? teamState?.coordinatesRevealed ?? false : null,
				revealedCoordinates: null,
				stopWaveEffectStarted: assigned ? false : null,
				stopWaveEffectStartedAt: null,
				stopWaveEffectEndsAt: null,
				gameClearedAt: null,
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
		code: string,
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

