// dist/modules/E40-v1.js
// Standard module wrapper for E40 (SYSTEM STABILIZED & Result Ready).
// Conforms to preview module contract:
//  - export const durationMs
//  - export const loopHoldMs
//  - export const fixtures
//  - export function render(host, { timeMs, fixture, seed, manual, onAction, reducedMotion })
//  - export function dispose(host)

import {
  renderE40,
  disposeE40,
  durationMs as surfaceDurationMs,
  loopHoldMs as surfaceLoopHoldMs,
  fixtures as surfaceFixtures
} from '/modules/E40-surface.js';

export const durationMs = surfaceDurationMs;
export const loopHoldMs = surfaceLoopHoldMs;
export const fixtures = surfaceFixtures;

export function render(host, state) {
  renderE40(host, state);
}

export function dispose(host) {
  disposeE40(host);
}
