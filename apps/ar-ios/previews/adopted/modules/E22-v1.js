// dist/modules/E22-v1.js
// E22: Peeling line light particle scattering & clean extinction (Draft07 3352-tri Mesh + Centaurus 17-Star / 16-Edge)
//
// Acceptance criteria:
//  - Strictly adheres to render(host, {timeMs, fixture, seed, manual, onAction, reducedMotion}),
//    durationMs, loopHoldMs, fixtures, dispose contract.
//  - Fully reuses the 3352-triangle Black Bismuth mesh and Centaurus 17 stars / 16 edges.
//  - Deterministic seed particles detach along the exact surface projection positions of disappearing Layer A/B lines.
//  - Preserves underlying 17 stars and 16 edges without visual obstruction.
//  - Star glow intensity kept constant across entire duration (no terminal surge).
//  - Regular Filter SVG icons: BLUE diamond polygon / RED hexagon polygon with concise observation text.
//  - Unified Filter color matching: BLUE [0, 0.88, 1] (0-4000ms / peel-layer-a) -> RED [1, 0.16, 0.26] (4000ms+ / peel-layer-b).
//  - Layer presence: binary 1 -> terminal 0; peel progression 0 -> 1 for localized front peel control.
//  - Dead UI, unused controls CSS, and internal progress/analysis texts completely purged.
//  - Particles completely extinguish with zero residual matter at terminal states (+10s stability specified).
//  - No autonomous RAF / timers; host-scoped WeakMap lifecycle; complete WebGL2 resource disposal.
//  - Reduced Motion immediately snaps to stable terminal state (preserving Layer B in peel-layer-a).

import { createE22Surface, disposeE22Surface } from './E22-surface.js';

export const durationMs = 8000;
export const loopHoldMs = 2000;
export const fixtures = ['timeline', 'peel-layer-a', 'peel-layer-b', 'stable-terminal'];

const hostContexts = new WeakMap();

const BLUE_HEX = '#00e0ff';
const RED_HEX = '#ff2942';

const SVG_BLUE_DIAMOND = `<svg viewBox="0 0 12 12" width="12" height="12" style="display:inline-block;vertical-align:middle;flex-shrink:0;"><polygon points="6,1 11,6 6,11 1,6" fill="currentColor"/></svg>`;
const SVG_RED_HEXAGON = `<svg viewBox="0 0 12 12" width="12" height="12" style="display:inline-block;vertical-align:middle;flex-shrink:0;"><polygon points="6,1.2 10.5,3.8 10.5,8.2 6,10.8 1.5,8.2 1.5,3.8" fill="currentColor"/></svg>`;

export function render(host, {
  timeMs = 0,
  fixture = 'timeline',
  seed = 1,
  manual = false,
  onAction,
  reducedMotion = false
} = {}) {
  let ctx = hostContexts.get(host);

  if (ctx && ctx.seed !== seed) {
    dispose(host);
    ctx = null;
  }

  if (!ctx) {
    host.style.position = 'relative';
    host.style.overflow = 'hidden';
    host.style.background = '#030509';

    const root = document.createElement('div');
    root.className = 'e22-stage';
    root.style.cssText = `
      position: absolute;
      z-index: 2;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'SF Pro Display', monospace, sans-serif;
      user-select: none;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: clamp(6px, 1.8cqi, 12px);
      box-sizing: border-box;
    `;

    root.innerHTML = `
      <style>
        .e22-stage * { box-sizing: border-box; }
        .e22-hud-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          z-index: 2;
          pointer-events: none;
        }
        .e22-badge-status {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 3px 8px;
          border-radius: 4px;
          background: rgba(10, 16, 28, 0.85);
          border: 1px solid rgba(0, 224, 255, 0.45);
          color: #e2e8f0;
          font-size: clamp(10px, 2.2cqi, 12px);
          font-weight: 600;
          letter-spacing: 0.3px;
          backdrop-filter: blur(4px);

        }
        .e22-filter-icon {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          line-height: 1;
        }
      </style>
      <div class="e22-hud-top">
        <div class="e22-badge-status">
          <span class="e22-filter-icon">${SVG_BLUE_DIAMOND}</span>
          <span class="e22-status-text">BLUE 観測</span>
        </div>
      </div>
    `;

    host.appendChild(root);

    const surface = createE22Surface(host, { seed });
    const statusText = root.querySelector('.e22-status-text');
    const filterIcon = root.querySelector('.e22-filter-icon');
    const badgeStatus = root.querySelector('.e22-badge-status');

    ctx = {
      root,
      seed,
      surface,
      statusText,
      filterIcon,
      badgeStatus
    };
    hostContexts.set(host, ctx);
  }

  ctx.onAction = onAction;

  // Animation timeline & layer state derivation
  let layerA = 1.0;
  let layerB = 1.0;
  let peelA = 0.0;
  let peelB = 0.0;
  const starGlow = 1.0; // Fixed constant star emission across all phases
  let phaseName = 'all-layers';
  let filterColor = [0.0, 0.88, 1.0];
  let filterType = 'blue';
  let labelText = 'BLUE 観測';

  if (reducedMotion) {
    if (fixture === 'peel-layer-a') {
      // Layer A removed, Layer B and constellation preserved
      layerA = 0.0;
      layerB = 1.0;
      peelA = 1.0;
      peelB = 0.0;
      filterColor = [0.0, 0.88, 1.0];
      filterType = 'blue';
      phaseName = 'post-peel-a';
      labelText = 'BLUE 観測';
    } else if (fixture === 'peel-layer-b') {
      // Layer B removed, constellation preserved
      layerA = 0.0;
      layerB = 0.0;
      peelA = 1.0;
      peelB = 1.0;
      filterColor = [1.0, 0.16, 0.26];
      filterType = 'red';
      phaseName = 'post-peel-b';
      labelText = 'RED 観測';
    } else {
      // Stable terminal state: all layers removed, 17 stars / 16 edges clear
      layerA = 0.0;
      layerB = 0.0;
      peelA = 1.0;
      peelB = 1.0;
      filterColor = [1.0, 0.16, 0.26];
      filterType = 'red';
      phaseName = 'stable-terminal';
      labelText = 'RED 観測';
    }
  } else if (fixture === 'peel-layer-a') {
    // Individual fixture: Layer A peeling focus with BLUE filter
    filterColor = [0.0, 0.88, 1.0];
    filterType = 'blue';
    labelText = 'BLUE 観測';
    layerB = 1.0;
    peelB = 0.0;
    const t = Math.max(0, Math.min(timeMs, durationMs));

    if (t < 800) {
      layerA = 1.0;
      peelA = 0.0;
      phaseName = 'pre-peel-a';
    } else if (t < 6400) {
      peelA = (t - 800) / 5600.0;
      layerA = 1.0; // Retain presence until peel finish; peelA drives localized surface line front
      phaseName = 'peeling-a';
    } else {
      layerA = 0.0;
      peelA = 1.0;
      phaseName = 'post-peel-a';
    }
  } else if (fixture === 'peel-layer-b') {
    // Individual fixture: Layer B peeling focus with RED filter (Layer A already removed)
    filterColor = [1.0, 0.16, 0.26];
    filterType = 'red';
    labelText = 'RED 観測';
    layerA = 0.0;
    peelA = 1.0;
    const t = Math.max(0, Math.min(timeMs, durationMs));

    if (t < 800) {
      layerB = 1.0;
      peelB = 0.0;
      phaseName = 'pre-peel-b';
    } else if (t < 6400) {
      peelB = (t - 800) / 5600.0;
      layerB = 1.0; // Retain presence until peel finish; peelB drives localized surface line front
      phaseName = 'peeling-b';
    } else {
      layerB = 0.0;
      peelB = 1.0;
      phaseName = 'post-peel-b';
    }
  } else if (fixture === 'stable-terminal') {
    // Terminal state inspection: zero particles, zero residual lines
    layerA = 0.0;
    layerB = 0.0;
    peelA = 1.0;
    peelB = 1.0;
    filterColor = [1.0, 0.16, 0.26];
    filterType = 'red';
    phaseName = 'stable-terminal';
    labelText = 'RED 観測';
  } else {
    // Default: 'timeline' (8000ms duration, stable terminal holding)
    const t = Math.max(0, Math.min(timeMs, durationMs));

    if (t < 4200) {
      filterColor = [0.0, 0.88, 1.0];
      filterType = 'blue';
      labelText = 'BLUE 観測';
    } else {
      filterColor = [1.0, 0.16, 0.26];
      filterType = 'red';
      labelText = 'RED 観測';
    }

    if (t < 1000) {
      // 0 - 1000ms: Initial state, all layers intact
      layerA = 1.0;
      layerB = 1.0;
      peelA = 0.0;
      peelB = 0.0;
      phaseName = 'all-layers';
    } else if (t < 3200) {
      // 1000 - 3200ms: Layer A lines peel into detaching particles (BLUE filter)
      peelA = (t - 1000) / 2200.0;
      layerA = 1.0;
      layerB = 1.0;
      peelB = 0.0;
      phaseName = 'peeling-a';
    } else if (t < 4200) {
      // 3200 - 4200ms: Intermediate stable interval; Layer A gone, Layer B intact
      layerA = 0.0;
      peelA = 1.0;
      layerB = 1.0;
      peelB = 0.0;
      phaseName = 'without-a';
    } else if (t < 6400) {
      // 4200 - 6400ms: Layer B lines peel into detaching particles (RED filter)
      peelB = (t - 4200) / 2200.0;
      layerA = 0.0;
      peelA = 1.0;
      layerB = 1.0;
      phaseName = 'peeling-b';
    } else {
      // 6400 - 8000ms: Stable terminal state. All particles extinguished, 17 stars / 16 edges clear
      layerA = 0.0;
      layerB = 0.0;
      peelA = 1.0;
      peelB = 1.0;
      phaseName = 'stable-terminal';
    }
  }

  // Update DOM status badge & regular SVG filter polygon
  const isBlue = filterType === 'blue';
  const themeHex = isBlue ? BLUE_HEX : RED_HEX;
  const svgIcon = isBlue ? SVG_BLUE_DIAMOND : SVG_RED_HEXAGON;

  const status=phaseName==='peeling-a'?'A剥離中':phaseName==='peeling-b'?'B剥離中':phaseName==='post-peel-a'||phaseName==='without-a'?'A剥離完了':phaseName==='stable-terminal'||phaseName==='post-peel-b'?'星座抽出完了':'観測';
  ctx.statusText.textContent = (isBlue?'BLUE':'RED')+' · '+status;
  if (ctx.filterIcon.innerHTML !== svgIcon) {
    ctx.filterIcon.innerHTML = svgIcon;
  }
  ctx.filterIcon.style.color = themeHex;
  ctx.badgeStatus.style.borderColor = isBlue ? 'rgba(0, 224, 255, 0.45)' : 'rgba(255, 41, 66, 0.45)';
  ctx.badgeStatus.style.boxShadow = isBlue ? '0 0 8px rgba(0, 224, 255, 0.15)' : '0 0 8px rgba(255, 41, 66, 0.15)';

  // Scoped host dataset properties (technical metrics kept out of product HUD)
  host.dataset.phaseState = phaseName;
  host.dataset.layerA = layerA.toFixed(3);
  host.dataset.layerB = layerB.toFixed(3);
  host.dataset.peelA = peelA.toFixed(3);
  host.dataset.peelB = peelB.toFixed(3);
  host.dataset.starGlow = starGlow.toFixed(3);
  host.dataset.filterType = filterType;
  host.dataset.filterColor = filterColor.map(v => v.toFixed(2)).join(',');
  host.dataset.effectId = 'E22';
  // Note: activeParticles is written directly by surface based on real alive particle count

  // Synchronous 3D WebGL2 surface draw
  ctx.surface.draw({
    filterColor,
    layerA,
    layerB,
    peelA,
    peelB,
    starGlow,
    timeMs,
    seed
  });
}

export function dispose(host) {
  const ctx = hostContexts.get(host);
  if (ctx) {
    disposeE22Surface(host);
    ctx.root.remove();
    hostContexts.delete(host);
    for (const key of [
      'phaseState',
      'layerA',
      'layerB',
      'peelA',
      'peelB',
      'starGlow',
      'filterType',
      'filterColor',
      'activeParticles',
      'effectId',
      'particleCapacity',
      'particleOrigins'
    ]) {
      delete host.dataset[key];
    }
  }
}


