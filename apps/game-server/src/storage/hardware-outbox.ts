import type { GameActionEvent } from "../domain/game-actions";

export type HardwareGameEvent = Extract<GameActionEvent, {
	kind: "interferenceStarted" | "teamInterferenceCompleted" | "allTeamsInterferenceCompleted" | "stopWaveEffectStarted";
}>;

export interface HardwareOutboxRecord {
	deliveryId: string;
	event: HardwareGameEvent;
	createdAt: string;
	ordinal: number;
	attempts: number;
	nextAttemptAt: number;
}

export const HARDWARE_OUTBOX_PREFIX = "hardware_outbox:";
export const HARDWARE_RELAY_RETRY_INTERVAL_MS = 1_000;
export const HARDWARE_RELAY_MAX_AGE_MS = 10_000;

export function isHardwareGameEvent(event: GameActionEvent): event is HardwareGameEvent {
	return event.kind === "stopWaveEffectStarted" || event.kind === "interferenceStarted"
		|| event.kind === "teamInterferenceCompleted"
		|| event.kind === "allTeamsInterferenceCompleted";
}

/** Stable across retries; ordinal preserves the event order within one committed action. */
export function hardwareDeliveryId(event: HardwareGameEvent, ordinal: number): string {
	return `${event.sessionId}:${event.stateVersion}:${ordinal}:${event.kind}:${"teamId" in event ? event.teamId : "session"}`;
}

export function hardwareOutboxKey(event: HardwareGameEvent, ordinal: number): string {
	const version = String(event.stateVersion).padStart(12, "0");
	const order = String(ordinal).padStart(4, "0");
	return `${HARDWARE_OUTBOX_PREFIX}${event.sessionId}:${version}:${order}:${event.kind}:${"teamId" in event ? event.teamId : "session"}`;
}

/** Timed effects remain deliverable until their original endsAt; never extend on retry. */
export function hardwareRelayDeadline(record: HardwareOutboxRecord): number {
	return record.event.kind === "stopWaveEffectStarted"
		? Date.parse(record.event.endsAt) : Date.parse(record.createdAt) + HARDWARE_RELAY_MAX_AGE_MS;
}
