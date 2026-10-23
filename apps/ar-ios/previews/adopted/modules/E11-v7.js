/**
 * E11-v7.js
 * Effect E11: AR干渉警告 (Interference Warning) - Version 4
 *
 * Requirements & Specifications:
 * - Export durationMs: 6000, loopHoldMs: 2000
 * - Export fixtures: ['interference', 'normal', 'duplicate', 'late-rejoin']
 * - Export render(host, { timeMs, fixture, reducedMotion, onAction, seed }), dispose(host)
 * - Host isolation via WeakMap
 * - Deterministic driven purely by timeMs and optional seed (No RAF, timers, CSS animations, CSS transitions, Math.random)
 * - Background: /assets/unknown-substance/black-bismuth-v1/observation.png (fixed Blender background)
 * - Stage 4:3 responsive aspect ratio (evaluated at 390px, 768px, 1365px)
 * - Captions / font size >= 12px
 * - Center 65% exclusion zone: NO opaque UI elements, center sight remains clear for AR observation.
 * - NO giant center banner, NO full-screen red border flash, NO center text.
 * - Minimal top HUD with small '干渉中' pill badge and status readout. Small SVG lock icon.
 * - Stable lower SCAN / Filter controls bar: HUD and text NEVER shake or jitter.
 * - Timeline for interference / duplicate / late-rejoin:
 *     0 - 749ms: Normal observation (Filter BLUE, controls active)
 *     750 - 949ms: Severe tearing & displacement (large horizontal slivers, quantized pixel shift, strong RGB split, brief dropout, NO full-screen strobe)
 *     950 - 1999ms: Attenuation / decay back towards readable signal
 *     2000 - 6000ms: Ongoing subtle horizontal sliver glitch (1.7 - 2.3s cycle) without obscuring observation. Remains in '干渉中' state through end of durationMs (6000ms).
 * - late-rejoin: Restores directly into the calm settled interference state (time >= 2000ms).
 * - Controls behavior:
 *     - interference active (time >= 750ms): Filter NONE, controls disabled, observation image remains visible through distortions.
 *     - normal fixture: Filter BLUE, controls enabled.
 *     - Only explicit click emits onAction('local-control', payload). Zero automatic notifications on render.
 * - ReducedMotion:
 *     - No image tearing, displacement, jitter, or chromatic split.
 *     - Static small interference HUD pill & status only.
 * - Marvel-film style precise instrument failure aesthetics:
 *     - Distorts observation image itself via discrete clip slicing and horizontal pixel quantization.
 *     - No uniform wiggle, no full-screen TV snow, no loading spinners, no generic flash or decorative particles.
 */

export const durationMs = 6000;
export const loopHoldMs = 2000;
export const fixtures = ['interference', 'normal', 'duplicate', 'late-rejoin'];

// Required observation asset: fail closed rather than silently render an empty
// CSS background. The review-only query never changes the adopted source file.
const requiredObservation = location.pathname.startsWith('/working/E11/') &&
  new URLSearchParams(location.search).get('qa') === 'observation-load-failure'
    ? '/assets/__intentional_missing_observation__.png'
    : '/assets/unknown-substance/black-bismuth-v1/observation.png';
await new Promise((resolve,reject)=>{
  const image=new Image();image.onload=resolve;
  image.onerror=()=>reject(new Error('Required observation image unavailable'));
  image.src=requiredObservation;
});

const instances = new WeakMap();let maskSerial=0;

/**
 * Deterministic pseudo-random number generator [0, 1) based on integer seed.
 */
function pseudoNoise(val) {
  const x = Math.sin(Number(val) * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Define deterministic slice bands across the image height (percentages).
 * Slices are focused across multiple heights to deform the actual underlying subject.
 */
const SLICE_BANDS = [
  { start: 12, end: 17, weight: 1.2 },
  { start: 24, end: 28, weight: 0.8 },
  { start: 34, end: 41, weight: 1.5 },
  { start: 48, end: 53, weight: 1.1 },
  { start: 58, end: 66, weight: 1.7 },
  { start: 71, end: 77, weight: 1.3 },
  { start: 83, end: 88, weight: 0.9 }
];

export function render(host, { timeMs = 0, fixture = 'normal', reducedMotion = false, onAction, seed = 42 } = {}) {
  if (!host) return;

  let instance = instances.get(host);
  if (!instance) {
    instance = { cleanups: [] };
    instances.set(host, instance);
  }

  const baseSeed = Number(seed) || 42;
  let effectiveTime = Number(timeMs) || 0;
  if (effectiveTime < 0) effectiveTime = 0;

  // late-rejoin fixture restores directly to the settled subtle periodic state (>= 2000ms)
  if (fixture === 'late-rejoin' && effectiveTime < 2000) {
    effectiveTime = 2000;
  }

  // Phase calculation
  // 0: Normal observation
  // 1: Severe rupture / shock (750 - 950ms)
  // 2: Attenuation (950 - 2000ms)
  // 3: Calm periodic subtle glitch (2000 - 6000ms)
  let phase = 0;
  if (fixture === 'interference' || fixture === 'duplicate' || fixture === 'late-rejoin') {
    if (effectiveTime < 750) {
      phase = 0;
    } else if (effectiveTime < 950) {
      phase = 1;
    } else if (effectiveTime < 2000) {
      phase = 2;
    } else {
      phase = 3;
    }
  }

  const isInterferenceActive = phase >= 1;
  const isLocked = isInterferenceActive;

  // Glitch intensity and parameters calculation (strictly deterministic)
  let displacementScale = 0;
  let rgbSplitPx = 0;
  let showDropout = false;
  let dropoutTopPct = 60;
  let quantizeStep = 1;

  if (isInterferenceActive && !reducedMotion) {
    if (phase === 1) {
      // 750 - 950ms: Severe rupture
      // Peak shock at ~820ms
      const tNorm = (effectiveTime - 750) / 200;
      const envelope = Math.sin(tNorm * Math.PI);
      displacementScale = Math.max(330,host.clientWidth)*.14*(0.35 + 0.65 * envelope);
      rgbSplitPx = 5 * envelope;
      showDropout = effectiveTime >= 810 && effectiveTime <= 890;
      dropoutTopPct = 42 + Math.floor(pseudoNoise(Math.floor(effectiveTime / 30) + baseSeed) * 35);
      quantizeStep = 4; // Coarse pixel quantization
    } else if (phase === 2) {
      // 950 - 2000ms: Attenuation
      const decayNorm = 1 - (effectiveTime - 950) / 1050; // 1 down to 0
      const smoothDecay = decayNorm * decayNorm;
      displacementScale = Math.max(330,host.clientWidth)*.12*.6*smoothDecay;
      rgbSplitPx = 2 * smoothDecay;
      showDropout = false;
      quantizeStep = 2;
    } else if (phase === 3) {
      // 2000 - 6000ms: Subtle periodic glitch (1.7 - 2.3s cycle, ~2000ms average)
      // Small horizontal slivers that do not obscure observation
      const cyclePeriodMs = 2000;
      const cycleTime = (effectiveTime - 2000) % cyclePeriodMs;
      // Active burst window of 160ms inside each 2000ms cycle
      if (cycleTime < 160) {
        const burstNorm = Math.sin((cycleTime / 160) * Math.PI);
        displacementScale = 3.5 * burstNorm;
        rgbSplitPx = 1.0 * burstNorm;
      } else {
        displacementScale = 0;
        rgbSplitPx = 0;
      }
      showDropout = false;
      quantizeStep = 1;
    }
  }

  // DOM initialization
  let container = host.querySelector('.e11-v7-container');
  if (!container) {
    host.innerHTML = '';
    container = document.createElement('div');
    container.className = 'e11-v7-container';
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

    // 1. Observation Image Layer (Base)
    const baseImage = document.createElement('div');
    baseImage.className = 'e11-v7-base-image';
    baseImage.style.cssText = `
      position: absolute;
      inset: 0;
      background-image: url('/assets/unknown-substance/black-bismuth-v1/observation.png');
      background-size: cover;
      background-position: center;
      pointer-events: none;
      z-index: 1;
    `;
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('width','0');svg.setAttribute('height','0');svg.setAttribute('aria-hidden','true');svg.style.cssText='position:absolute;pointer-events:none';
    const defs=document.createElementNS(ns,'defs'),mask=document.createElementNS(ns,'mask');const maskId='e11-v7-cut-'+(++maskSerial);mask.id=maskId;mask.setAttribute('maskUnits','objectBoundingBox');mask.setAttribute('maskContentUnits','objectBoundingBox');mask.setAttribute('style','mask-type:luminance');
    const white=document.createElementNS(ns,'rect');white.setAttribute('width','1');white.setAttribute('height','1');white.setAttribute('fill','white');mask.append(white);
    SLICE_BANDS.forEach((band,idx)=>{const hole=document.createElementNS(ns,'rect');hole.setAttribute('class','e11-v7-source-hole');hole.setAttribute('x',String([12,24,8,18,10,16,21][idx]/100));hole.setAttribute('y',String(band.start/100));hole.setAttribute('width',String(1-([12,24,8,18,10,16,21][idx]+[22,5,14,10,17,23,12][idx])/100));hole.setAttribute('height',String((band.end-band.start)/100));hole.setAttribute('fill','black');hole.setAttribute('opacity','0');mask.append(hole);});defs.append(mask);svg.append(defs);container.append(svg);baseImage.style.mask='url(#'+maskId+')';
    container.appendChild(baseImage);

    // 2. Distorted Slivers Layer: Cloned bands clipped directly from image
    SLICE_BANDS.forEach((band, idx) => {
      const slice = document.createElement('div');
      slice.className = `e11-v7-slice e11-v7-slice-${idx}`;
      slice.dataset.index = String(idx);
      slice.style.cssText = `
        position: absolute;
        inset: 0;
        background-image: url('/assets/unknown-substance/black-bismuth-v1/observation.png');
        background-size: cover;
        background-position: center;
        clip-path: inset(${band.start}% ${[22,5,14,10,17,23,12][idx]}% ${100 - band.end}% ${[12,24,8,18,10,16,21][idx]}%);
        pointer-events: none;
        z-index: 2;
        opacity: 0;
      `;
      container.appendChild(slice);
    });

    // 3. Chromatic RGB Ghost Bands (Red / Cyan lateral aberration slices)
    const redGhost = document.createElement('div');
    redGhost.className = 'e11-v7-rgb-red';
    redGhost.style.cssText = `
      position: absolute;
      inset: 0;
      background-image: url('/assets/unknown-substance/black-bismuth-v1/observation.png');
      background-size: cover;
      background-position: center;
      clip-path: polygon(18% 48%,90% 48%,90% 53%,18% 53%,18% 58%,83% 58%,83% 66%,18% 66%);
      mix-blend-mode: screen;
      filter: grayscale(1) sepia(1) saturate(5) hue-rotate(310deg);
      pointer-events: none;
      z-index: 3;
      opacity: 0;
    `;
    container.appendChild(redGhost);

    const cyanGhost = document.createElement('div');
    cyanGhost.className = 'e11-v7-rgb-cyan';
    cyanGhost.style.cssText = `
      position: absolute;
      inset: 0;
      background-image: url('/assets/unknown-substance/black-bismuth-v1/observation.png');
      background-size: cover;
      background-position: center;
      clip-path: polygon(18% 52%,82% 52%,82% 55%,18% 55%,18% 71%,77% 71%,77% 77%,18% 77%);
      mix-blend-mode: screen;
      filter: grayscale(1) sepia(1) saturate(5) hue-rotate(150deg);
      pointer-events: none;
      z-index: 3;
      opacity: 0;
    `;
    container.appendChild(cyanGhost);

    // 4. Brief signal dropout sliver (narrow dark slice)
    const dropout = document.createElement('div');
    dropout.className = 'e11-v7-dropout';
    dropout.style.cssText = `
      position: absolute;
      left: 0;
      right: 0;
      height: 8px; clip-path: polygon(32% 0, 47% 0, 47% 35%, 69% 35%, 69% 100%, 39% 100%, 39% 65%, 32% 65%);
      top: 50%;
      background: #020617;
      border-top: 1px solid rgba(56, 189, 248, 0.22);
      border-bottom: 0;
      pointer-events: none;
      z-index: 4;
      opacity: 0;
    `;
    container.appendChild(dropout);

    // 5. Thin top status rule (No full-screen red border flash)
    const topStatusLine = document.createElement('div');
    topStatusLine.className = 'e11-v7-status-line';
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

    // 6. Header HUD: Minimal top bar (Keeps center 65% completely open)
    const hudHeader = document.createElement('div');
    hudHeader.className = 'e11-v7-hud-header';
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
      <div style="display:flex;align-items:center;gap:8px;">
        <span class="e11-v7-badge" style="
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 2px 7px;
          border-radius: 9999px;
          font-size: 12px;
          font-weight: 600;
          letter-spacing: 0.04em;
          background: rgba(34, 197, 94, 0.2);
          border: 1px solid rgba(34, 197, 94, 0.6);
          color: #86efac;
        ">
          <span class="e11-v7-dot" style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#22c55e;"></span>
          <span class="e11-v7-badge-text">OBSERVING</span>
        </span>
        <span class="e11-v7-status-label" style="font-size:12px;color:#94a3b8;letter-spacing:0.02em;">AR SENSOR ACTIVE</span>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        <div class="e11-v7-lock-indicator" style="display:none;align-items:center;gap:4px;color:#f87171;font-size:12px;font-weight:600;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-label="ロック">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
          </svg>
          <span>LOCKED</span>
        </div>
        <div class="e11-v7-time-readout" style="font-family:monospace;font-size:12px;color:#cbd5e1;padding:2px 6px;background:rgba(15,23,42,0.6);border-radius:4px;border:1px solid rgba(148,163,184,0.2);">0.00s</div>
      </div>
    `;
    container.appendChild(hudHeader);

    // 7. Bottom Controls Bar (Stable, zero jitter)
    const controlsBar = document.createElement('div');
    controlsBar.className = 'e11-v7-controls-bar';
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
      <button type="button" class="e11-v7-btn e11-v7-btn-filter" style="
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
      ">Filter BLUE</button>
      <button type="button" class="e11-v7-btn e11-v7-btn-scan" style="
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
      ">SCAN</button>
    `;
    container.appendChild(controlsBar);

    // Click handler attachments (Only user clicks emit onAction)
    const filterBtn = controlsBar.querySelector('.e11-v7-btn-filter');
    const scanBtn = controlsBar.querySelector('.e11-v7-btn-scan');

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

  // Update action reference
  container._action = onAction;

  // Metadata attributes on container for audit and state verification
  container.dataset.phase = String(phase);
  container.dataset.locked = String(isLocked);
  container.dataset.filter = isLocked ? 'NONE' : 'BLUE';
  container.dataset.reducedMotion = String(reducedMotion);
  container.dataset.autoNotifications = '0';
  container.dataset.fixture = fixture;

  // 1. Dynamic Updates: Distorted Slivers
  const slices = container.querySelectorAll('.e11-v7-slice');
  slices.forEach((slice, idx) => {
    if (displacementScale > 0.05 && !reducedMotion) {
      const stepIdx = Math.floor(effectiveTime / 45) + idx * 7 + baseSeed;
      const sample=pseudoNoise(stepIdx);
      const noiseVal=phase===1?(idx%2?-1:1)*(.25+.2*sample):sample-.5;
      const rawShift = noiseVal * displacementScale * SLICE_BANDS[idx].weight;
      // Quantize displacement to pixel steps to produce discrete digital instrument slip
      const quantizedShift = Math.round(rawShift / quantizeStep) * quantizeStep;
      slice.style.opacity = '1';
      slice.style.transform = `translateX(${quantizedShift}px)`;container.querySelectorAll('.e11-v7-source-hole')[idx].setAttribute('opacity',quantizedShift!==0?'1':'0');
      slice.style.filter = phase === 1 ? 'saturate(0.72)' : 'none';
    } else {
      container.querySelectorAll('.e11-v7-source-hole')[idx].setAttribute('opacity','0');
      slice.style.opacity = '0';
      slice.style.transform = 'none';
      slice.style.filter = 'none';
    }
  });

  // 2. Dynamic Updates: RGB Ghost Bands
  const redGhost = container.querySelector('.e11-v7-rgb-red');
  const cyanGhost = container.querySelector('.e11-v7-rgb-cyan');
  if (redGhost && cyanGhost) {
    if (rgbSplitPx > 0.1 && !reducedMotion) {
      redGhost.style.opacity = phase === 1 ? '0.18' : '0.05';
      redGhost.style.transform = `translateX(${-Math.round(rgbSplitPx)}px)`;
      cyanGhost.style.opacity = phase === 1 ? '0.18' : '0.05';
      cyanGhost.style.transform = `translateX(${Math.round(rgbSplitPx)}px)`;
    } else {
      redGhost.style.opacity = '0';
      redGhost.style.transform = 'none';
      cyanGhost.style.opacity = '0';
      cyanGhost.style.transform = 'none';
    }
  }

  // 3. Dynamic Updates: Signal Dropout
  const dropout = container.querySelector('.e11-v7-dropout');
  if (dropout) {
    if (showDropout && !reducedMotion) {
      dropout.style.opacity = '0.9';
      dropout.style.top = `${dropoutTopPct}%`;
    } else {
      dropout.style.opacity = '0';
    }
  }

  // 4. Dynamic Updates: Top status line
  const topStatusLine = container.querySelector('.e11-v7-status-line');
  if (topStatusLine) {
    if (isInterferenceActive) {
      topStatusLine.style.background = '#ef4444';
      topStatusLine.style.boxShadow = '0 0 6px rgba(239, 68, 68, 0.6)';
    } else {
      topStatusLine.style.background = '#3b82f6';
      topStatusLine.style.boxShadow = 'none';
    }
  }

  // 5. Dynamic Updates: HUD Header
  const badge = container.querySelector('.e11-v7-badge');
  const badgeText = container.querySelector('.e11-v7-badge-text');
  const badgeDot = container.querySelector('.e11-v7-dot');
  const statusLabel = container.querySelector('.e11-v7-status-label');
  const lockIndicator = container.querySelector('.e11-v7-lock-indicator');
  const timeReadout = container.querySelector('.e11-v7-time-readout');

  if (timeReadout) {
    timeReadout.textContent = `${(effectiveTime / 1000).toFixed(2)}s`;
  }

  if (badge && badgeText && badgeDot && statusLabel && lockIndicator) {
    if (isInterferenceActive) {
      badge.style.background = 'rgba(239, 68, 68, 0.2)';
      badge.style.border = '1px solid rgba(239, 68, 68, 0.7)';
      badge.style.color = '#fca5a5';
      badgeDot.style.background = '#ef4444';
      badgeText.textContent = '干渉中';
      statusLabel.textContent = '観測信号低下';
      statusLabel.style.color = '#f87171';
      lockIndicator.style.display = 'inline-flex';
    } else {
      badge.style.background = 'rgba(34, 197, 94, 0.2)';
      badge.style.border = '1px solid rgba(34, 197, 94, 0.6)';
      badge.style.color = '#86efac';
      badgeDot.style.background = '#22c55e';
      badgeText.textContent = 'OBSERVING';
      statusLabel.textContent = 'AR SENSOR ACTIVE';
      statusLabel.style.color = '#94a3b8';
      lockIndicator.style.display = 'none';
    }
  }

  // 6. Dynamic Updates: Controls Buttons
  const filterBtn = container.querySelector('.e11-v7-btn-filter');
  const scanBtn = container.querySelector('.e11-v7-btn-scan');

  if (filterBtn && scanBtn) {
    if (isLocked) {
      filterBtn.disabled = true;
      filterBtn.textContent = 'Filter NONE';
      filterBtn.setAttribute('tabindex', '-1');
      filterBtn.style.opacity = '0.85';
      filterBtn.style.cursor = 'not-allowed';
      filterBtn.style.background = '#0f172a';
      filterBtn.style.borderColor = '#1e293b';
      filterBtn.style.color = '#a2b2c1';

      scanBtn.disabled = true;
      scanBtn.textContent = 'SCAN (LOCKED)';
      scanBtn.setAttribute('tabindex', '-1');
      scanBtn.style.opacity = '0.85';
      scanBtn.style.cursor = 'not-allowed';
      scanBtn.style.background = '#0f172a';
      scanBtn.style.borderColor = '#1e293b';
      scanBtn.style.color = '#a2b2c1';
    } else {
      filterBtn.disabled = false;
      filterBtn.textContent = 'Filter BLUE';
      filterBtn.removeAttribute('tabindex');
      filterBtn.style.opacity = '1.0';
      filterBtn.style.cursor = 'pointer';
      filterBtn.style.background = '#1e293b';
      filterBtn.style.borderColor = '#475569';
      filterBtn.style.color = '#f1f5f9';

      scanBtn.disabled = false;
      scanBtn.textContent = 'SCAN';
      scanBtn.removeAttribute('tabindex');
      scanBtn.style.opacity = '1.0';
      scanBtn.style.cursor = 'pointer';
      scanBtn.style.background = '#2563eb';
      scanBtn.style.borderColor = '#3b82f6';
      scanBtn.style.color = '#ffffff';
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

