/**
 * E14-v1.js
 * Effect E14: AR干渉除去・観測復旧 (Interference Removal & Observation Restoration) - Version 1
 *
 * Specifications & Contract:
 * - Export durationMs: 4000, loopHoldMs: 2000
 * - Export fixtures: ['timeline', 'normal', 'duplicate', 'late-rejoin', 'manual-result'] (timeline first)
 * - Export render(host, { timeMs, fixture, seed, manual, onAction, reducedMotion }), dispose(host)
 * - Deterministic: purely driven by timeMs and seed. No autonomous RAF, setInterval, setTimeout, or CSS animations.
 * - Host isolation via WeakMap. Complete teardown on dispose(host).
 * - Real 3352-triangle Black Bismuth mesh rendered to single FBO with postprocess scan-sliver and chromatic aberration.
 *   FBO alpha stores uncleared metadata so postprocess distortion is localized strictly to uncleared facets.
 * - 3 Render Phases:
 *     Phase 1 (0 - 999ms): Interference Active (interference=1.0, clearRadius=0.0). Full scan sliver & aberration.
 *     Phase 2 (1000 - 3499ms): Removal & Convergence (interference=1.0, clearRadius expands 0.0->0.28m).
 *                              Facet distortion clears progressively from center outward via localClear mask;
 *     Phase 3 (>= 3500ms): Restored & Settled (interference=0.0, clearRadius=0.35m). Complete calm stationary observation.
 * - Framing & Aspect:
 *     - Common framing: scale 1.96, center [0.5, 0.39] avoiding bottom controls; aspect corrected for non-4:3 viewports.
 * - Notification Protocol:
 *     - Only when reaching display completion (>= 3500ms), emit onAction('INTERFERENCE_REMOVAL_PRESENTED', ...) exactly once per playback.
 *     - Duplicate runs, late rejoin, or slight backwards seek within >= 3500ms emit 0 extra notifications.
 *     - Seeking explicitly below 3500ms permits exactly 1 subsequent completion presentation.
 *     - Emitted guard set true prior to invocation for synchronous reentrant safety.
 *     - References latest onAction callback.
 * - Gate & Puzzle Unlock Policy:
 *     - SCAN remains LOCKED throughout Phase 1, Phase 2, and initial Phase 3 completion.
 *     - Filter progression: Phase 1 NONE -> Phase 2 NONE -> Phase 3 BLUE -> RESULT accepted SCAN enabled.
 *     - RESULT acceptance is sticky across seeks, host-isolated. Compatible with manual.resultAccepted,
 *       manual.finalPuzzleUnlocked, manual.result === 'ok', manual.result.ok, manual.status === 'ok'.
 *     - No floor re-observation gate.
 * - UI Presentation:
 *     - Minimal Japanese status readout (『干渉中』『除去中』『復旧確認待ち』『観測再開』).
 *     - Filter NONE dashed circle, Filter BLUE solid circle.
 *     - SCAN locked static subdued hatch pattern.
 *     - Fits tightly even in narrow 332px stage widths without control overlap.
 * - Reduced Motion:
 *     - Settled terminal state (zero interference, complete clear radius, steady BLUE observation).
 */

import { createSubstance } from './E14-surface.js';

export const durationMs = 4000;
export const loopHoldMs = 2000;
export const fixtures = ['timeline', 'normal', 'duplicate', 'late-rejoin', 'manual-result'];

const instances = new WeakMap();

export function render(host, {
  timeMs = 0,
  fixture = 'timeline',
  seed = 42,
  manual,
  onAction,
  reducedMotion = false
} = {}) {
  if (!host) return;

  let instance = instances.get(host);
  if (!instance) {
    instance = {
      cleanups: [],
      substance: null,
      removalPresentedEmitted: false,
      manualResultAccepted: false,
      latestOnAction: null,
      lastTime: undefined
    };
    instances.set(host, instance);
  }

  // Update latest callback reference
  instance.latestOnAction = onAction;

  const baseSeed = Number(seed) || 42;
  let effectiveTime = Number(timeMs) || 0;
  effectiveTime = reducedMotion ? 3500 : Math.min(durationMs, Math.max(0, effectiveTime));

  // Reset presentation guard ONLY when explicitly seeking back below 3500ms
  if (effectiveTime < 3500) {
    instance.removalPresentedEmitted = false;
  }
  instance.lastTime = effectiveTime;

  // Handle fixture specific baseline offsets
  if (fixture === 'normal') {
    effectiveTime = Math.max(effectiveTime, 3500);
  } else if (fixture === 'late-rejoin' && effectiveTime < 2000) {
    effectiveTime = 2000;
  }

  // Calculate 3-Phase Progression:
  // Phase 1 (0 - 999ms): Interference active (interference = 1.0, clearRadius = 0.0)
  // Phase 2 (1000 - 3499ms): Center-to-outer clear expansion (interference = 1.0, progressive localClear)
  // Phase 3 (>= 3500ms): Restored stationary observation (interference = 0.0, clearRadius = 0.35)
  let phase = 1;
  let interference = 1.0;
  let clearRadius = 0.0;

  if (fixture === 'normal' || reducedMotion) {
    phase = 3;
    interference = 0.0;
    clearRadius = 0.35;
  } else {
    if (effectiveTime < 1000) {
      phase = 1;
      interference = 1.0;
      clearRadius = 0.0;
    } else if (effectiveTime < 3500) {
      phase = 2;
      const progress = (effectiveTime - 1000) / 2500; // 0.0 -> 1.0
      // Interference remains 1.0 during Phase 2; localClear removes distortions sequentially from center outward
      interference = 1.0;
      clearRadius = progress * 0.28; // Expands across 0.24m substance
    } else {
      phase = 3;
      interference = 0.0;
      clearRadius = 0.35;
    }
  }

  // Determine sticky RESULT acceptance (compatible across all parameter formats)
  const isManualAccepted = Boolean(
    manual?.resultAccepted ||
    manual?.finalPuzzleUnlocked ||
    manual?.result === 'ok' ||
    manual?.result?.ok === true ||
    manual?.status === 'ok' ||
    (fixture === 'manual-result' && manual?.unlocked)
  );

  if (isManualAccepted) {
    instance.manualResultAccepted = true;
  }

  // normal fixture is pre-accepted; timeline terminal waits for confirmation
  const isResultAccepted = (fixture === 'normal') || (phase === 3 && instance.manualResultAccepted);
  const isScanLocked = !isResultAccepted;

  // DOM Container Initialization
  let container = host.querySelector('.e14-container');
  if (!container) {
    host.innerHTML = '';
    container = document.createElement('div');
    container.className = 'e14-container';
    container.style.cssText = `
      position: relative;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      margin: 0 auto;
      background-color: #030712;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      user-select: none;
      box-sizing: border-box;
      color: #ffffff;
    `;

    // 1. WebGL2 Black Bismuth Surface Layer (Single FBO + post-process, no 2D background image)
    const meshHost = document.createElement('div');
    meshHost.className = 'e14-mesh-host';
    meshHost.style.cssText = `
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 1;
    `;
    container.appendChild(meshHost);

    try {
      instance.substance = createSubstance(meshHost);
    } catch (e) {
      instances.delete(host);
      host.replaceChildren();
      throw e;
    }

    // 2. Minimal Header (Compact Japanese readout, no pills or emojis)
    const hudHeader = document.createElement('div');
    hudHeader.className = 'e14-hud-header';
    hudHeader.style.cssText = `
      position: absolute;
      top: 8px;
      left: 10px;
      right: 10px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      line-height: 1.3;
      pointer-events: none;
      z-index: 10;
    `;
    hudHeader.innerHTML = `
      <div class="e14-status-area" style="display:flex;align-items:center;gap:6px;">
        <span class="e14-status-dot" style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#ef4444;"></span>
        <span class="e14-status-text" style="font-size:11px;font-weight:600;letter-spacing:0.02em;color:#fca5a5;">干渉中</span>
      </div>
    `;
    container.appendChild(hudHeader);

    // 3. Compact Bottom Controls Bar (Fits narrow 332px stage width)
    const controlsBar = document.createElement('div');
    controlsBar.className = 'e14-controls-bar';
    controlsBar.style.cssText = `
      position: absolute;
      bottom: 8px;
      left: 8px;
      right: 8px;
      display: flex;
      gap: 8px;
      z-index: 10;
    `;
    controlsBar.innerHTML = `
      <button type="button" class="e14-btn e14-btn-filter" style="
        flex: 1;
        height: 36px;
        min-width: 0;
        background: #0f172a;
        color: #94a3b8;
        border: 1px solid #1e293b;
        border-radius: 6px;
        font-size: 12px;
        font-weight: 600;
        cursor: not-allowed;
        outline: none;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 0 4px;
        box-sizing: border-box;
      " disabled tabindex="-1">
        <svg class="e14-filter-icon" width="13" height="13" viewBox="0 0 16 16">
          <circle cx="8" cy="8" r="6" fill="none" stroke="#64748b" stroke-width="1.8" stroke-dasharray="3 2" />
        </svg>
        <span class="e14-filter-label">Filter NONE</span>
      </button>
      <button type="button" class="e14-btn e14-btn-scan" style="
        flex: 1;
        height: 36px;
        min-width: 0;
        background: repeating-linear-gradient(45deg, #0f172a, #0f172a 6px, #1e293b 6px, #1e293b 12px);
        color: #64748b;
        border: 1px solid #334155;
        border-radius: 6px;
        font-size: 12px;
        font-weight: 600;
        cursor: not-allowed;
        outline: none;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0 4px;
        box-sizing: border-box;
      " disabled tabindex="-1">SCAN</button>
    `;
    container.appendChild(controlsBar);

    // Event Listeners for local control
    const filterBtn = controlsBar.querySelector('.e14-btn-filter');
    const scanBtn = controlsBar.querySelector('.e14-btn-scan');

    const handleFilterClick = () => {
      if (!filterBtn.disabled && typeof instance.latestOnAction === 'function') {
        instance.latestOnAction('local-control', { control: 'filter' });
      }
    };
    const handleScanClick = () => {
      if (!scanBtn.disabled && typeof instance.latestOnAction === 'function') {
        instance.latestOnAction('local-control', { control: 'scan' });
      }
    };

    filterBtn.addEventListener('click', handleFilterClick);
    scanBtn.addEventListener('click', handleScanClick);

    instance.cleanups.push(() => {
      filterBtn.removeEventListener('click', handleFilterClick);
      scanBtn.removeEventListener('click', handleScanClick);
    });

    host.appendChild(container);
  }

  // Update container dataset for testing and audit
  container.dataset.phase = String(phase);
  container.dataset.interferenceIntensity = (phase === 3 ? 0 : 1).toFixed(3);
  container.dataset.scanLocked = String(isScanLocked);
  container.dataset.filter = (phase === 3) ? 'BLUE' : 'NONE';
  container.dataset.resultAccepted = String(isResultAccepted);
  container.dataset.removalPresented = String(instance.removalPresentedEmitted);
  container.dataset.fixture = fixture;
  container.dataset.reducedMotion = String(reducedMotion);

  // 1. Dynamic WebGL2 Metal Mesh Update (Scale 1.96, center [0.5, 0.39] avoiding bottom controls)
  if (instance.substance) {
    instance.substance.draw({
      framing: { scale: 1.96, center: [0.5, 0.39] },
      interference: reducedMotion ? 0 : interference,
      clearRadius: reducedMotion ? 0.35 : clearRadius,
      noiseSeed: reducedMotion || phase === 3 ? baseSeed : (effectiveTime % 1000) / 1000 + baseSeed,
      timeMs: effectiveTime
    });
  }

  // 2. Minimal Japanese Status Readout Update
  const statusDot = container.querySelector('.e14-status-dot');
  const statusText = container.querySelector('.e14-status-text');

  if (statusDot && statusText) {
    if (phase === 1) {
      statusDot.style.background = '#ef4444';
      statusText.style.color = '#fca5a5';
      statusText.textContent = '干渉中';
    } else if (phase === 2) {
      statusDot.style.background = '#f59e0b';
      statusText.style.color = '#fcd34d';
      statusText.textContent = '除去中';
    } else {
      if (isResultAccepted) {
        statusDot.style.background = '#22c55e';
        statusText.style.color = '#86efac';
        statusText.textContent = '観測再開';
      } else {
        statusDot.style.background = '#3b82f6';
        statusText.style.color = '#93c5fd';
        statusText.textContent = '復旧確認待ち';
      }
    }
  }

  // 3. Dynamic Controls Buttons Update
  // Progression:
  // Phase 1: Filter NONE (disabled) + SCAN (disabled)
  // Phase 2: Filter NONE (disabled) + SCAN (disabled)
  // Phase 3: Filter BLUE (disabled) + SCAN (disabled) [Waiting RESULT]
  // RESULT Accepted: Filter BLUE (enabled) + SCAN (enabled)
  const filterBtn = container.querySelector('.e14-btn-filter');
  const filterIcon = container.querySelector('.e14-filter-icon');
  const filterLabel = container.querySelector('.e14-filter-label');
  const scanBtn = container.querySelector('.e14-btn-scan');

  if (filterBtn && filterIcon && filterLabel && scanBtn) {
    if (phase < 3) {
      // Phase 1 & 2: NONE dashed circle, disabled
      filterBtn.disabled = true;
      filterBtn.setAttribute('tabindex', '-1');
      filterBtn.style.cursor = 'not-allowed';
      filterBtn.style.background = '#0f172a';
      filterBtn.style.borderColor = '#1e293b';
      filterBtn.style.color = '#94a3b8';
      filterLabel.textContent = 'Filter NONE';
      filterIcon.innerHTML = '<circle cx="8" cy="8" r="6" fill="none" stroke="#64748b" stroke-width="1.8" stroke-dasharray="3 2" />';

      scanBtn.disabled = true;
      scanBtn.setAttribute('tabindex', '-1');
      scanBtn.style.cursor = 'not-allowed';
      scanBtn.style.background = 'repeating-linear-gradient(45deg, #0f172a, #0f172a 6px, #1e293b 6px, #1e293b 12px)';
      scanBtn.style.borderColor = '#334155';
      scanBtn.style.color = '#64748b';
    } else {
      // Phase 3: Filter BLUE
      if (isScanLocked) {
        // Restored but waiting RESULT: Filter BLUE disabled, SCAN locked hatch
        filterBtn.disabled = true;
        filterBtn.setAttribute('tabindex', '-1');
        filterBtn.style.cursor = 'not-allowed';
        filterBtn.style.background = '#0f172a';
        filterBtn.style.borderColor = '#1e293b';
        filterBtn.style.color = '#93c5fd';
        filterLabel.textContent = 'Filter BLUE';
        filterIcon.innerHTML = '<path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="#3b82f6" stroke="#60a5fa" stroke-width="1.5" />';

        scanBtn.disabled = true;
        scanBtn.setAttribute('tabindex', '-1');
        scanBtn.style.cursor = 'not-allowed';
        scanBtn.style.background = 'repeating-linear-gradient(45deg, #0f172a, #0f172a 6px, #1e293b 6px, #1e293b 12px)';
        scanBtn.style.borderColor = '#334155';
        scanBtn.style.color = '#64748b';
      } else {
        // RESULT Accepted: Filter BLUE enabled, SCAN enabled
        filterBtn.disabled = false;
        filterBtn.removeAttribute('tabindex');
        filterBtn.style.cursor = 'pointer';
        filterBtn.style.background = '#1e293b';
        filterBtn.style.borderColor = '#3b82f6';
        filterBtn.style.color = '#bfdbfe';
        filterLabel.textContent = 'Filter BLUE';
        filterIcon.innerHTML = '<path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="#3b82f6" stroke="#93c5fd" stroke-width="1.5" />';

        scanBtn.disabled = false;
        scanBtn.removeAttribute('tabindex');
        scanBtn.style.cursor = 'pointer';
        scanBtn.style.background = '#2563eb';
        scanBtn.style.borderColor = '#3b82f6';
        scanBtn.style.color = '#ffffff';
      }
    }
  }

  // Synchronous reentrant safe presentation notification after drawing restored frame & UI
  if (phase === 3 && fixture !== 'normal' && !instance.removalPresentedEmitted && instance.substance) {
    instance.removalPresentedEmitted = true;
    container.dataset.removalPresented = 'true';
    instance.latestOnAction?.('INTERFERENCE_REMOVAL_PRESENTED', {});
  }
}

export function dispose(host) {
  if (!host) return;
  const instance = instances.get(host);
  if (!instance) return;

  for (const cleanup of instance.cleanups) {
    try {
      cleanup();
    } catch (_) {
      // Ignore cleanup error
    }
  }

  if (instance.substance) {
    try {
      instance.substance.dispose();
    } catch (_) {
      // Ignore substance dispose error
    }
  }

  host.replaceChildren();
  instances.delete(host);
}

