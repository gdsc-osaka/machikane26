import type { RuntimeEnv } from "../env";
import type { DeviceManager } from "./device-manager";

// Kept apart from the DeviceManager class so the Worker and other DOs can call it without
// loading `cloudflare:workers` (Node unit tests import the Worker directly).

/** The AR management WebSocket; it does not belong to a session (protocol-design 4.1). */
export const DEVICE_CONTROL_PATH = "/ws/device-control";

const MANAGER_NAME = "venue";

/** The venue has one DeviceManager instance that outlives every session. */
export function deviceManager(env: RuntimeEnv): DurableObjectStub<DeviceManager> {
	return env.DEVICE_MANAGER.getByName(MANAGER_NAME) as unknown as DurableObjectStub<DeviceManager>;
}
