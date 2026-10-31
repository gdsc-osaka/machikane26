export { DeviceManager } from "./durable-objects/device-manager";
export { GameState } from "./durable-objects/game-state";
export { HardwareHub } from "./durable-objects/hardware-hub";
export { ReservationDesk } from "./durable-objects/reservation-desk";
import { createWorker } from "./worker";

export default createWorker();
