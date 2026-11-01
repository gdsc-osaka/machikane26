import { createEnvelope } from "./envelope";
import { sendJson } from "./transport";

/**
 * Answers one clock sample. The client pairs it with its own send and receive times (the NTP
 * formula), so receivedAt must be read before the first await: a deployed Worker's clock only
 * moves on I/O, and connection revalidation would otherwise count as network delay.
 */
export function sendTimeSyncResult(socket: WebSocket, requestId: string, receivedAt: number): void {
	const sentAt = new Date().toISOString();
	sendJson(socket, createEnvelope("TIME_SYNC_RESULT", {
		sessionId: null,
		teamId: null,
		requestId,
		payload: { receivedAt: new Date(receivedAt).toISOString(), sentAt },
	}, sentAt));
}
