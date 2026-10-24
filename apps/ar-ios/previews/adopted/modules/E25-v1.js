// dist/modules/E25-v1.js
// E25: SIGNAL LOCKED / 100% Reverse Trace High-Precision Observation Effect
// Reuses Draft07 3352-triangle Black Bismuth mesh and exact Centaurus 17-star / 16-edge projection.
// No autonomous RAF/timer. Monotonically driven by parent timeMs.
// Disposes all WebGL2/DOM resources cleanly upon dispose(host).

import {
  createE25Surface,
  disposeE25Surface,
  projectStars,
  STARS_UV,
  EDGES
} from './E25-surface.js';

export const durationMs = 8000;
export const loopHoldMs = 2000;
export const fixtures = [
  'timeline',
  'hold-unsuccessful',
  'wrong-filter',
  'wrong-target',
  'duplicate',
  'result-pending',
  'success',
  'manual'
];

const hostContexts = new WeakMap();

// Color definitions matching physical oxide / filter standards
const FILTER_COLORS = {
  PURPLE: [0.68, 0.32, 0.98],
  BLUE:   [0.00, 0.72, 0.88],
  RED:    [0.95, 0.20, 0.45],
  NONE:   [0.22, 0.24, 0.30]
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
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
    host.style.position = 'relative';
    host.style.overflow = 'hidden';
    host.style.background = '#030509';

    // Container for UI / HUD
    const container = document.createElement('div');
    container.className = 'e25-container';
    container.style.cssText = `
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'SF Pro Display', monospace, sans-serif;
      user-select: none;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: clamp(8px, 2.2cqi, 16px);
      box-sizing: border-box;
      z-index: 3;
    `;

    container.innerHTML = `
      <style>
        .e25-container * { box-sizing: border-box; }
        .e25-top-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          width: 100%;
          gap: 8px;
        }
        .e25-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          border-radius: 4px;
          background: rgba(8, 14, 26, 0.88);
          border: 1px solid rgba(168, 85, 247, 0.4);
          color: #f1f5f9;
          font-size: clamp(10px, 2.2cqi, 12px);
          font-weight: 600;
          letter-spacing: 0.5px;
          backdrop-filter: blur(6px);
        }
        .e25-badge-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #c084fc;
          box-shadow: 0 0 8px #c084fc;
        }
        .e25-step-badge {
          font-size: clamp(10px, 2.2cqi, 12px);
          font-weight: 700;
          letter-spacing: 1px;
          color: #c084fc;
          background: rgba(147, 51, 234, 0.15);
          border: 1px solid rgba(192, 132, 252, 0.5);
          padding: 3px 8px;
          border-radius: 3px;
        }
        .e25-center-reticle {
          position: absolute;
          inset: 0;
          pointer-events: none;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .e25-reticle-ring {
          position: absolute;
          width: clamp(180px, 48cqi, 280px);
          height: clamp(180px, 48cqi, 280px);
          border: 1px dashed rgba(192, 132, 252, 0.35);
          border-radius: 50%;
          
        }
        .e25-reticle-ring.locked {
          border: 1.5px solid rgba(192, 132, 252, 0.85);
          box-shadow: 0 0 20px rgba(168, 85, 247, 0.45);
        }
        .e25-crosshair-h {
          position: absolute;
          width: clamp(220px, 58cqi, 340px);
          height: 1px;
          background: linear-gradient(90deg, transparent, rgba(192, 132, 252, 0.4) 20%, rgba(192, 132, 252, 0.7) 50%, rgba(192, 132, 252, 0.4) 80%, transparent);
        }
        .e25-crosshair-v {
          position: absolute;
          height: clamp(220px, 58cqi, 340px);
          width: 1px;
          background: linear-gradient(180deg, transparent, rgba(192, 132, 252, 0.4) 20%, rgba(192, 132, 252, 0.7) 50%, rgba(192, 132, 252, 0.4) 80%, transparent);
        }
        .e25-banner {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          padding: 8px 18px;
          background: rgba(10, 15, 30, 0.88);
          border: 1px solid rgba(168, 85, 247, 0.5);
          border-radius: 6px;
          backdrop-filter: blur(8px);
          text-align: center;
          pointer-events: none;
          max-width: 94%;position:absolute;bottom:14%;
        }
        .e25-banner-title {
          font-size: clamp(19px, 3.2cqi, 30px);
          font-weight: 800;
          letter-spacing: 1.5px;
          color: #f5f3ff;
        }
        .e25-banner-sub {
          font-size: clamp(9px, 2.0cqi, 11px);
          font-weight: 500;
          letter-spacing: 0.8px;
          color: #cbd5e1;
        }
        .e25-bottom-bar {
          display: flex;
          flex-direction: column;
          gap: 6px;
          width: 100%;
        }
        .e25-progress-container {
          display: flex;
          align-items: center;
          gap: 8px;
          background: rgba(8, 14, 26, 0.85);
          border: 1px solid rgba(168, 85, 247, 0.3);
          border-radius: 4px;
          padding: 4px 8px;
          backdrop-filter: blur(4px);
        }
        .e25-progress-label {
          font-size: clamp(10px, 2.0cqi, 11px);
          font-weight: 700;
          color: #c084fc;
          letter-spacing: 0.5px;
          white-space: nowrap;
        }
        .e25-progress-track {
          flex: 1;
          height: 6px;
          background: rgba(30, 41, 59, 0.7);
          border-radius: 3px;
          overflow: hidden;
          position: relative;
        }
        .e25-progress-fill {
          height: 100%;
          width: 65%;
          background: linear-gradient(90deg, #9333ea, #c084fc);
          border-radius: 3px;
          
        }
        .e25-progress-pct {
          font-size: clamp(18px, 3cqi, 28px);
          font-weight: 700;
          color: #f1f5f9;
          font-family: monospace;
          min-width: 40px;
          text-align: right;
        }
        .e25-manual-controls {
          display: none;
          pointer-events: auto;
          align-items: center;
          justify-content: center;
          gap: 8px;
          flex-wrap: wrap;
          padding: 4px;
        }
        .e25-btn {
          padding: 6px 14px;
          border-radius: 4px;
          font-size: clamp(10px, 2.2cqi, 12px);
          font-weight: 700;
          letter-spacing: 0.5px;
          cursor: pointer;
          border: 1px solid rgba(192, 132, 252, 0.4);
          background: rgba(15, 23, 42, 0.85);
          color: #e2e8f0;
          
        }
        .e25-btn:hover {
          background: rgba(147, 51, 234, 0.3);
          border-color: #c084fc;
        }
        .e25-btn.active {
          background: #7e22ce;
          border-color: #d8b4fe;
          color: #fff;
          box-shadow: 0 0 10px rgba(168, 85, 247, 0.5);
        }
        .e25-btn-scan {
          background: rgba(126, 34, 206, 0.4);
          border-color: #a855f7;
          color: #f3e8ff;
        }
        .e25-btn-scan:hover {
          background: #9333ea;
        }
      </style>

      <div class="e25-top-bar">
        <div class="e25-badge e25-filter-badge">
          <div class="e25-badge-dot"></div>
          <span class="e25-filter-text">PURPLE FILTER</span>
        </div>
        <div class="e25-step-badge">STEP 3 / 3</div>
      </div>

      <div class="e25-center-reticle">
        <div class="e25-reticle-ring"></div>
        <div class="e25-crosshair-h"></div>
        <div class="e25-crosshair-v"></div>
        <div class="e25-banner">
          <div class="e25-banner-title">OBSERVING TARGET 3</div>
          <div class="e25-banner-sub">目標3を観測 / SCANで照合</div>
        </div>
      </div>

      <div class="e25-bottom-bar">
        <div class="e25-progress-container">
          <span class="e25-progress-label">逆探知</span>
          <div class="e25-progress-track">
            <div class="e25-progress-fill"></div>
          </div>
          <span class="e25-progress-pct">65%</span>
        </div>
        <div class="e25-manual-controls">
          <button class="e25-btn e25-btn-filter-purple active" data-filter="PURPLE">PURPLE</button>
          <button class="e25-btn e25-btn-filter-blue" data-filter="BLUE">BLUE</button>
          <button class="e25-btn e25-btn-filter-red" data-filter="RED">RED</button>
          <button class="e25-btn e25-btn-scan">SCAN (PRESS)</button>
          <button class="e25-btn e25-btn-reset">RESET</button>
        </div>
      </div>
    `;

    // 2D Overlay canvas for fine reticle / star halo rendering
    const overlay = document.createElement('canvas');
    overlay.className = 'e25-overlay-canvas';
    overlay.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;';
    host.appendChild(overlay);
    host.appendChild(container);

    // Initialize WebGL2 surface
    const surface = createE25Surface(host);

    // Elements lookup
    const filterBadge = container.querySelector('.e25-filter-badge');
    const filterDot = container.querySelector('.e25-badge-dot');
    const filterText = container.querySelector('.e25-filter-text');
    const banner = container.querySelector('.e25-banner');
    const bannerTitle = container.querySelector('.e25-banner-title');
    const bannerSub = container.querySelector('.e25-banner-sub');
    const progressFill = container.querySelector('.e25-progress-fill');
    const progressPct = container.querySelector('.e25-progress-pct');
    const reticleRing = container.querySelector('.e25-reticle-ring');
    const manualControls = container.querySelector('.e25-manual-controls');

    // Manual state
    let manualFilter = 'PURPLE';
    let manualScanning = false;
    let manualProgress = 0.65;
    let manualLocked = false;
    let manualResultPending = false;
    let manualResultConfirmed = false;
    let manualCompletedNotified = false;
    let manualScanStartTime = 0;

    // Latest callback holder
    let currentOnAction = onAction;

    // Manual event listeners
    const purpleBtn = container.querySelector('.e25-btn-filter-purple');
    const blueBtn = container.querySelector('.e25-btn-filter-blue');
    const redBtn = container.querySelector('.e25-btn-filter-red');
    const scanBtn = container.querySelector('.e25-btn-scan');
    const resetBtn = container.querySelector('.e25-btn-reset');

    function updateManualButtons() {
      purpleBtn.classList.toggle('active', manualFilter === 'PURPLE');
      blueBtn.classList.toggle('active', manualFilter === 'BLUE');
      redBtn.classList.toggle('active', manualFilter === 'RED');
    }

    purpleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      manualFilter = 'PURPLE';
      updateManualButtons();
    });
    blueBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      manualFilter = 'BLUE';
      updateManualButtons();
    });
    redBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      manualFilter = 'RED';
      updateManualButtons();
    });

    scanBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (manualScanning || manualLocked) return;
      manualScanning = true;
      manualScanStartTime = 0;
      if(manualFilter==='PURPLE'){manualLocked=true;manualProgress=1;manualResultPending=true;manualScanning=false;if(!manualCompletedNotified){manualCompletedNotified=true;currentOnAction?.({type:'FINAL_PUZZLE_COMPLETED',payload:{}});}}else{manualScanning=false;manualProgress=.65;}
    });

    resetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      manualScanning = false;
      manualProgress = 0.65;
      manualLocked = false;
      manualResultPending = false;
      manualResultConfirmed = false;
      manualCompletedNotified = false;
    });

    ctx = {
      container,
      overlay,
      overlayCtx: overlay.getContext('2d'),
      surface,
      filterBadge,
      filterDot,
      filterText,
      banner,
      bannerTitle,
      bannerSub,
      progressFill,
      progressPct,
      reticleRing,
      manualControls,
      // State tracking
      completedNotified: false,
      lastNotifiedFixture: null,
      getOnAction: () => currentOnAction,
      setOnAction: (cb) => { currentOnAction = cb; },
      // Manual state
      getManualState: () => ({
        filter: manualFilter,
        scanning: manualScanning,
        progress: manualProgress,
        locked: manualLocked,
        resultPending: manualResultPending,
        resultConfirmed: manualResultConfirmed,
        completedNotified: manualCompletedNotified,
        scanStartTime: manualScanStartTime
      }),
      setManualState: (patch) => {
        if ('filter' in patch) manualFilter = patch.filter;
        if ('scanning' in patch) manualScanning = patch.scanning;
        if ('progress' in patch) manualProgress = patch.progress;
        if ('locked' in patch) manualLocked = patch.locked;
        if ('resultPending' in patch) manualResultPending = patch.resultPending;
        if ('resultConfirmed' in patch) manualResultConfirmed = patch.resultConfirmed;
        if ('completedNotified' in patch) manualCompletedNotified = patch.completedNotified;
        if ('scanStartTime' in patch) manualScanStartTime = patch.scanStartTime;
      }
    };

    hostContexts.set(host, ctx);
  }

  // Always keep latest callback
  ctx.setOnAction(onAction);

  // Time normalization
  const t = Math.max(0, Math.min(durationMs, Number(timeMs) || 0));
  if(ctx.lastFixture!==fixture||t<(ctx.lastTime||0)){ctx.completedNotified=false;}
  ctx.lastFixture=fixture;ctx.lastTime=t;

  // Display mode
  const isManual = Boolean(manual || fixture === 'manual');
  ctx.manualControls.style.display = isManual ? 'flex' : 'none';

  // -------------------------------------------------------------
  // Scenario / Timeline Calculation
  // -------------------------------------------------------------
  let activeFilter = 'PURPLE';
  let progress = 0.65;
  let isScanning = false;
  let isLocked = false;
  let isResultPending = false;
  let isResultConfirmed = false;
  let isWrongFilter = false;
  let isHoldUnsuccessful = false;
  let isDuplicate = false;

  if (isManual) {
    const ms = ctx.getManualState();
    activeFilter = ms.filter;
    progress=ms.progress;isLocked=ms.locked;isResultPending=ms.resultPending;isResultConfirmed=ms.resultConfirmed;
    isWrongFilter=ms.filter!=='PURPLE'&&!ms.locked;
  } else {
    // Automated fixtures
    switch (fixture) {
      case 'timeline': {
        // 0-1500ms: Aiming at Target 3 with PURPLE filter applied
        // 1500ms: SCAN button pressed
        // 1500-3500ms: Reverse trace sweeps 65% -> 100%
        // 3500ms: 100% reached -> SIGNAL LOCKED strictly matches 100% -> FINAL_PUZZLE_COMPLETED emitted once
        // 3500-5000ms: RESULT PENDING (awaiting server ack)
        // 5000-8000ms: RESULT CONFIRMED (accepted: true, local RA/DEC unlocked, no coordinates shown in E25)
        activeFilter = 'PURPLE';
        if (reducedMotion) {
          progress = 1.0;
          isLocked = true;
          isResultConfirmed = true;
        } else if (t < 1500) {
          progress = 0.65;
          isScanning = false;
        } else if (t < 3500) {
          isScanning = true;
          const k = smoothstep(1500, 3500, t);
          progress = 0.65 + 0.35 * k;
        } else {
          progress = 1.0;
          isLocked = true;
          if (t < 5000) {
            isResultPending = true;
          } else {
            isResultConfirmed = true;
          }
        }

        // Emit FINAL_PUZZLE_COMPLETED once at 3500ms transition
        if (isLocked && !ctx.completedNotified) {
          ctx.completedNotified = true;
          ctx.getOnAction()?.({ type: 'FINAL_PUZZLE_COMPLETED', payload: {} });
        }
        break;
      }

      case 'hold-unsuccessful': {
        // Continuous aiming/hold detected, but SCAN button was not pressed.
        // Reverse trace must NOT auto-complete.
        activeFilter = 'PURPLE';
        isHoldUnsuccessful = true;
        progress = 0.65;
        isLocked = false;
        break;
      }

      case 'wrong-target': {
        activeFilter='PURPLE';progress=.65;isWrongFilter=true;break;
      }
      case 'wrong-filter': {
        // Target 3 aimed, but BLUE filter is mistakenly active when SCAN is pressed at 1500ms.
        activeFilter = 'BLUE';
        if (t < 1500) {
          progress = 0.65;
        } else {
          isWrongFilter = true;
          progress = 0.65;
          isLocked = false;
        }
        break;
      }

      case 'duplicate': {
        // Step 3 was already completed. A redundant event / duplicate SCAN occurs.
        // Safe idempotent state: lock maintained, NO duplicate emission.
        activeFilter = 'PURPLE';
        progress = 1.0;
        isLocked = true;
        isResultConfirmed = true;
        isDuplicate = true;
        break;
      }

      case 'result-pending': {
        // SIGNAL LOCKED confirmed (100%), FINAL_PUZZLE_COMPLETED already sent, awaiting server RESULT.
        activeFilter = 'PURPLE';
        progress = 1.0;
        isLocked = true;
        isResultPending = true;
        break;
      }

      case 'success': {
        // Stable final state (100%, SIGNAL LOCKED, RESULT confirmed)
        activeFilter = 'PURPLE';
        progress = 1.0;
        isLocked = true;
        isResultConfirmed = true;
        break;
      }

      default: {
        activeFilter = 'PURPLE';
        progress = 0.65;
        break;
      }
    }
  }

  // -------------------------------------------------------------
  // HUD UI Updates
  // -------------------------------------------------------------
  // Filter badge
  ctx.filterText.textContent = `${activeFilter} FILTER`;
  if (activeFilter === 'PURPLE') {
    ctx.filterBadge.style.borderColor = 'rgba(168, 85, 247, 0.6)';
    ctx.filterDot.style.background = '#c084fc';
    ctx.filterDot.style.boxShadow = '0 0 8px #c084fc';
  } else if (activeFilter === 'BLUE') {
    ctx.filterBadge.style.borderColor = 'rgba(56, 189, 248, 0.6)';
    ctx.filterDot.style.background = '#38bdf8';
    ctx.filterDot.style.boxShadow = '0 0 8px #38bdf8';
  } else if (activeFilter === 'RED') {
    ctx.filterBadge.style.borderColor = 'rgba(244, 63, 94, 0.6)';
    ctx.filterDot.style.background = '#f43f5e';
    ctx.filterDot.style.boxShadow = '0 0 8px #f43f5e';
  }

  // Progress Bar
  const pctInt = isLocked ? 100 : Math.min(99,Math.round(progress * 100));
  ctx.progressFill.style.width = `${pctInt}%`;
  ctx.progressPct.textContent = `${pctInt}%`;

  // Reticle ring locked state
  ctx.reticleRing.classList.toggle('locked', isLocked);

  // Status Banner Content
  if (isHoldUnsuccessful) {
    ctx.bannerTitle.textContent = '観測待機';
    ctx.bannerTitle.style.color = '#e2e8f0';
    ctx.bannerSub.textContent = 'SCANを押して照合してください';
    ctx.banner.style.borderColor = 'rgba(148, 163, 184, 0.4)';
  } else if (isWrongFilter) {
    ctx.bannerTitle.textContent = '照合条件が一致しません';
    ctx.bannerTitle.style.color = '#f87171';
    ctx.bannerSub.textContent = 'Filterの適用状態を確認してください';
    ctx.banner.style.borderColor = 'rgba(239, 68, 68, 0.6)';
  } else if (isScanning) {
    ctx.bannerTitle.textContent = '信号を捕捉中';
    ctx.bannerTitle.style.color = '#d8b4fe';
    ctx.bannerSub.textContent = `星の接続を捕捉中 · ${pctInt}%`;
    ctx.banner.style.borderColor = 'rgba(192, 132, 252, 0.5)';
  } else if (isLocked) {
    ctx.bannerTitle.textContent = 'SIGNAL LOCKED';
    ctx.bannerTitle.style.color = '#f5f3ff';
    if (isResultPending) {
      ctx.bannerSub.textContent = '捕捉完了 / 受理確認を待っています';
    } else if (isDuplicate) {
      ctx.bannerSub.textContent = '捕捉結果を保持しています';
    } else {
      ctx.bannerSub.textContent = '受理確認済み / 星の接続を確保';
    }
    ctx.banner.style.borderColor = 'rgba(192, 132, 252, 0.9)';
    ctx.banner.style.boxShadow = '0 0 24px rgba(168, 85, 247, 0.35)';
  } else {
    ctx.bannerTitle.textContent = 'OBSERVING TARGET 3';
    ctx.bannerTitle.style.color = '#e2e8f0';
    ctx.bannerSub.textContent = '目標3を観測 / SCANで照合';
    ctx.banner.style.borderColor = 'rgba(168, 85, 247, 0.4)';
    ctx.banner.style.boxShadow = 'none';
  }

  // -------------------------------------------------------------
  // 3D WebGL2 Surface Drawing
  // -------------------------------------------------------------
  const filterCol = FILTER_COLORS[activeFilter] || FILTER_COLORS.NONE;
  let pulse = 0.0;
  if (!reducedMotion) {
    if (isScanning) {
      pulse = 0.8;
    } else if (isLocked && t < 4500) {
      pulse = Math.max(0.0, 1.0 - (t - 3500) / 1000);
    }
  }

  ctx.surface.draw({
    filterColor: filterCol,
    progress: progress,
    isLocked: isLocked,
    pulse: pulse,
    timeMs: t,
    framing: { center: [0.5, 0.48] }
  });

  // -------------------------------------------------------------
  // 2D Overlay Drawing (Star Halos and Focus Guides)
  // -------------------------------------------------------------
  const rect = host.getBoundingClientRect();
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round((rect.width || 400) * dpr));
  const h = Math.max(1, Math.round((rect.height || 300) * dpr));

  if (ctx.overlay.width !== w || ctx.overlay.height !== h) {
    ctx.overlay.width = w;
    ctx.overlay.height = h;
  }

  const octx = ctx.overlayCtx;
  octx.clearRect(0, 0, w, h);

  if (false) {
    // Project the 17 stars onto the overlay canvas to render subtle high-tech lock brackets
    const projected = projectStars({ scale: 2.15, center: [0.5, 0.51] });
    octx.save();
    octx.strokeStyle = 'rgba(192, 132, 252, 0.4)';
    octx.lineWidth = 1;

    // Highlight Alpha Cen (#15) and Beta Cen (#12)
    const keyStarIndices = [15, 12, 13];
    for (const idx of keyStarIndices) {
      const pt = projected[idx];
      if (pt) {
        const px = pt.x * w;
        const py = pt.y * h;
        const boxSize = 10 * (w / 400);

        octx.beginPath();
        // Top-left corner
        octx.moveTo(px - boxSize, py - boxSize * 0.5);
        octx.lineTo(px - boxSize, py - boxSize);
        octx.lineTo(px - boxSize * 0.5, py - boxSize);
        // Bottom-right corner
        octx.moveTo(px + boxSize, py + boxSize * 0.5);
        octx.lineTo(px + boxSize, py + boxSize);
        octx.lineTo(px + boxSize * 0.5, py + boxSize);
        octx.stroke();
      }
    }
    octx.restore();
  }
}

export function dispose(host) {
  const ctx = hostContexts.get(host);
  if (!ctx) return;

  // Dispose 3D WebGL2 surface
  disposeE25Surface(host);

  // Clean DOM elements
  ctx.container?.remove();
  ctx.overlay?.remove();

  hostContexts.delete(host);
}


