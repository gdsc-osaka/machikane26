// dist/modules/E03-v1.js
// Preview entry module for E03: View-dependent thin-film interference on actual 3,352-tri mesh.
// Adheres strictly to render / dispose contract, WeakMap per-host isolation, and no autonomous timers/RAF.

import { createE03Surface } from '/modules/E03-surface.js';

export const durationMs = 8000;
export const loopHoldMs = 2000;

export const fixtures = [
  'view-sweep',
  'view-front',
  'view-oblique',
  'filter-none',
  'filter-blue',
  'filter-red',
  'filter-purple'
];

const instances = new WeakMap();

/**
 * Render function called by parent controller.
 * @param {HTMLElement} host
 * @param {Object} state
 * @param {number} [state.timeMs=0]
 * @param {string} [state.fixture='view-sweep']
 * @param {number} [state.seed=1]
 * @param {boolean} [state.manual=false]
 * @param {Function} [state.onAction]
 * @param {boolean} [state.reducedMotion=false]
 */
export function render(host, state = {}) {
  let instance = instances.get(host);
  if (!instance) {
    instance = createE03Surface(host);
    instances.set(host, instance);
  }

  // Parent-driven timing: clamp to durationMs while holding endpoint for loopHold
  const rawTime = state.timeMs ?? 0;
  const clampedTime = Math.max(0, Math.min(durationMs, rawTime));

  instance.render({
    ...state,
    timeMs: clampedTime
  });
}

/**
 * Clean up and release all WebGL resources and DOM associated with the host.
 * @param {HTMLElement} host
 */
export function dispose(host) {
  const instance = instances.get(host);
  if (instance) {
    instance.dispose();
    instances.delete(host);
  }
}
