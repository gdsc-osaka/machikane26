type RuntimeVariables = {
	APP_ENV?: string;
	AR_DEVICE_TOKEN?: string;
	HARDWARE_DEVICE_TOKEN?: string;
	TEST_SIGNAL_ENABLED?: string;
	TEST_SIGNAL_TOKEN?: string;
};

// Wrangler's generated variable literals must not narrow other environments
// (e.g. the local test trigger's "true") when sharing the same Worker entry.
export type RuntimeEnv = Omit<Env, keyof RuntimeVariables> & RuntimeVariables;
