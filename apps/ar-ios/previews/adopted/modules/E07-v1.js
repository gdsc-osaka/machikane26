// dist/modules/E07-v1.js
// E07: Three-layer Constellation Camouflage (Draft07 3352-tri Mesh + Centaurus 17-Star / 16-Edge)
// Synchronous timeline comparison:
//   Phase 1 (0-4000ms):    All layers (Layer A + Layer B + 17 stars / 16 edges) -> Camouflaged
//   Phase 2 (4000-5000ms): Layer A gentle edge-to-node wipe convergence
//   Phase 3 (5000-8000ms): Layer A removed (Layer B + 17 stars / 16 edges)
//   Phase 4 (8000-9000ms): Layer B gentle edge-to-node wipe convergence
//   Phase 5 (9000-12000ms): Layer B removed -> Base constellation revealed (17 stars / 16 edges only)
//
// Acceptance criteria:
//  - Same 3352-triangle mesh and identical surface perspective coords for all layers.
//  - Real 17 stars and 16 edges from centaurus.json strictly preserved.
//  - Same E04 A/B concealment fixture (arcs, polylines, 6 dummy points each).
//  - Combine all layer masks via MAX to avoid additive intersection whitening.
//  - Star glow is constant for all stages including Reduced Motion.
//  - Wipes from edge toward nodes with restrained deterministic convergence.
//  - Minimal stage container: zero spoiler HUD labels, no colored dots, no visible technical text.
//  - All dataset attributes strictly preserved.
//  - No autonomous RAF / timers; host-scoped WeakMap lifecycle; complete GPU dispose cleanup.
//  - Production preview notice: Layer A/B final art unresolved, circular arc artificiality remains residual.

import { createE07Surface, disposeE07Surface } from './E07-surface.js';

export const durationMs = 12000;
export const loopHoldMs = 2000;
export const fixtures = ['timeline', 'all-layers', 'without-a', 'constellation-only'];

const hostContexts = new WeakMap();

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function render(host, {
  timeMs = 0,
  fixture = 'timeline',
  seed = 1,
  manual = false,
  onAction,
  reducedMotion = false
} = {}) {
  let ctx = hostContexts.get(host);

  if (!ctx) {
    // Initial DOM setup: minimal scoped container, no spoiler HUD labels or visible technical text
    host.style.position = 'relative';
    host.style.overflow = 'hidden';
    host.style.background = '#030509';

    const root = document.createElement('div');
    root.className = 'e07-stage';
    root.style.cssText = `
      position: absolute;
      z-index: 2;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      user-select: none;
      box-sizing: border-box;
    `;

    host.appendChild(root);

    const surface = createE07Surface(host);

    ctx = {
      root,
      surface
    };
    hostContexts.set(host, ctx);
  }

  ctx.onAction = onAction;

  // Star glow is strictly constant across ALL stages and fixtures including Reduced Motion
  const starGlow = 1.0;

  let layerA = 1.0;
  let layerB = 1.0;
  let wipeA = 0.0;
  let wipeB = 0.0;
  let phaseName = 'all-layers';

  if (reducedMotion) {
    // Reduced motion snaps to terminal state immediately
    layerA = 0.0;
    layerB = 0.0;
    wipeA = 1.0;
    wipeB = 1.0;
    phaseName = 'constellation-only';
  } else if (fixture === 'all-layers') {
    layerA = 1.0;
    layerB = 1.0;
    wipeA = 0.0;
    wipeB = 0.0;
    phaseName = 'all-layers';
  } else if (fixture === 'without-a') {
    layerA = 0.0;
    layerB = 1.0;
    wipeA = 1.0;
    wipeB = 0.0;
    phaseName = 'without-a';
  } else if (fixture === 'constellation-only') {
    layerA = 0.0;
    layerB = 0.0;
    wipeA = 1.0;
    wipeB = 1.0;
    phaseName = 'constellation-only';
  } else {
    // Default: 'timeline' (12000ms duration)
    // ONLY A (4000-5000ms) and B (8000-9000ms) transition; holds completely static at all other times
    const t = Math.max(0, Math.min(timeMs, durationMs));

    if (t < 4000) {
      // 0 - 4000ms: All layers completely static
      layerA = 1.0;
      layerB = 1.0;
      wipeA = 0.0;
      wipeB = 0.0;
      phaseName = 'all-layers';
    } else if (t < 5000) {
      // 4000 - 5000ms: Layer A gentle edge-to-node wipe convergence
      const p = smoothstep(4000, 5000, t);
      wipeA = p;
      layerA = 1.0 - p;
      wipeB = 0.0;
      layerB = 1.0;
      phaseName = 'transition-a';
    } else if (t < 8000) {
      // 5000 - 8000ms: Without Layer A completely static
      layerA = 0.0;
      layerB = 1.0;
      wipeA = 1.0;
      wipeB = 0.0;
      phaseName = 'without-a';
    } else if (t < 9000) {
      // 8000 - 9000ms: Layer B gentle edge-to-node wipe convergence
      const p = smoothstep(8000, 9000, t);
      wipeA = 1.0;
      layerA = 0.0;
      wipeB = p;
      layerB = 1.0 - p;
      phaseName = 'transition-b';
    } else {
      // 9000 - 12000ms: Constellation only completely static
      layerA = 0.0;
      layerB = 0.0;
      wipeA = 1.0;
      wipeB = 1.0;
      phaseName = 'constellation-only';
    }
  }

  // Preserve all required dataset attributes
  host.dataset.fixtureNotice = 'A/B layers are production preview fixtures (unfinalized production assets)';
  host.dataset.phaseState = phaseName;
  host.dataset.layerA = layerA.toFixed(3);
  host.dataset.layerB = layerB.toFixed(3);
  host.dataset.starGlow = starGlow.toFixed(3);
  host.dataset.effectId = 'E07';
  host.dataset.meshTriangles = '3352';
  host.dataset.stars = '17';
  host.dataset.edges = '16';

  // Synchronous 3D surface render with deterministic edge-to-node wipe
  ctx.surface.draw({
    wipeA,
    wipeB,
    layerA,
    layerB,
    starGlow,
    timeMs,
    seed
  });
}

export function dispose(host) {
  const ctx = hostContexts.get(host);
  if (ctx) {
    disposeE07Surface(host);
    ctx.root.remove();
    hostContexts.delete(host);
  }
}
