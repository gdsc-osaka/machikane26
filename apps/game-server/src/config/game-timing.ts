// Initial stop-wave duration. Clients use the Server's persisted startedAt / endsAt.
// Read this when scheduling a new effect; changing it must not extend an existing one.
export const STOP_WAVE_EFFECT_DURATION_MS = 15_000;
// Lead time from the Staff request to startedAt. NOVA speaks "停止波の送信を開始します。3、2、1……送信！"
// in it and lands "送信！" on startedAt; that line needs about 5.9 s plus the delivery to the NOVA window
// (apps/web/src/features/nova/cue-manifest.ts, Q05_COUNTDOWN sendMarkerMs). Devices still start at startedAt.
export const STOP_WAVE_EFFECT_START_DELAY_MS = 7_000;
// Lead time from an instant effect (interference start, all-teams dim) to its shared effectAt. It covers
// the socket fan-out and the Hardware Hub relay so AR, LED and sound start together. A delivery that
// needs the 1 s relay retry arrives after effectAt and starts on arrival. Tune after the device test.
export const SYNCED_EFFECT_START_DELAY_MS = 500;
