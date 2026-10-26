import { PROTOCOL_VERSION, type WebSocketMessage } from "./transport";

type MessageOf<T extends WebSocketMessage["type"]> = Extract<WebSocketMessage, { type: T }>;

export function createEnvelope<T extends WebSocketMessage["type"]>(
	type: T,
	options: Omit<MessageOf<T>, "protocolVersion" | "type" | "timestamp">,
	timestamp = new Date().toISOString(),
): MessageOf<T> {
	return { protocolVersion: PROTOCOL_VERSION, type, timestamp, ...options } as MessageOf<T>;
}
