export { DeviceManager } from "./durable-objects/device-manager";
export { GameState } from "./durable-objects/game-state";
export { HardwareHub } from "./durable-objects/hardware-hub";
import { createWorker } from "./worker";

export default createWorker();
