import { DurableObject } from "cloudflare:workers";
import type { HardwareDeviceConfiguration, StaffHardwareStatus } from "@machikane/ts-contracts";
import { isAuthenticatedIdentity, isRecord, type HardwareIdentity } from "../auth/identity";
import { HARDWARE_WEBSOCKET_PATH } from "../config/connection";
import { TRANSPORT_POLICY } from "../config/transport";
import type { RuntimeEnv } from "../env";
import { createEnvelope } from "../protocol/envelope";
import { sendTimeSyncResult } from "../protocol/time-sync";
import { isHardwareDeviceConfiguration, readHardwareDeviceConfiguration, saveHardwareDeviceConfiguration } from "../storage/hardware-devices";
import { parseMessage, safeClose, sendJson, type ErrorCode, type WebSocketMessage } from "../protocol/transport";
import {
	HardwareHubRouting, type HardwareEffectMessage, type HardwareRelayResult,
	type HardwareHubSyncSnapshot, type HardwareSourceUpdateResult, type RelayHardwareEventRequest,
	type SetHardwareSourceRequest,
} from "./hardware-hub-routing";

const REPLACED_HARDWARE_CONNECTION_CLOSE_CODE = 4002;

interface HardwareConnectionAttachment {
	readonly identity: HardwareIdentity | null;
	readonly helloDeadline?: number;
}

function readAttachment(socket: WebSocket): HardwareConnectionAttachment | null {
	let raw: unknown;
	try { raw = socket.deserializeAttachment(); }
	catch { return null; }
	if (!isRecord(raw)) return null;
	if (raw.identity !== null && (!isAuthenticatedIdentity(raw.identity) || raw.identity.role !== "HARDWARE")) return null;
	if (raw.helloDeadline !== undefined && (typeof raw.helloDeadline !== "number" || !Number.isFinite(raw.helloDeadline))) return null;
	return raw as unknown as HardwareConnectionAttachment;
}

function helloExpired(attachment: HardwareConnectionAttachment, now = Date.now()): boolean {
	return attachment.identity === null && (attachment.helloDeadline === undefined || now >= attachment.helloDeadline);
}

function isUpgradeRequest(request: Request): boolean {
	return request.headers.get("Upgrade")?.toLowerCase() === "websocket";
}

type MessageOf<T extends WebSocketMessage["type"]> = Extract<WebSocketMessage, { type: T }>;
function hardwareSockets(ctx: DurableObjectState): WebSocket[] {
	return ctx.getWebSockets().filter((socket) => {
		if (socket.readyState !== 1) return false;
		return readAttachment(socket)?.identity?.role === "HARDWARE";
	});
}

/**
 * Venue-wide WebSocket endpoint for the independent sound PC and LED device.
 * It authenticates Hardware devices and supplies the persisted current output
 * snapshot. Game-session selection is enforced inside the Hub; devices
 * receive only effects and do not manage or switch sessions.
 */
export class HardwareHub extends DurableObject<RuntimeEnv> {
	private readonly routing: HardwareHubRouting;

	constructor(ctx: DurableObjectState, env: RuntimeEnv) {
		super(ctx, env);
		this.routing = new HardwareHubRouting(
			ctx.storage,
			(message) => this.broadcastHardwareEvent(message),
			(snapshot) => this.broadcastHardwareSnapshot(snapshot),
		);
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname !== HARDWARE_WEBSOCKET_PATH) return new Response("Not found", { status: 404 });
		if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
		if (!isUpgradeRequest(request)) return new Response("Expected WebSocket upgrade", { status: 426 });
		if (url.searchParams.has("sessionId") || url.searchParams.has("teamId")) {
			return Response.json({ error: "Hardware connections do not use session or team query parameters." }, { status: 400 });
		}

		const pair = new WebSocketPair();
		const client = pair[0];
		const server = pair[1];
		this.ctx.acceptWebSocket(server);
		server.serializeAttachment({ identity: null, helloDeadline: Date.now() + TRANSPORT_POLICY.helloTimeoutMs } satisfies HardwareConnectionAttachment);
		await this.scheduleHelloAlarm();
		return new Response(null, { status: 101, webSocket: client });
	}

	/** Internal Durable Object RPC. The caller is trusted Server code, never a Hardware WebSocket. */
	async readRouteState(): Promise<{ activeSessionId: string | null; stateVersion: number }> {
		return this.routing.readRouteState();
	}

	/** Staff-only HTTP routes call this RPC; pending HELLO and closed sockets are excluded. */
	async getConnectionStatus(): Promise<StaffHardwareStatus> {
		const configuration = await readHardwareDeviceConfiguration(this.ctx.storage);
		const connectedIds = new Set(hardwareSockets(this.ctx).map((socket) => readAttachment(socket)!.identity!.clientId));
		return {
			configuration,
			devices: [
				{ kind: "SOUND", clientId: configuration.soundClientId, connected: connectedIds.has(configuration.soundClientId) },
				{ kind: "LED", clientId: configuration.ledClientId, connected: connectedIds.has(configuration.ledClientId) },
			],
			otherConnectedClientIds: [...connectedIds]
				.filter((id) => id !== configuration.soundClientId && id !== configuration.ledClientId).sort(),
			checkedAt: new Date().toISOString(),
		};
	}

	async configureDevices(configuration: HardwareDeviceConfiguration, expectedConfiguration: HardwareDeviceConfiguration): Promise<boolean> {
		if (!isHardwareDeviceConfiguration(configuration) || !isHardwareDeviceConfiguration(expectedConfiguration)) throw new Error("Invalid Hardware device configuration");
		return saveHardwareDeviceConfiguration(this.ctx.storage, configuration, expectedConfiguration);
	}

	/** Internal Durable Object RPC. The caller is trusted Server code, never a Hardware WebSocket. */
	async setActiveSourceSession(request: SetHardwareSourceRequest): Promise<HardwareSourceUpdateResult> {
		const result = await this.routing.setActiveSourceSession(request);
		await this.scheduleHelloAlarm();
		return result;
	}

	/** Internal DO-to-DO event relay. Hardware connections cannot invoke this through fetch(). */
	async relayHardwareEvent(request: RelayHardwareEventRequest): Promise<HardwareRelayResult> {
		const result = await this.routing.relayHardwareEvent(request);
		await this.scheduleHelloAlarm();
		return result;
	}

	async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): Promise<void> {
		const receivedAt = Date.now();
		if (socket.readyState !== 1) return;
		const attachment = readAttachment(socket);
		if (attachment === null) { safeClose(socket, 1008, "Invalid connection"); return; }
		if (helloExpired(attachment)) {
			this.sendError(socket, undefined, "UNAUTHENTICATED", "CLIENT_HELLO timed out.", false);
			safeClose(socket, 1008, "HELLO timeout");
			return;
		}

		const parsed = parseMessage(raw);
		if (!parsed.ok) {
			this.sendError(socket, parsed.requestId, parsed.code, "Invalid protocol message.", false);
			if (parsed.closeCode !== undefined) safeClose(socket, parsed.closeCode, "Message too large");
			return;
		}

		const message = parsed.message;
		if (message.sessionId !== null || message.teamId !== null) {
			this.sendError(socket, "requestId" in message ? message.requestId : undefined, "FORBIDDEN", "Hardware messages must not include a session or team.", false);
			return;
		}

		if (attachment.identity === null) {
			if (message.type !== "CLIENT_HELLO") {
				this.sendError(socket, "requestId" in message ? message.requestId : undefined, "UNAUTHENTICATED", "CLIENT_HELLO is required first.", false);
				return;
			}
			await this.handleClientHello(socket, attachment, message);
			return;
		}

		if (message.type === "STATE_SYNC_REQUESTED") {
			await this.sendStateSync(socket);
			return;
		}
		if (message.type === "TIME_SYNC_REQUEST") {
			sendTimeSyncResult(socket, message.requestId, receivedAt);
			return;
		}
		if (message.type === "CLIENT_HELLO") {
			this.sendError(socket, message.requestId, "INVALID_STATE", "This connection is already authenticated.", false);
			return;
		}
		this.sendError(socket, "requestId" in message ? message.requestId : undefined, "FORBIDDEN", "Hardware connections may only request state or time synchronization.", false);
	}

	webSocketClose(socket: WebSocket, code: number): void { safeClose(socket, code, ""); }
	webSocketError(socket: WebSocket): void { safeClose(socket, 1011, "WebSocket error"); }

	async alarm(): Promise<void> {
		for (const socket of this.ctx.getWebSockets()) {
			const attachment = readAttachment(socket);
			if (socket.readyState !== 1 || attachment === null || !helloExpired(attachment)) continue;
			this.sendError(socket, undefined, "UNAUTHENTICATED", "CLIENT_HELLO timed out.", false);
			safeClose(socket, 1008, "HELLO timeout");
		}
		await this.routing.reconcileTimedEffects();
		await this.scheduleHelloAlarm();
	}

	private async handleClientHello(
		socket: WebSocket,
		attachment: HardwareConnectionAttachment,
		message: MessageOf<"CLIENT_HELLO">,
	): Promise<void> {
		if (message.payload.role !== "HARDWARE") {
			this.sendError(socket, message.requestId, "FORBIDDEN", "Only Hardware devices may use this endpoint.", false);
			safeClose(socket, 1008, "Hardware role required");
			return;
		}

		const expectedToken = this.env.HARDWARE_DEVICE_TOKEN;
		if (expectedToken === undefined || message.payload.deviceToken !== expectedToken) {
			this.sendError(socket, message.requestId, "UNAUTHENTICATED", "The device token is not accepted.", false);
			safeClose(socket, 1008, "Unauthenticated device");
			return;
		}

		const identity: HardwareIdentity = { role: "HARDWARE", clientId: message.payload.clientId, expiresAt: null };
		for (const existing of this.ctx.getWebSockets()) {
			if (existing === socket || existing.readyState !== 1) continue;
			const current = readAttachment(existing)?.identity;
			if (current?.role === "HARDWARE" && current.clientId === identity.clientId) {
				safeClose(existing, REPLACED_HARDWARE_CONNECTION_CLOSE_CODE, "Replaced by a newer connection");
			}
		}

		const authenticatedAttachment: HardwareConnectionAttachment = { ...attachment, identity };
		socket.serializeAttachment(authenticatedAttachment);
		sendJson(socket, createEnvelope("CLIENT_HELLO_RESULT", {
			sessionId: null,
			teamId: null,
			requestId: message.requestId,
			payload: {
				accepted: true,
				role: identity.role,
				clientId: identity.clientId,
				assignedSessionId: null,
				assignedTeamId: null,
			},
		}));
		await this.sendStateSync(socket);
	}

	private async sendStateSync(socket: WebSocket): Promise<void> {
		const snapshot = await this.routing.readSyncSnapshot();
		await this.scheduleHelloAlarm();
		if (socket.readyState !== 1) return;
		sendJson(socket, this.createHardwareStateSync(snapshot));
	}

	private broadcastHardwareSnapshot(snapshot: HardwareHubSyncSnapshot): void {
		const message = this.createHardwareStateSync(snapshot);
		for (const socket of hardwareSockets(this.ctx)) sendJson(socket, message);
	}

	private createHardwareStateSync(snapshot: HardwareHubSyncSnapshot): WebSocketMessage {
		return createEnvelope("STATE_SYNC", {
			sessionId: null,
			teamId: null,
			stateVersion: snapshot.stateVersion,
			payload: { role: "HARDWARE", activeEffects: snapshot.activeEffects },
		});
	}

	private broadcastHardwareEvent(message: HardwareEffectMessage): void {
		for (const socket of hardwareSockets(this.ctx)) sendJson(socket, message);
	}

	private sendError(socket: WebSocket, requestId: string | undefined, code: ErrorCode, message: string, retryable: boolean): void {
		sendJson(socket, createEnvelope("ERROR", {
			sessionId: null,
			teamId: null,
			requestId,
			payload: { code, message, retryable },
		}));
	}

	private async scheduleHelloAlarm(): Promise<void> {
		const deadlines = this.ctx.getWebSockets().flatMap((socket) => {
			const attachment = readAttachment(socket);
			return socket.readyState === 1 && attachment?.identity === null
				? [attachment.helloDeadline ?? Date.now()]
				: [];
		});
		const effectDeadline = await this.routing.nextEffectDeadline();
		if (effectDeadline !== null) deadlines.push(effectDeadline);
		if (deadlines.length === 0) { await this.ctx.storage.deleteAlarm(); return; }
		const next = Math.min(...deadlines);
		const existing = await this.ctx.storage.getAlarm();
		if (existing !== next) await this.ctx.storage.setAlarm(next);
	}
}
