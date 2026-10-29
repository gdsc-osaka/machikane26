// @ts-ignore OpenNext generates this module during build:cloudflare.
import nextHandler from "../apps/web/.open-next/worker.js";
import { createWorker } from "../apps/game-server/src/worker";
import { createUnifiedWorker } from "./router";

export { DeviceManager } from "../apps/game-server/src/durable-objects/device-manager";
export { GameState } from "../apps/game-server/src/durable-objects/game-state";

export default createUnifiedWorker<WorkerEnv>(nextHandler, createWorker());
