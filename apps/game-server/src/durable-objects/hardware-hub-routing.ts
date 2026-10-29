import { isId } from "../domain/ids";
import { isMessage, sendJson, type WebSocketMessage } from "../protocol/transport";

export type HardwareEffectMessage = Extract<WebSocketMessage, {
	type: "INTERFERENCE_STARTED" | "INTERFERENCE_COMPLETED" | "INTERFERENCE_ALL_TEAMS_COMPLETED" | "STOP_WAVE_EFFECT_STARTED";
}>;

export interface SetHardwareSourceRequest {
	operationId: string;
	expectedSessionId: string | null;
	targetSessionId: string | null;
}

export interface RelayHardwareEventRequest {
	deliveryId: string;
	sourceSessionId: string;
	message: HardwareEffectMessage;
}

export type HardwareSourceUpdateResult =
	| { status: "accepted" | "replayed"; activeSessionId: string | null; stateVersion: number }
	| { status: "conflict"; activeSessionId: string | null; stateVersion: number };

export type HardwareRelayResult =
	| { status: "accepted" | "duplicate"; stateVersion: number }
	| { status: "inactive" | "invalid" | "conflict"; stateVersion: number };

interface HardwareRouteState {
	activeSessionId: string | null;
	stateVersion: number;
}

interface HardwareSourceOperationRecord {
	fingerprint: string;
	result: HardwareSourceUpdateResult;
}

interface HardwareRelayRecord {
	fingerprint: string;
	stateVersion: number;
	acceptedAt: string;
}

const HARDWARE_ROUTE_STATE_KEY = "hardware_route_state";
const HARDWARE_SOURCE_OPERATION_PREFIX = "hardware_source_operation:";
const HARDWARE_RELAY_RECORD_PREFIX = "hardware_relay_delivery:";

function isHardwareEffectMessage(value: unknown): value is HardwareEffectMessage {
	if (!isMessage(value) || typeof value !== "object" || value === null) return false;
	return value.type === "INTERFERENCE_STARTED" || value.type === "INTERFERENCE_COMPLETED"
		|| value.type === "INTERFERENCE_ALL_TEAMS_COMPLETED" || value.type === "STOP_WAVE_EFFECT_STARTED";
}

function initialRouteState(): HardwareRouteState {
	return { activeSessionId: null, stateVersion: 0 };
}

function operationKey(operationId: string): string {
	return `${HARDWARE_SOURCE_OPERATION_PREFIX}${operationId}`;
}

function deliveryKey(deliveryId: string): string {
	return `${HARDWARE_RELAY_RECORD_PREFIX}${deliveryId}`;
}

/**
 * Owns the Hub's internal routing state and idempotent event relay. The
 * Durable Object remains responsible for WebSocket lifecycle and supplies the
 * callback that publishes accepted effects to authenticated device sockets.
 */
export class HardwareHubRouting {
	constructor(
		private readonly storage: DurableObjectState["storage"],
		private readonly publish: (message: HardwareEffectMessage) => void,
	) {}

	async readRouteState(): Promise<{ activeSessionId: string | null; stateVersion: number }> {
		return (await this.storage.get<HardwareRouteState>(HARDWARE_ROUTE_STATE_KEY)) ?? initialRouteState();
	}

	async setActiveSourceSession(request: SetHardwareSourceRequest): Promise<HardwareSourceUpdateResult> {
		if (!isId(request.operationId)
			|| (request.expectedSessionId !== null && !isId(request.expectedSessionId))
			|| (request.targetSessionId !== null && !isId(request.targetSessionId))) {
			const state = await this.readRouteState();
			return { status: "conflict", ...state };
		}
		const fingerprint = JSON.stringify([request.expectedSessionId, request.targetSessionId]);
		return this.storage.transaction(async (transaction) => {
			const existing = await transaction.get<HardwareSourceOperationRecord>(operationKey(request.operationId));
			const state = await transaction.get<HardwareRouteState>(HARDWARE_ROUTE_STATE_KEY) ?? initialRouteState();
			if (existing !== undefined) {
				if (existing.fingerprint !== fingerprint || existing.result.status !== "accepted") {
					return { status: "conflict", activeSessionId: state.activeSessionId, stateVersion: state.stateVersion };
				}
				return { status: "replayed", activeSessionId: state.activeSessionId, stateVersion: state.stateVersion };
			}

			const result: HardwareSourceUpdateResult = state.activeSessionId !== request.expectedSessionId
				? { status: "conflict", activeSessionId: state.activeSessionId, stateVersion: state.stateVersion }
				: {
					status: "accepted",
					activeSessionId: request.targetSessionId,
					stateVersion: state.stateVersion + (state.activeSessionId === request.targetSessionId ? 0 : 1),
				};
			if (result.status === "accepted") {
				await transaction.put<HardwareRouteState>(HARDWARE_ROUTE_STATE_KEY, {
					activeSessionId: result.activeSessionId,
					stateVersion: result.stateVersion,
				});
			}
			await transaction.put<HardwareSourceOperationRecord>(operationKey(request.operationId), { fingerprint, result });
			return result;
		});
	}

	async relayHardwareEvent(request: RelayHardwareEventRequest): Promise<HardwareRelayResult> {
		if (!isId(request.sourceSessionId) || !/^[A-Za-z0-9:_-]{1,256}$/.test(request.deliveryId)
			|| !isHardwareEffectMessage(request.message) || request.message.sessionId !== request.sourceSessionId) {
			return { status: "invalid", stateVersion: (await this.readRouteState()).stateVersion };
		}

		const fingerprint = JSON.stringify(request.message);
		const reservation = await this.storage.transaction(async (transaction): Promise<HardwareRelayResult> => {
			const state = await transaction.get<HardwareRouteState>(HARDWARE_ROUTE_STATE_KEY) ?? initialRouteState();
			if (state.activeSessionId !== request.sourceSessionId) return { status: "inactive", stateVersion: state.stateVersion };
			const key = deliveryKey(request.deliveryId);
			const existing = await transaction.get<HardwareRelayRecord>(key);
			if (existing !== undefined) {
				return existing.fingerprint === fingerprint
					? { status: "duplicate", stateVersion: existing.stateVersion }
					: { status: "conflict", stateVersion: state.stateVersion };
			}
			const stateVersion = state.stateVersion + 1;
			await transaction.put<HardwareRouteState>(HARDWARE_ROUTE_STATE_KEY, { ...state, stateVersion });
			await transaction.put<HardwareRelayRecord>(key, { fingerprint, stateVersion, acceptedAt: new Date().toISOString() });
			return { status: "accepted", stateVersion };
		});

		if (reservation.status === "accepted") {
			const message = { ...request.message, stateVersion: reservation.stateVersion } as HardwareEffectMessage;
			this.publish(message);
		}
		return reservation;
	}
}
