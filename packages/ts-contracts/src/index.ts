/**
 * packages/protocol の通信仕様を TypeScript から使うための入口。
 *
 * 型と検証コードは src/generated に Schema から生成している。手で書き足さず、
 * Schema を変えたら `npm run generate --workspace @machikane26/ts-contracts` で作り直す。
 */
import validateMessage from "./generated/validate-message.js";
import type { MessageType, PayloadByType, TeamId } from "./generated/types.ts";
import { PROTOCOL_VERSION } from "./generated/types.ts";

export * from "./generated/types.ts";

/** 全 message 共通の外枠（Envelope）。payload の形は type で決まる。 */
export type Envelope<T extends MessageType = MessageType> = {
  protocolVersion: typeof PROTOCOL_VERSION;
  type: T;
  requestId?: string;
  sessionId: string | null;
  teamId: TeamId | null;
  timestamp: string;
  stateVersion?: number;
  payload: PayloadByType[T];
};

/** type で絞り込める message の union */
export type Message = { [T in MessageType]: Envelope<T> }[MessageType];

export type ParseResult =
  | { ok: true; message: Message }
  | { ok: false; reason: string };

/** websocket-message.schema.json に合っているか */
export function isMessage(data: unknown): data is Message {
  return validateMessage(data);
}

/** 受信した文字列を JSON として読み、Schema で検証する */
export function parseMessage(raw: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "JSONとして読めない" };
  }
  if (!validateMessage(data)) {
    const error = validateMessage.errors?.[0];
    return {
      ok: false,
      reason: error
        ? `${error.instancePath || "(root)"} ${error.message ?? error.keyword}`
        : "Schemaに一致しない",
    };
  }
  return { ok: true, message: data as Message };
}
