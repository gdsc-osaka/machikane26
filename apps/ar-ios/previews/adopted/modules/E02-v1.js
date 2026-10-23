// dist/modules/E02-v1.js
// Standard module wrapper for E02 (Crystal facets, rock matrix, and cold metal reflection).
// Conforms to preview module contract:
//  - export const durationMs
//  - export const loopHoldMs
//  - export const fixtures
//  - export function render(host, { timeMs, fixture, seed, manual, onAction, reducedMotion })
//  - export function dispose(host)

import {
  renderE02,
  disposeE02,
  durationMs as surfaceDurationMs,
  loopHoldMs as surfaceLoopHoldMs,
  fixtures as surfaceFixtures
} from '/modules/E02-surface.js';

export const durationMs = surfaceDurationMs;
export const loopHoldMs = surfaceLoopHoldMs;
export const fixtures = surfaceFixtures;

export function render(host, state) {
  renderE02(host, state);
}

export function dispose(host) {
  disposeE02(host);
}
