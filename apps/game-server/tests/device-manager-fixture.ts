import { DeviceManager as ProductionDeviceManager } from "../src/durable-objects/device-manager";

// Bound only by tests/wrangler.jsonc; injects an RPC failure after D1 credential changes.
export class DeviceManager extends ProductionDeviceManager {
	async fetch(request: Request): Promise<Response> {
		if (request.method === "POST" && new URL(request.url).pathname === "/internal/test/close-fail-once") {
			await this.ctx.storage.put("test_management_close_fail_once", true);
			return new Response(null, { status: 204 });
		}
		return super.fetch(request);
	}

	async closeManagementSockets(clientIds: readonly string[]): Promise<void> {
		if (await this.ctx.storage.get<boolean>("test_management_close_fail_once")) {
			await this.ctx.storage.put("test_management_close_fail_once", false);
			throw new Error("Simulated management close failure");
		}
		await super.closeManagementSockets(clientIds);
	}
}
