export type RuntimeEnv = Env & {
	APP_ENV?: string;
	AR_DEVICE_TOKEN?: string;
	HARDWARE_DEVICE_TOKEN?: string;
	TEST_SIGNAL_ENABLED?: string;
	TEST_SIGNAL_TOKEN?: string;
};
