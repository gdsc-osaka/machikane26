/**
 * Time allowed from the unknown-signal warning (INTERFERENCE start). The Server fixes the deadline
 * when interference starts and sends it in the Participant STATE_SYNC (`interferenceEndsAt`), so a
 * late join or a reload does not restart the count.
 */
export const INTERFERENCE_DURATION_MS = 18 * 60 * 1000;

/**
 * Largest single Staff adjustment of the time limit, in seconds, either way. The protocol schema
 * (interferenceDeadlineAdjustPayload) uses the same bound.
 */
export const INTERFERENCE_DEADLINE_MAX_ADJUST_SEC = 600;
