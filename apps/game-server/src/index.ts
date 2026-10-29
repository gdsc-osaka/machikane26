export { DeviceManager } from "./durable-objects/device-manager";
export { GameState } from "./durable-objects/game-state";
import { createWorker } from "./worker";

export default createWorker();
