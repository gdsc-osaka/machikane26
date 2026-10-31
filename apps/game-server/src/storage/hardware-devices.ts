import type { HardwareDeviceConfiguration } from "@machikane/ts-contracts";
import { isId } from "../domain/ids";
import { isRecord } from "../auth/identity";

const CONFIGURATION_KEY = "hardware_device_configuration";
const DEFAULT_CONFIGURATION: HardwareDeviceConfiguration = {
	soundClientId: "sound-pc-01",
	ledClientId: "led-01",
};

export function isHardwareDeviceConfiguration(value: unknown): value is HardwareDeviceConfiguration {
	return isRecord(value) && Object.keys(value).length === 2
		&& isId(value.soundClientId) && isId(value.ledClientId)
		&& value.soundClientId !== value.ledClientId;
}

export async function readHardwareDeviceConfiguration(storage: Pick<DurableObjectStorage, "get">): Promise<HardwareDeviceConfiguration> {
	return await storage.get<HardwareDeviceConfiguration>(CONFIGURATION_KEY) ?? { ...DEFAULT_CONFIGURATION };
}

export async function saveHardwareDeviceConfiguration(
	storage: DurableObjectStorage,
	configuration: HardwareDeviceConfiguration,
	expectedConfiguration: HardwareDeviceConfiguration,
): Promise<boolean> {
	return storage.transaction(async (transaction) => {
		const current = await readHardwareDeviceConfiguration(transaction);
		if (current.soundClientId !== expectedConfiguration.soundClientId || current.ledClientId !== expectedConfiguration.ledClientId) return false;
		await transaction.put(CONFIGURATION_KEY, configuration);
		return true;
	});
}
