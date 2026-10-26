/**
 * E11-v9.js
 * Effect E11: AR干渉警告 (Interference Warning) - Version 9
 *
 * Specifications & Accepted Design:
 * - Real 3D WebGL2 Black Bismuth mesh (3352 triangles) + Centaurus 17 stars / 16 edges + Layer A/B concealment.
 * - Dedicated Blue Filter emission (uSignalStrength) fades synchronously on interference.
 * - Tear horizontal synchronization using FULL WIDTH bands sampled from same actual observation frame.
 * - Fill displaced edges with adjacent same-frame column sample (no black hole SVG mask, no missing rectangles, no edge garbage).
 * - Peak localized red/cyan chromatic split visible along actual image ridges.
 * - At most two thin brief dropout scan lines; no fullscreen snow/strobe.
 * - Interference control state Filter NONE + lock from EXACT 750ms; normal BLUE before boundary.
 * - Footer BLUE diamond -> NONE dashed circle / static blocked hatch, scan disabled and lock shape.
 * - Small Japanese HUD: '観測中' / '干渉中' / '操作停止'. Center 65% exclusion zone unobstructed.
 * - Deterministic driven purely by timeMs and seed. No RAF, timers, CSS animations, CSS transitions, Math.random.
 * - Time clamped to 6000ms max, late-rejoin restores settled state.
 * - Zero automatic render notifications; real clicks emit onAction('local-control', { control: 'filter' | 'scan' }).
 * - Per-host lifecycle isolation via WeakMap; safe multi-host disposal.
 */

import { createE11Surface, disposeE11Surface } from './E11-surface.js';

export const durationMs = 6000;
export const loopHoldMs = 2000;
export const fixtures = ['interference', 'normal', 'duplicate', 'late-rejoin'];

const instances = new WeakMap();

/**
 * Deterministic pseudo-random number generator [0, 1) based on integer seed.
 */
function pseudoNoise(val) {
  const x = Math.sin(Number(val) * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Define deterministic full-width horizontal slice bands across stage height (percentages).
 */
const SLICE_BANDS = [
  { start: 0.13, end: 0.18, weight: 1.0 },
  { start: 0.25, end: 0.30, weight: -0.85 },
  { start: 0.35, end: 0.42, weight: 1.4 },
  { start: 0.48, end: 0.54, weight: -1.1 },
  { start: 0.59, end: 0.66, weight: 1.5 },
  { start: 0.72, end: 0.77, weight: -1.2 },
  { start: 0.83, end: 0.88, weight: 0.75 }
];

export function render(host, { timeMs = 0, fixture = 'normal', reducedMotion = false, onAction, seed = 42 } = {}) {
  if (!host) return;

  let instance = instances.get(host);
  if (!instance) {
    instance = { cleanups: [], surface: null };
    instances.set(host, instance);
  }

  const baseSeed = Number(seed) || 42;
  const rawTime = Number(timeMs) || 0;
  // CLAMP all time>=6000 exactly static, including readout
  const effectiveTime = Math.min(6000, Math.max(0, rawTime));

  let actualTime = effectiveTime;
  // late-rejoin fixture restores directly to the settled subtle periodic state (>= 2000ms)
  if (fixture === 'late-rejoin' && actualTime < 2000) {
    actualTime = 2000;
  }

  // Phase calculation:
  // 0: Normal observation (0 - 749ms)
  // 1: Severe rupture / peak shock (750 - 949ms)
  // 2: Attenuation / decay (950 - 1999ms)
  // 3: Calm periodic subtle glitch (2000 - 6000ms)
  let phase = 0;
  if (fixture === 'interference' || fixture === 'duplicate' || fixture === 'late-rejoin') {
    if (actualTime < 750) {
      phase = 0;
    } else if (actualTime < 950) {
      phase = 1;
    } else if (actualTime < 2000) {
      phase = 2;
    } else {
      phase = 3;
    }
  }

  const isInterferenceActive = phase >= 1;
  const isLocked = isInterferenceActive;
  const filterState = isLocked ? 'NONE' : 'BLUE';

  // Blue pattern signal strength: fades synchronously during shock, extinguished by attenuation
  let signalStrength = 1.0;
  if (fixture !== 'normal') {
    if (actualTime < 750) {
      signalStrength = 1.0;
    } else if (reducedMotion && isLocked) {
      // When reducedMotion && isLocked, signalStrength=0 immediately (no animated fade)
      signalStrength = 0.0;
    } else if (actualTime < 950) {
      // Visual residual blue fade after 750ms is disappearing illustration only
      const tNorm = (actualTime - 750) / 200;
      signalStrength = Math.max(0, 1.0 - tNorm * 1.5);
    } else {
      signalStrength = 0.0;
    }
  }

  // Glitch and chromatic parameters calculation (strictly deterministic)
  let peakDisplacement = 0;
  let chromaSplitPx = 0;
  let chromaOpacity = 0;
  let showDropout = false;
  let dropout1YPct = 0.42;
  let dropout2YPct = 0.68;
  let quantizeStep = 1;

  if (isInterferenceActive && !reducedMotion) {
    if (phase === 1) {
      // 750 - 950ms: Severe rupture (peak at ~820-850ms)
      const tNorm = (actualTime - 750) / 200;
      const envelope = Math.sin(tNorm * Math.PI);
      peakDisplacement = 12 * (0.35 + 0.65 * envelope);
      chromaSplitPx = 6.0 * envelope;
      chromaOpacity = 0.45 * envelope;
      showDropout = actualTime >= 810 && actualTime <= 885;
      const n1 = pseudoNoise(Math.floor(actualTime / 25) + baseSeed);
      const n2 = pseudoNoise(Math.floor(actualTime / 25) + baseSeed + 13);
      dropout1YPct = 0.35 + 0.25 * n1;
      dropout2YPct = 0.60 + 0.20 * n2;
      quantizeStep = 2;
    } else if (phase === 2) {
      // 950 - 2000ms: Attenuation
      const decayNorm = 1 - (actualTime - 950) / 1050;
      const smoothDecay = Math.pow(decayNorm, 1.15);
      peakDisplacement = 9.0 * smoothDecay;
      chromaSplitPx = 3.0 * smoothDecay;
      chromaOpacity = 0.32 * smoothDecay;
      showDropout = false;
      quantizeStep = 1;
    } else if (phase === 3) {
      // 2000 - 6000ms: Retain 1-2 faint ~2px horizontal traces plus small deterministic bursts
      const cycleTime = (actualTime - 2000) % 2000;
      let burstShift = 0;
      if (cycleTime < 160) {
        const burstNorm = Math.sin((cycleTime / 160) * Math.PI);
        burstShift = 2.5 * burstNorm;
        chromaSplitPx = 1.2 * burstNorm;
        chromaOpacity = 0.12 * burstNorm;
      }
      peakDisplacement = burstShift;
      showDropout = false;
      quantizeStep = 1;
    }
  }

  // DOM initialization
  let container = host.querySelector('.e11-v9-container');
  if (!container) {
    host.innerHTML = '';
    container = document.createElement('div');
    container.className = 'e11-v9-container';
    container.style.cssText = `
      position: relative;
      container-type: inline-size;
      width: 100%;
      height: 100%;
      aspect-ratio: 4 / 3;
      margin: 0 auto;
      background-color: #030712;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      user-select: none;
      box-sizing: border-box;
      color: #ffffff;
    `;

    // 1. Visible 2D composition canvas (receives horizontal strips sampled from the 3D surface)
    const displayCanvas = document.createElement('canvas');
    displayCanvas.className = 'e11-v9-display-canvas';
    displayCanvas.style.cssText = `
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      display: block;
      pointer-events: none;
      z-index: 1;
    `;
    container.appendChild(displayCanvas);

    // 2. Initialize hidden 3D WebGL2 surface renderer inside container
    instance.surface = createE11Surface(container);
    instance.cleanups.push(() => {
      disposeE11Surface(container);
      instance.surface = null;
    });

    // 3. Thin top status line
    const topStatusLine = document.createElement('div');
    topStatusLine.className = 'e11-v9-status-line';
    topStatusLine.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 2px;
      background: #3b82f6;
      pointer-events: none;
      z-index: 10;
      box-sizing: border-box;
    `;
    container.appendChild(topStatusLine);

    // 4. Header HUD: Small Japanese indicators, unobscured center sight (no center card)
    const hudHeader = document.createElement('div');
    hudHeader.className = 'e11-v9-hud-header';
    hudHeader.style.cssText = `
      position: absolute;
      top: 10px;
      left: 12px;
      right: 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      line-height: 1.4;
      pointer-events: none;
      z-index: 20;
    `;
    hudHeader.innerHTML = `
      <div style="display:flex;align-items:center;gap:6px;">
        <span class="e11-v9-badge" style="
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 2px 8px;
          border-radius: 4px;
          font-size: 12px;
          font-weight: 600;
          letter-spacing: 0.03em;
          background: rgba(15, 23, 42, 0.75);
          border: 1px solid rgba(34, 197, 94, 0.5);
          color: #86efac;
        ">
          <span class="e11-v9-badge-dot" style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#22c55e;"></span>
          <span class="e11-v9-badge-text">観測中</span>
        </span>
        <span class="e11-v9-status-label" style="font-size:12px;color:#94a3b8;letter-spacing:0.02em;">観測信号正常</span>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        <div class="e11-v9-lock-indicator" style="
          display: none;
          align-items: center;
          gap: 4px;
          color: #fca5a5;
          font-size: 12px;
          font-weight: 600;
          background: rgba(30, 15, 20, 0.85);
          padding: 2px 7px;
          border-radius: 4px;
          border: 1px solid rgba(239, 68, 68, 0.5);
        ">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-label="操作停止">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
          </svg>
          <span>操作停止</span>
        </div>
        <div class="e11-v9-time-readout" style="
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: 12px;
          color: #cbd5e1;
          padding: 2px 7px;
          background: rgba(15, 23, 42, 0.75);
          border-radius: 4px;
          border: 1px solid rgba(148, 163, 184, 0.25);
          min-width: 42px;
          text-align: right;
        ">0.00s</div>
      </div>
    `;
    container.appendChild(hudHeader);

    // 5. Stable Bottom Controls Bar (Zero jitter, responsive)
    const controlsBar = document.createElement('div');
    controlsBar.className = 'e11-v9-controls-bar';
    controlsBar.style.cssText = `
      position: absolute;
      bottom: 12px;
      left: 12px;
      right: 12px;
      display: flex;
      gap: 10px;
      z-index: 20;
    `;
    controlsBar.innerHTML = `
      <button type="button" class="e11-v9-btn e11-v9-btn-filter" style="
        flex: 1;
        height: 38px;
        background: #1e293b;
        color: #f1f5f9;
        border: 1px solid #475569;
        border-radius: 6px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        outline: none;
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      ">
        <svg class="e11-v9-filter-indicator" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style="display:inline-block;margin-right:6px;vertical-align:middle;"><path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="#38bdf8" stroke="#7dd3fc" stroke-width="1"/></svg>
        <span>Filter BLUE</span>
      </button>
      <button type="button" class="e11-v9-btn e11-v9-btn-scan" style="
        flex: 1;
        height: 38px;
        background: #2563eb;
        color: #ffffff;
        border: 1px solid #3b82f6;
        border-radius: 6px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        outline: none;
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      ">
        <span>SCAN</span>
      </button>
    `;
    container.appendChild(controlsBar);

    // Real click handlers (Only explicit user interactions emit onAction)
    const filterBtn = controlsBar.querySelector('.e11-v9-btn-filter');
    const scanBtn = controlsBar.querySelector('.e11-v9-btn-scan');

    const handleFilterClick = () => {
      if (!filterBtn.disabled && container._action) {
        container._action('local-control', { control: 'filter' });
      }
    };
    const handleScanClick = () => {
      if (!scanBtn.disabled && container._action) {
        container._action('local-control', { control: 'scan' });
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

  // Update action callback reference
  container._action = onAction;

  // Metadata attributes on container for audit and state verification
  container.dataset.phase = String(phase);
  container.dataset.locked = String(isLocked);
  container.dataset.filter = filterState;
  container.dataset.reducedMotion = String(reducedMotion);
  container.dataset.autoNotifications = '0';
  container.dataset.fixture = fixture;
  container.dataset.signalStrength = signalStrength.toFixed(3);
  container.dataset.timeMs = String(actualTime);
  container.dataset.version = 'v9';

  // 1. Render 3D WebGL2 surface into hidden source canvas
  const rect = host.getBoundingClientRect();
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round((rect.width || 400) * dpr));
  const h = Math.max(1, Math.round((rect.height || 300) * dpr));

  if (instance.surface) {
    instance.surface.draw({
      signalStrength,
      width: w,
      height: h,
      framing: { scale: 1.72, center: [0.5, 0.40] }
    });
  }

  // Snapshot the completed observation frame once before applying Canvas2D filters.
  // A fresh CPU-backed source also avoids browser filter caches retaining an earlier GL frame.
  if (!instance.frameSource) instance.frameSource = document.createElement('canvas');
  const frameSource = instance.frameSource;
  if (frameSource.width !== w || frameSource.height !== h) { frameSource.width = w; frameSource.height = h; }
  const frameContext = frameSource.getContext('2d', { willReadFrequently: true });
  frameContext.clearRect(0, 0, w, h);
  frameContext.drawImage(instance.surface.canvas, 0, 0, w, h);

  // 2. Compose full-width horizontal bands with synchronization tearing onto visible 2D canvas
  const displayCanvas = container.querySelector('.e11-v9-display-canvas');
  if (displayCanvas && instance.surface) {
    if (displayCanvas.width !== w || displayCanvas.height !== h) {
      displayCanvas.width = w;
      displayCanvas.height = h;
    }

    const ctx = displayCanvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, w, h);
    // Draw complete base frame from authentic 3D surface
    ctx.drawImage(frameSource, 0, 0, w, h);

    if (isInterferenceActive && !reducedMotion) {
      if (phase === 1 || phase === 2) {
        SLICE_BANDS.forEach((band, idx) => {
          const yStart = Math.round(band.start * h);
          const yEnd = Math.round(band.end * h);
          const bandH = yEnd - yStart;
          if (bandH <= 0) return;

          let shift = 0;
          if (phase === 1) {
            const stepIdx = Math.floor(actualTime / 35) + idx * 7 + baseSeed;
            const sample = pseudoNoise(stepIdx);
            const dir = (idx % 2 === 0 ? 1 : -1);
            const rawShift = dir * (0.35 + 0.65 * sample) * peakDisplacement * Math.abs(band.weight);
            shift = Math.round(rawShift / quantizeStep) * quantizeStep;
          } else if (phase === 2) {
            const stepIdx = Math.floor(actualTime / 50) + idx * 5 + baseSeed;
            const sample = pseudoNoise(stepIdx);
            const dir = (idx % 2 === 0 ? 1 : -1);
            const rawShift = dir * (0.50 + 0.50 * sample) * peakDisplacement * Math.abs(band.weight);
            shift = Math.round(rawShift);
          }

          if (shift !== 0) {
            const dx = shift;
            // Clear entire full-width destination band before adjacent edge-fill+shift draw
            // so original unshifted ridges disappear (no double-image)
            ctx.clearRect(0, yStart, w, bandH);

            if (dx > 0) {
              // Fill displaced left edge with adjacent same-frame column sample
              ctx.drawImage(frameSource, 0, yStart, 1, bandH, 0, yStart, dx, bandH);
              // Draw shifted slice
              ctx.drawImage(frameSource, 0, yStart, w - dx, bandH, dx, yStart, w - dx, bandH);
            } else {
              // Draw shifted slice
              ctx.drawImage(frameSource, -dx, yStart, w + dx, bandH, 0, yStart, w + dx, bandH);
              // Fill displaced right edge with adjacent same-frame column sample
              ctx.drawImage(frameSource, w - 1, yStart, 1, bandH, w + dx, yStart, -dx, bandH);
            }

            // Localized red/cyan chromatic split along ridges
            if (chromaSplitPx > 0.4 && chromaOpacity > 0.02) {
              const splitPx = Math.round(chromaSplitPx);
              ctx.save();
              ctx.globalCompositeOperation = 'screen';
              ctx.globalAlpha = chromaOpacity;
              try {
                ctx.filter = 'grayscale(1) contrast(3) brightness(1.4) sepia(1) saturate(5) hue-rotate(310deg)';
                ctx.drawImage(frameSource, 0, yStart, w, bandH, dx - splitPx, yStart, w, bandH);
                ctx.filter = 'grayscale(1) contrast(3) brightness(1.4) sepia(1) saturate(5) hue-rotate(150deg)';
                ctx.drawImage(frameSource, 0, yStart, w, bandH, dx + splitPx, yStart, w, bandH);
              } catch (_) {}
              ctx.restore();
            }
          }
        });

        // At most two thin brief dropout scan lines during peak shock
        if (showDropout) {
          const y1 = Math.round(dropout1YPct * h);
          const y2 = Math.round(dropout2YPct * h);
          ctx.fillStyle = '#020617';
          ctx.fillRect(0, y1, w, 2);
          ctx.fillRect(0, y2, w, 2);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
          ctx.fillRect(0, y1, w, 1);
          ctx.fillRect(0, y2, w, 1);
        }
      } else if (phase === 3) {
        // Phase 3: 1-2 narrow 2CSSpx-high strips around band indices 2 and 4 over intact base
        const traceH = Math.max(1, Math.round(2 * dpr));
        const cycleTime = (actualTime - 2000) % 2000;
        let burstShift = 0;
        if (cycleTime < 160) {
          burstShift = 2.5 * dpr * Math.sin((cycleTime / 160) * Math.PI);
        }

        const traces = [
          { y: Math.round(0.385 * h), baseShift: Math.round(4 * dpr), weight: 1.0 },
          { y: Math.round(0.625 * h), baseShift: -Math.round(4 * dpr), weight: -1.0 }
        ];

        traces.forEach(trace => {
          const dx = Math.round(trace.baseShift + burstShift * trace.weight);
          if (dx === 0) return;
          const yTrace = trace.y;
          ctx.save();
          ctx.clearRect(0, yTrace, w, traceH);
          ctx.globalAlpha = 1.0; // Replace sampled pixels so the rupture persists along dark facets
          if (dx > 0) {
            ctx.drawImage(frameSource, 0, yTrace, 1, traceH, 0, yTrace, dx, traceH);
            ctx.drawImage(frameSource, 0, yTrace, w - dx, traceH, dx, yTrace, w - dx, traceH);
          } else {
            ctx.drawImage(frameSource, -dx, yTrace, w + dx, traceH, 0, yTrace, w + dx, traceH);
            ctx.drawImage(frameSource, w - 1, yTrace, 1, traceH, w + dx, yTrace, -dx, traceH);
          }
          ctx.restore();
          // Only expose bright source ridges, never tint an entire background band.
          ctx.save();
          ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = .26;
          ctx.filter = 'grayscale(1) contrast(4) brightness(1.5) sepia(1) saturate(6) hue-rotate(150deg)';
          ctx.drawImage(frameSource, 0, yTrace, w, traceH, dx+1, yTrace, w, traceH);
          ctx.filter = 'grayscale(1) contrast(4) brightness(1.5) sepia(1) saturate(6) hue-rotate(310deg)';
          ctx.drawImage(frameSource, 0, yTrace, w, traceH, dx-1, yTrace, w, traceH);
          ctx.restore();
        });
      }
    }
  }

  // 3. Dynamic Updates: Top status line
  const topStatusLine = container.querySelector('.e11-v9-status-line');
  if (topStatusLine) {
    if (isInterferenceActive) {
      topStatusLine.style.background = '#ef4444';
      topStatusLine.style.boxShadow = '0 0 6px rgba(239, 68, 68, 0.6)';
    } else {
      topStatusLine.style.background = '#3b82f6';
      topStatusLine.style.boxShadow = 'none';
    }
  }

  // 4. Dynamic Updates: HUD Header
  const badge = container.querySelector('.e11-v9-badge');
  const badgeText = container.querySelector('.e11-v9-badge-text');
  const badgeDot = container.querySelector('.e11-v9-badge-dot');
  const statusLabel = container.querySelector('.e11-v9-status-label');
  const lockIndicator = container.querySelector('.e11-v9-lock-indicator');
  const timeReadout = container.querySelector('.e11-v9-time-readout');

  if (timeReadout) {
    timeReadout.textContent = `${(actualTime / 1000).toFixed(2)}s`;
  }

  if (badge && badgeText && badgeDot && statusLabel && lockIndicator) {
    if (isInterferenceActive) {
      badge.style.background = 'rgba(30, 15, 20, 0.85)';
      badge.style.border = '1px solid rgba(239, 68, 68, 0.7)';
      badge.style.color = '#fca5a5';
      badgeDot.style.background = '#ef4444';
      badgeText.textContent = '干渉中';
      statusLabel.textContent = '観測信号低下';
      statusLabel.style.color = '#f87171';
      lockIndicator.style.display = 'none';
    } else {
      badge.style.background = 'rgba(15, 23, 42, 0.75)';
      badge.style.border = '1px solid rgba(34, 197, 94, 0.5)';
      badge.style.color = '#86efac';
      badgeDot.style.background = '#22c55e';
      badgeText.textContent = '観測中';
      statusLabel.textContent = '観測信号正常';
      statusLabel.style.color = '#94a3b8';
      lockIndicator.style.display = 'none';
    }
  }

  // 5. Dynamic Updates: Controls Buttons
  const filterBtn = container.querySelector('.e11-v9-btn-filter');
  const scanBtn = container.querySelector('.e11-v9-btn-scan');

  if (filterBtn && scanBtn) {
    if (isLocked) {
      filterBtn.disabled = true;
      filterBtn.setAttribute('tabindex', '-1');
      filterBtn.style.cursor = 'not-allowed';
      filterBtn.style.opacity = '0.85';
      filterBtn.style.background = 'repeating-linear-gradient(135deg, rgba(15,23,42,0.95), rgba(15,23,42,0.95) 8px, rgba(30,41,59,0.9) 8px, rgba(30,41,59,0.9) 16px)';
      filterBtn.style.borderColor = '#334155';
      filterBtn.style.color = '#94a3b8';
      filterBtn.innerHTML = `
        <span style="display:inline-block;width:10px;height:10px;border-radius:50%;border:1.5px dashed #94a3b8;background:repeating-linear-gradient(45deg,#334155,#334155 2px,#1e293b 2px,#1e293b 4px);margin-right:6px;vertical-align:middle;"></span>
        <span>Filter NONE</span>
      `;

      scanBtn.disabled = true;
      scanBtn.setAttribute('tabindex', '-1');
      scanBtn.style.cursor = 'not-allowed';
      scanBtn.style.opacity = '0.85';
      scanBtn.style.background = '#0f172a';
      scanBtn.style.borderColor = '#1e293b';
      scanBtn.style.color = '#94a3b8';
      scanBtn.innerHTML = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right:6px;vertical-align:middle;" aria-hidden="true">
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
          <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
        </svg>
        <span>SCAN (操作停止)</span>
      `;
    } else {
      filterBtn.disabled = false;
      filterBtn.removeAttribute('tabindex');
      filterBtn.style.cursor = 'pointer';
      filterBtn.style.opacity = '1.0';
      filterBtn.style.background = '#1e293b';
      filterBtn.style.borderColor = '#475569';
      filterBtn.style.color = '#f1f5f9';
      filterBtn.innerHTML = `
        <svg class="e11-v9-filter-indicator" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style="display:inline-block;margin-right:6px;vertical-align:middle;"><path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="#38bdf8" stroke="#7dd3fc" stroke-width="1"/></svg>
        <span>Filter BLUE</span>
      `;

      scanBtn.disabled = false;
      scanBtn.removeAttribute('tabindex');
      scanBtn.style.cursor = 'pointer';
      scanBtn.style.opacity = '1.0';
      scanBtn.style.background = '#2563eb';
      scanBtn.style.borderColor = '#3b82f6';
      scanBtn.style.color = '#ffffff';
      scanBtn.innerHTML = `<span>SCAN</span>`;
    }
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
  host.replaceChildren();
  instances.delete(host);
}
