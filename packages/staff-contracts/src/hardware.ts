/** Staff HTTP API. Hardware devices continue to use the existing CLIENT_HELLO. */
export interface HardwareDeviceConfiguration {
  soundClientId: string;
  ledClientId: string;
}

export interface UpdateHardwareDeviceConfiguration {
  configuration: HardwareDeviceConfiguration;
  expectedConfiguration: HardwareDeviceConfiguration;
}

export interface StaffHardwareStatus {
  configuration: HardwareDeviceConfiguration;
  devices: {
    kind: "SOUND" | "LED";
    clientId: string;
    connected: boolean;
  }[];
  otherConnectedClientIds: string[];
  checkedAt: string;
}
