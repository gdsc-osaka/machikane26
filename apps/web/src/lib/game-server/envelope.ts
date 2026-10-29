import {
  PROTOCOL_VERSION,
  type Envelope,
  type MessageType,
  type PayloadByType,
  type TeamId,
} from "@machikane26/ts-contracts";
import { uuidV7 } from "./uuid-v7";

/** request を送るときに必要な宛先。Server から受け取った STATE_SYNC の値を使う。 */
export type RequestTarget = {
  sessionId: string;
  teamId: TeamId | null;
};

/**
 * Client → Server の request を組み立てる。
 *
 * protocolVersion・requestId・timestamp はここで付ける（message-catalog の「通信共通処理」）。
 * stateVersion は Server の message にだけ付くので、request には付けない。
 */
export function createRequest<T extends MessageType>(
  type: T,
  payload: PayloadByType[T],
  target: RequestTarget,
): Envelope<T> & { requestId: string } {
  return {
    protocolVersion: PROTOCOL_VERSION,
    type,
    requestId: uuidV7(),
    sessionId: target.sessionId,
    teamId: target.teamId,
    timestamp: new Date().toISOString(),
    payload,
  };
}
