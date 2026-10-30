import { isId } from "../domain/ids";
import { isMessage, type WebSocketMessage } from "../protocol/transport";

export type HardwareEffectMessage = Extract<WebSocketMessage, {
	type: "INTERFERENCE_STARTED" | "INTERFERENCE_COMPLETED" | "INTERFERENCE_ALL_TEAMS_COMPLETED" | "STOP_WAVE_EFFECT_STARTED";
}>;

export type HardwarePersistentEffect =
	| { effectType: "INTERFERENCE_WARNING_LIGHT" }
	| { effectType: "DIM_LIGHT" };

export interface HardwareHubSyncSnapshot {
	stateVersion: number;
	activeEffects: HardwarePersistentEffect[];
}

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
	activeEffects: HardwarePersistentEffect[];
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
	return { activeSessionId: null, stateVersion: 0, activeEffects: [] };
}

function isHardwarePersistentEffect(value: unknown): value is HardwarePersistentEffect {
	return typeof value === "object" && value !== null
		&& (("effectType" in value && value.effectType === "INTERFERENCE_WARNING_LIGHT")
			|| ("effectType" in value && value.effectType === "DIM_LIGHT"));
}

/** Normalize the route record written by stage 2, which did not yet store output state. */
function normalizeRouteState(value: HardwareRouteState | undefined): HardwareRouteState {
	if (value === undefined || !Number.isSafeInteger(value.stateVersion) || value.stateVersion < 0
		|| (value.activeSessionId !== null && !isId(value.activeSessionId))) return initialRouteState();
	return {
		activeSessionId: value.activeSessionId,
		stateVersion: value.stateVersion,
		activeEffects: Array.isArray(value.activeEffects) ? value.activeEffects.filter(isHardwarePersistentEffect) : [],
	};
}

function updatePersistentEffects(
	current: HardwarePersistentEffect[],
	message: HardwareEffectMessage,
): HardwarePersistentEffect[] {
	if (message.type === "INTERFERENCE_STARTED") return [{ effectType: "INTERFERENCE_WARNING_LIGHT" }];
	if (message.type === "INTERFERENCE_ALL_TEAMS_COMPLETED") return [{ effectType: "DIM_LIGHT" }];
	// A scheduled stop-wave replaces the ongoing light mode. Its timed state is
	// restored by the separate stop-wave integration stage.
	if (message.type === "STOP_WAVE_EFFECT_STARTED") return [];
	// INTERFERENCE_COMPLETED is a one-shot success sound, not a persistent state.
	return current;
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
		private readonly publishSnapshot: (snapshot: HardwareHubSyncSnapshot) => void,
	) {}

	async readRouteState(): Promise<{ activeSessionId: string | null; stateVersion: number }> {
		const state = normalizeRouteState(await this.storage.get<HardwareRouteState>(HARDWARE_ROUTE_STATE_KEY));
		return { activeSessionId: state.activeSessionId, stateVersion: state.stateVersion };
	}

	async readSyncSnapshot(): Promise<HardwareHubSyncSnapshot> {
		const state = normalizeRouteState(await this.storage.get<HardwareRouteState>(HARDWARE_ROUTE_STATE_KEY));
		return { stateVersion: state.stateVersion, activeEffects: state.activeEffects };
	}

	async setActiveSourceSession(request: SetHardwareSourceRequest): Promise<HardwareSourceUpdateResult> {
		if (!isId(request.operationId)
			|| (request.expectedSessionId !== null && !isId(request.expectedSessionId))
			|| (request.targetSessionId !== null && !isId(request.targetSessionId))) {
			const state = await this.readRouteState();
			return { status: "conflict", ...state };
		}
		const fingerprint = JSON.stringify([request.expectedSessionId, request.targetSessionId]);
		const committed = await this.storage.transaction(async (transaction) => {
			const existing = await transaction.get<HardwareSourceOperationRecord>(operationKey(request.operationId));
			const storedState = await transaction.get<HardwareRouteState>(HARDWARE_ROUTE_STATE_KEY);
			const state = normalizeRouteState(storedState);
			if (existing !== undefined) {
				if (existing.fingerprint !== fingerprint || existing.result.status !== "accepted") {
					return {
						result: { status: "conflict", activeSessionId: state.activeSessionId, stateVersion: state.stateVersion } as HardwareSourceUpdateResult,
						snapshot: null,
					};
				}
				return {
					result: { status: "replayed", activeSessionId: state.activeSessionId, stateVersion: state.stateVersion } as HardwareSourceUpdateResult,
					// A source update may have committed even if its caller missed the reply.
					// Re-publish the current complete state without reapplying the old target.
					snapshot: { stateVersion: state.stateVersion, activeEffects: state.activeEffects },
				};
			}

			const result: HardwareSourceUpdateResult = state.activeSessionId !== request.expectedSessionId
				? { status: "conflict", activeSessionId: state.activeSessionId, stateVersion: state.stateVersion }
				: {
					status: "accepted",
					activeSessionId: request.targetSessionId,
					stateVersion: state.stateVersion + (state.activeSessionId === request.targetSessionId ? 0 : 1),
				};
			let snapshot: HardwareHubSyncSnapshot | null = null;
			if (result.status === "accepted") {
				if (state.activeSessionId !== result.activeSessionId) {
					const nextState: HardwareRouteState = {
						activeSessionId: result.activeSessionId,
						stateVersion: result.stateVersion,
						activeEffects: [],
					};
					await transaction.put<HardwareRouteState>(HARDWARE_ROUTE_STATE_KEY, nextState);
					snapshot = { stateVersion: nextState.stateVersion, activeEffects: nextState.activeEffects };
				} else if (storedState === undefined || !Array.isArray(storedState.activeEffects)) {
					// Persist the expanded record format when upgrading a stage-2 Hub.
					await transaction.put<HardwareRouteState>(HARDWARE_ROUTE_STATE_KEY, state);
				}
			}
			await transaction.put<HardwareSourceOperationRecord>(operationKey(request.operationId), { fingerprint, result });
			return { result, snapshot };
		});
		if (committed.snapshot !== null) this.publishSnapshot(committed.snapshot);
		return committed.result;
	}

	async relayHardwareEvent(request: RelayHardwareEventRequest): Promise<HardwareRelayResult> {
		if (!isId(request.sourceSessionId) || !/^[A-Za-z0-9:_-]{1,256}$/.test(request.deliveryId)
			|| !isHardwareEffectMessage(request.message) || request.message.sessionId !== request.sourceSessionId) {
			return { status: "invalid", stateVersion: (await this.readRouteState()).stateVersion };
		}

		const fingerprint = JSON.stringify(request.message);
		const reservation = await this.storage.transaction(async (transaction): Promise<HardwareRelayResult> => {
			const state = normalizeRouteState(await transaction.get<HardwareRouteState>(HARDWARE_ROUTE_STATE_KEY));
			if (state.activeSessionId !== request.sourceSessionId) return { status: "inactive", stateVersion: state.stateVersion };
			const key = deliveryKey(request.deliveryId);
			const existing = await transaction.get<HardwareRelayRecord>(key);
			if (existing !== undefined) {
				return existing.fingerprint === fingerprint
					? { status: "duplicate", stateVersion: existing.stateVersion }
					: { status: "conflict", stateVersion: state.stateVersion };
			}
			const stateVersion = state.stateVersion + 1;
			await transaction.put<HardwareRouteState>(HARDWARE_ROUTE_STATE_KEY, {
				...state,
				stateVersion,
				activeEffects: updatePersistentEffects(state.activeEffects, request.message),
			});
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
