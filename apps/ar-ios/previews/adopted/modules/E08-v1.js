import { createSubstance } from './E08-surface.js';

// E08 Distance Compensation for Perspective Projection v1
// Conforms to sites/effects-preview contract:
//   - render(host, { timeMs, fixture, seed, manual, onAction, reducedMotion })
//   - durationMs, loopHoldMs, fixtures, dispose
//   - No autonomous RAF/timers. State per host isolated via WeakMap.

export const durationMs = 12000;
export const loopHoldMs = 2000;
export const fixtures = [
  'timeline-comparison',
  'd08-off',
  'd08-on',
  'd11-standard',
  'd11-off',
  'd15-off',
  'd15-on'
];

const hostMap = new WeakMap();

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3.0 - 2.0 * t);
}

function getTimelineParameters(timeMs, fixture, reducedMotion) {
  // RM final固定 (1.50m ON)
  if (reducedMotion) {
    return {
      cameraDistance: 1.50,
      projectorDistance: 1.50,
      correction: 1.0,
      statusText: '● 補正 ON',
      configText: '比較設定 1.50 m'
    };
  }

  // Handle explicit static fixtures
  if (fixture === 'd08-off') {
    return {
      cameraDistance: 0.80,
      projectorDistance: 1.10,
      correction: 0.0,
      statusText: '○ 補正 OFF',
      configText: '比較設定 0.80 m'
    };
  }
  if (fixture === 'd08-on') {
    return {
      cameraDistance: 0.80,
      projectorDistance: 0.80,
      correction: 1.0,
      statusText: '● 補正 ON',
      configText: '比較設定 0.80 m'
    };
  }
  if (fixture === 'd11-standard' || fixture === 'd11-off') {
    const isStandard = fixture === 'd11-standard';
    return {
      cameraDistance: 1.10,
      projectorDistance: 1.10,
      correction: isStandard ? 1.0 : 0.0,
      statusText: '＝ 1.1 m 基準一致',
      configText: '比較設定 1.10 m'
    };
  }
  if (fixture === 'd15-off') {
    return {
      cameraDistance: 1.50,
      projectorDistance: 1.10,
      correction: 0.0,
      statusText: '○ 補正 OFF',
      configText: '比較設定 1.50 m'
    };
  }
  if (fixture === 'd15-on') {
    return {
      cameraDistance: 1.50,
      projectorDistance: 1.50,
      correction: 1.0,
      statusText: '● 補正 ON',
      configText: '比較設定 1.50 m'
    };
  }

  // Default 'timeline-comparison' 12-second sequence:
  //   0–1600ms: 0.8m OFF
  //   1600–2400ms: 0.8m smoothstep 0→1
  //   2400–4000ms: 0.8m ON
  //   4000–8000ms: 1.1m 基準Δ0 (4000-6000 OFF, 6000-8000 ON; 補正値0/1で画素同一)
  //   8000–9200ms: 1.5m OFF
  //   9200–9800ms: 1.5m smoothstep 0→1
  //   9800–12000ms: 1.5m ON
  // 終点は以後10秒も固定 (clamped at durationMs)
  const clampedTime = Math.max(0, Math.min(timeMs, durationMs));

  let cameraDistance = 1.10;
  let correction = 0.0;
  let statusText = '';
  let configText = '';

  if (clampedTime < 4000) {
    cameraDistance = 0.80;
    configText = '比較設定 0.80 m';
    if (clampedTime < 1600) {
      correction = 0.0;
      statusText = '○ 補正 OFF';
    } else if (clampedTime < 2400) {
      correction = smoothstep(1600, 2400, clampedTime);
      statusText = '◐ 補正中';
    } else {
      correction = 1.0;
      statusText = '● 補正 ON';
    }
  } else if (clampedTime < 8000) {
    cameraDistance = 1.10;
    configText = '比較設定 1.10 m';
    // 4000-6000: 補正値0, 6000-8000: 補正値1 (1.1m基準Δ0のため画素は同一)
    correction = clampedTime < 6000 ? 0.0 : 1.0;
    statusText = '＝ 1.1 m 基準一致';
  } else {
    cameraDistance = 1.50;
    configText = '比較設定 1.50 m';
    if (clampedTime < 9200) {
      correction = 0.0;
      statusText = '○ 補正 OFF';
    } else if (clampedTime < 9800) {
      correction = smoothstep(9200, 9800, clampedTime);
      statusText = '◐ 補正中';
    } else {
      correction = 1.0;
      statusText = '● 補正 ON';
    }
  }

  // projectorDistance data-*はeffective interpolationで整合
  const projectorDistance = 1.10 + (cameraDistance - 1.10) * correction;

  return {
    cameraDistance,
    projectorDistance,
    correction,
    statusText,
    configText
  };
}

function createInstance(host) {
  let substance = null;
  try {
    substance = createSubstance(host);
  } catch (err) {
    host.replaceChildren();
    throw err;
  }

  // Minimal Japanese caption HUD (no cyber SF decorations, no pseudo-sensors)
  const hud = document.createElement('div');
  hud.className = 'e08-hud';
  hud.style.cssText = `
    position: absolute;
    top: 12px;
    left: 12px;
    right: 12px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    pointer-events: none;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
    font-size: 13px;
    color: #cbd5e1;
    z-index: 10;
  `;

  const configBadge = document.createElement('div');
  configBadge.style.cssText = `
    background: rgba(15, 23, 42, 0.75);
    border: 1px solid rgba(148, 163, 184, 0.25);
    border-radius: 4px;
    padding: 4px 10px;
    letter-spacing: 0.02em;
  `;

  const statusBadge = document.createElement('div');
  statusBadge.style.cssText = `
    background: rgba(15, 23, 42, 0.75);
    border: 1px solid rgba(148, 163, 184, 0.25);
    border-radius: 4px;
    padding: 4px 10px;
    letter-spacing: 0.02em;
  `;

  hud.append(configBadge, statusBadge);
  host.append(hud);

  return {
    substance,
    hud,
    configBadge,
    statusBadge,
    dispose() {
      if (substance) {
        substance.dispose();
        substance = null;
      }
      hud.remove();
    }
  };
}

export function render(host, { timeMs = 0, fixture = 'timeline-comparison', seed = 1, manual = false, onAction = null, reducedMotion = false } = {}) {
  let instance = hostMap.get(host);
  if (!instance) {
    instance = createInstance(host);
    hostMap.set(host, instance);
  }

  const params = getTimelineParameters(timeMs, fixture, reducedMotion);

  if (instance.configBadge) {
    instance.configBadge.textContent = params.configText;
  }
  if (instance.statusBadge) {
    instance.statusBadge.textContent = params.statusText;
  }

  // Draw 3D substance if WebGL initialized
  if (instance.substance) {
    // Constant framing scale across all distances (FOV stays constant, preserving perspective 0.8 > 1.1 > 1.5)
    const framingScale = 2.10;

    instance.substance.draw({
      cameraDistance: params.cameraDistance,
      projectorDistance: params.projectorDistance,
      correction: params.correction,
      framing: { scale: framingScale, center: [0.50, 0.52] },
      tint: [0.25, 0.85, 1.0],
      emission: 0.95
    });
  }

  // Expose inspection attributes for automated Sol review
  host.setAttribute('data-camera-distance', String(params.cameraDistance));
  host.setAttribute('data-projector-distance', String(params.projectorDistance));
  host.setAttribute('data-correction', String(params.correction));
  host.setAttribute('data-fixture', fixture);
}

export function dispose(host) {
  const instance = hostMap.get(host);
  if (instance) {
    instance.dispose();
    hostMap.delete(host);
  }
  host.dataset.gpuResources = '0';
}
