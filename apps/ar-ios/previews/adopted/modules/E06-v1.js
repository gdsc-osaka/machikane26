// dist/modules/E06-v1.js
// E06: Observation angle distortion / realignment preview
// Fixed Draft06 45-degree elevation / 1.1m distance projector on real 3352-triangle mesh.
// Real 3D camera orbits to reveal non-planar parallax distortion and realignment.
// Production fixture only; NOT a game puzzle answer.
// Compliant with standard module contract: render, durationMs, loopHoldMs, fixtures, dispose.

import { createE06Substance } from '/modules/E06-surface.js';

export const durationMs = 12000;
export const loopHoldMs = 3000;
export const fixtures = ['timeline', 'reference', 'azimuth-off', 'elevation-off', 'return-reference'];

const FIXTURE_ANGLES = {
  'reference': { azimuth: 0, elevation: 45, state: 'aligned' },
  'azimuth-off': { azimuth: 28, elevation: 45, state: 'distorted' },
  'elevation-off': { azimuth: 0, elevation: 68, state: 'distorted' },
  'return-reference': { azimuth: 0, elevation: 45, state: 'realigned' }
};

const instances = new WeakMap();

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function computeAnglesFromTime(timeMs) {
  const t = Math.max(0, Math.min(durationMs, timeMs));

  // 0ms - 1800ms: Baseline reference hold (az=0, el=45)
  if (t <= 1800) {
    return { azimuth: 0, elevation: 45, fixture: 'reference', state: 'aligned' };
  }
  // 1800ms - 3600ms: Azimuth move (0 -> +28, el=45)
  if (t < 3600) {
    const s = smoothstep(1800, 3600, t);
    return { azimuth: s * 28, elevation: 45, fixture: 'azimuth-off', state: 'distorted' };
  }
  // 3600ms - 5000ms: Azimuth hold (+28, 45)
  if (t <= 5000) {
    return { azimuth: 28, elevation: 45, fixture: 'azimuth-off', state: 'distorted' };
  }
  // 5000ms - 7000ms: Transition from azimuth-off to elevation-off (az: 28 -> 0, el: 45 -> 68)
  if (t < 7000) {
    const s = smoothstep(5000, 7000, t);
    return { azimuth: 28 * (1 - s), elevation: 45 + s * 23, fixture: 'elevation-off', state: 'distorted' };
  }
  // 7000ms - 8400ms: Elevation hold (0, 68)
  if (t <= 8400) {
    return { azimuth: 0, elevation: 68, fixture: 'elevation-off', state: 'distorted' };
  }
  // 8400ms - 10200ms: Return to reference (el: 68 -> 45, az=0)
  if (t < 10200) {
    const s = smoothstep(8400, 10200, t);
    return { azimuth: 0, elevation: 68 - s * 23, fixture: 'return-reference', state: 'distorted' };
  }
  // 10200ms - 12000ms: Final stable reference hold (az=0, el=45)
  return { azimuth: 0, elevation: 45, fixture: 'return-reference', state: 'realigned' };
}

function mount(host) {
  host.innerHTML = '<div class="e06-root" style="position:relative;width:100%;height:100%;background:#05070d;overflow:hidden" data-fixture-role="production-preview-fixture-only" data-not-game-answer="true"></div>';

  const root = host.querySelector('.e06-root');
  const substance = createE06Substance(root);

  let manualFixture = null;

  const inst = {
    root,
    substance,
    get manualFixture() { return manualFixture; },
    set manualFixture(v) { manualFixture = v; },
    lastTimeMs: 0,
    lastOnAction: null,
    lastReducedMotion: false
  };

  instances.set(host, inst);
  return inst;
}

export function render(host, {
  timeMs = 0,
  fixture = null,
  seed = 1,
  manual = false,
  onAction = null,
  reducedMotion = false
} = {}) {
  const inst = instances.get(host) || mount(host);
  inst.lastTimeMs = timeMs;
  inst.lastOnAction = onAction;
  inst.lastReducedMotion = reducedMotion;

  // Determine active fixture and angles
  let targetFixture = fixture || (manual ? inst.manualFixture : null);
  let az, el, activeFixture, state;

  if (reducedMotion) {
    // Reduced motion immediately resolves to stable reference end-state
    az = 0;
    el = 45;
    activeFixture = 'return-reference';
    state = 'realigned';
  } else if (targetFixture && FIXTURE_ANGLES[targetFixture]) {
    const conf = FIXTURE_ANGLES[targetFixture];
    az = conf.azimuth;
    el = conf.elevation;
    activeFixture = targetFixture;
    state = conf.state;
  } else {
    const computed = computeAnglesFromTime(timeMs);
    az = computed.azimuth;
    el = computed.elevation;
    activeFixture = computed.fixture;
    state = computed.state;
  }

  // Draw 3D scene with actual observer camera (constant emission)
  inst.substance.draw({
    azimuthDeg: az,
    elevationDeg: el,
    distanceM: 1.1,
    emission: 0.85,
    pulseStrength: 0,
    pulseDistance: -1
  });

  // Host and dataset metadata (retained for verification)
  host.dataset.fixtureRole = 'production-preview-fixture-only';
  host.dataset.notGameAnswer = 'true';
  host.dataset.currentFixture = activeFixture;
  host.dataset.alignmentState = state;
  host.dataset.cameraAzimuth = az.toFixed(1);
  host.dataset.cameraElevation = el.toFixed(1);
  host.dataset.reducedMotion = String(reducedMotion);
}

export function dispose(host) {
  const inst = instances.get(host);
  if (!inst) return;
  inst.substance.dispose();
  instances.delete(host);
  host.innerHTML = '';
  host.dataset.gpuResources = '0';
}
