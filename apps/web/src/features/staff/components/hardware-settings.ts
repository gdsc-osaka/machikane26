import type { HardwareDeviceConfiguration, UpdateHardwareDeviceConfiguration } from "@machikane/ts-contracts";

function sameConfiguration(left: HardwareDeviceConfiguration, right: HardwareDeviceConfiguration): boolean {
  return left.soundClientId === right.soundClientId && left.ledClientId === right.ledClientId;
}

export function startHardwareSettingsDraft(configuration: HardwareDeviceConfiguration): UpdateHardwareDeviceConfiguration {
  return { configuration, expectedConfiguration: configuration };
}

/** Keep edits and their original comparison value together; untouched forms follow the Server. */
export function syncHardwareSettingsDraft(
  current: UpdateHardwareDeviceConfiguration | null,
  latest: HardwareDeviceConfiguration,
): UpdateHardwareDeviceConfiguration {
  return !current || sameConfiguration(current.configuration, current.expectedConfiguration)
    ? startHardwareSettingsDraft(latest) : current;
}

export function hardwareSettingsConflict(draft: UpdateHardwareDeviceConfiguration, latest: HardwareDeviceConfiguration): boolean {
  return !sameConfiguration(draft.expectedConfiguration, latest);
}
