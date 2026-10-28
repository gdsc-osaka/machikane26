// Initial stop-wave duration. Clients use the Server's persisted startedAt / endsAt.
// Read this when scheduling a new effect; changing it must not extend an existing one.
export const STOP_WAVE_EFFECT_DURATION_MS = 15_000;
// Provisional lead time for device preparation; tune after the real-device timing test.
export const STOP_WAVE_EFFECT_START_DELAY_MS = 2_000;
