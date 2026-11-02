// Initial stop-wave duration. Clients use the Server's persisted startedAt / endsAt.
// Read this when scheduling a new effect; changing it must not extend an existing one.
export const STOP_WAVE_EFFECT_DURATION_MS = 15_000;
// Lead time for device preparation. It also fits Nova's countdown: "3, 2, 1... 送信！" takes about 3.4 s
// before "送信", plus room for the relay to the Nova output window. Tune after the real-device timing test.
export const STOP_WAVE_EFFECT_START_DELAY_MS = 5_000;
// Lead time from an instant effect (interference start, all-teams dim) to its shared effectAt. It covers
// the socket fan-out and the Hardware Hub relay so AR, LED and sound start together. A delivery that
// needs the 1 s relay retry arrives after effectAt and starts on arrival. Tune after the device test.
export const SYNCED_EFFECT_START_DELAY_MS = 500;
