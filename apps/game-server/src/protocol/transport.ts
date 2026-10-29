import { isRecord } from "../auth/identity";
import { TRANSPORT_POLICY } from "../config/transport";
import { MESSAGE_TYPES, CLIENT_MESSAGE_TYPES, DEVICE_CONTROL_MESSAGE_TYPES, PROTOCOL_VERSION, type WebSocketMessage, type ErrorPayload } from "./generated/messages";
import { validateMessage, validateRequestId } from "./generated/validator.cjs";

export { PROTOCOL_VERSION };
export type { WebSocketMessage };
export type ErrorCode = ErrorPayload["code"];
export type ClientMessage = Extract<WebSocketMessage, { type: typeof CLIENT_MESSAGE_TYPES[number] }>;
export type DeviceControlMessage = Extract<WebSocketMessage, { type: typeof DEVICE_CONTROL_MESSAGE_TYPES[number] }>;
export type ParseResult = { ok: true; message: WebSocketMessage } | {
	ok: false; code: ErrorCode; requestId?: string; closeCode?: number;
};

export function isMessage(value: unknown): value is WebSocketMessage {
	return validateMessage(value);
}

export function isDeviceControlMessage(message: WebSocketMessage): message is DeviceControlMessage {
	return (DEVICE_CONTROL_MESSAGE_TYPES as readonly string[]).includes(message.type);
}

export function requestIdOf(value: unknown): string | undefined {
	return isRecord(value) && typeof value.requestId === "string" && validateRequestId(value.requestId) ? value.requestId : undefined;
}

export function parseMessage(raw: string | ArrayBuffer): ParseResult {
	const bytes = typeof raw === "string" ? new TextEncoder().encode(raw).byteLength : raw.byteLength;
	if (bytes > TRANSPORT_POLICY.maxMessageBytes) return { ok: false, code: "INVALID_MESSAGE", closeCode: 1009 };
	let value: unknown;
	try {
		value = JSON.parse(typeof raw === "string" ? raw : new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(raw));
	} catch { return { ok: false, code: "INVALID_JSON" }; }
	const requestId = requestIdOf(value);
	if (!isRecord(value)) return { ok: false, code: "INVALID_MESSAGE", requestId };
	if (typeof value.protocolVersion === "string" && value.protocolVersion !== PROTOCOL_VERSION) {
		return { ok: false, code: "UNSUPPORTED_VERSION", requestId };
	}
	if (typeof value.type === "string" && !(MESSAGE_TYPES as readonly string[]).includes(value.type)) {
		return { ok: false, code: "UNKNOWN_TYPE", requestId };
	}
	return isMessage(value) ? { ok: true, message: value } : { ok: false, code: "INVALID_MESSAGE", requestId };
}

export function safeClose(socket: WebSocket, code: number, reason: string): void {
	try { socket.close(code, reason); } catch { /* A disconnected peer cannot be closed again. */ }
}

export function sendJson(socket: WebSocket, message: unknown): boolean {
	if (!isMessage(message) || (CLIENT_MESSAGE_TYPES as readonly string[]).includes(message.type)) {
		// Never log raw payloads: HELLO/Cookie/answers can contain secrets.
		console.error("Rejected an invalid outbound protocol message");
		safeClose(socket, 1011, "Invalid server message");
		return false;
	}
	try {
		const raw = JSON.stringify(message);
		if (new TextEncoder().encode(raw).byteLength > TRANSPORT_POLICY.maxMessageBytes) {
			safeClose(socket, 1011, "Server message too large");
			return false;
		}
		socket.send(raw);
		return true;
	}
	catch { safeClose(socket, 1011, "Send failed"); return false; }
}
