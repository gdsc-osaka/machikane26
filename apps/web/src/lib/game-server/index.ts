/**
 * Game Server との通信の共通部分。参加者 Web とスタッフ Web で使う。
 * 画面からは直接使わず、features/<role> のクライアント経由で使う。
 */
export { createRequest, type RequestTarget } from "./envelope";
export {
  GameServerConnection,
  RequestFailedError,
  expectResult,
  type ConnectionOptions,
  type ConnectionStatus,
} from "./connection";
export { uuidV7 } from "./uuid-v7";
export { serverClock, ServerClock } from "./server-clock";
