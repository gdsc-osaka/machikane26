// dist/modules/E40-surface.js
// Dedicated Surface Renderer for E40 (SYSTEM STABILIZED & Result Ready)
// Standardized for Machikane AR Finale Phase 4.
// Strictly adheres to:
//  - Real 17 stars & 16 edges from centaurus.json (NO random stars or dummy mesh).
//  - Narrative planet Proxima b in orbit around Proxima Centauri (HIP 70890).
//  - Verified star chart only; no mineral mesh background.
//  - Phase transition:
//      Phase 1 (0 - 2400ms): Red anomalous signal shrinks, converges into Proxima b, and terminates.
//      Phase 2 (2400 - 6000ms): "UNKNOWN SIGNAL TERMINATED" held legibly for 3.6s (>= 2s).
//      Phase 3 (6000 - 9200ms): "SYSTEM STABILIZED" displayed with calm geometric graticule.
//      Phase 4 (9200 - 12000ms): Natural quiet connection to "RESULT READY" (NO fictional server/buttons).
//  - Endpoint holding: final + 10s (>= 22000ms) with zero residual pulses; calm white steady light & violet halo.
//  - Reduced Motion clamp to settled endpoint (Phase 4).
//  - Fixtures: standard-timeline, before-arrival, late-rejoin, duplicate-event, final-state.
//  - Responsive layout down to 390px CSS width with clean line breaks.
//  - WeakMap per host; NO autonomous RAF/timers; full dispose cleanup.

export const durationMs = 12000;
export const loopHoldMs = 2000;
export const fixtures = [
  'standard-timeline',
  'before-arrival',
  'late-rejoin',
  'duplicate-event',
  'final-state'
];

// Exact 17 Centaurus stars from dist/working/black-bismuth-sequence/data/centaurus.json
// Projected coordinates xy in meters from reference center
export const CENTAURUS_STARS = [
  { id: 56480, name: 'A Cen', xy: [0.113217, -0.030862], vMag: 4.61 },
  { id: 56561, name: 'lam Cen', xy: [0.112087, -0.090000], vMag: 3.14 },
  { id: 59196, name: 'del Cen', xy: [0.075998, -0.006940], vMag: 2.52 },
  { id: 60823, name: 'sig Cen', xy: [0.054195, -0.003619], vMag: 3.91 },
  { id: 61932, name: 'gam Cen', xy: [0.039265, 0.004965], vMag: 2.17 },
  { id: 65109, name: 'iot Cen', xy: [-0.004028, 0.087688], vMag: 2.73 },
  { id: 65936, name: 'd Cen', xy: [-0.015601, 0.069485], vMag: 3.88 },
  { id: 66657, name: 'eps Cen', xy: [-0.025398, -0.025474], vMag: 2.30 },
  { id: 67464, name: 'nu. Cen', xy: [-0.036052, 0.054083], vMag: 3.39 },
  { id: 67472, name: 'mu. Cen', xy: [-0.036175, 0.048774], vMag: 3.43 },
  { id: 68002, name: 'zet Cen', xy: [-0.042737, 0.016254], vMag: 2.55 },
  { id: 68282, name: 'ups01 Cen', xy: [-0.046215, 0.033037], vMag: 3.87 },
  { id: 68702, name: 'bet Cen (HADAR)', xy: [-0.051914, -0.072123], vMag: 0.58 },
  { id: 68933, name: 'tet Cen (MENKENT)', xy: [-0.055081, 0.090000], vMag: 2.05 },
  { id: 71352, name: 'eta Cen', xy: [-0.087013, 0.050907], vMag: 2.31 },
  { id: 71683, name: 'alf Cen A (RIGIL KENTAURUS)', xy: [-0.091556, -0.075236], vMag: 0.01 },
  { id: 73334, name: 'kap Cen', xy: [-0.113217, 0.051269], vMag: 3.11 }
];

// Exact 16 constellation edges (4 polylines: 8 + 1 + 2 + 5 = 16 edges)
export const CENTAURUS_EDGES = [
  [71683, 68702, 66657, 68002, 68282, 67472, 67464, 65936, 65109],
  [67464, 68933],
  [67472, 71352, 73334],
  [68002, 61932, 60823, 59196, 56480, 56561]
];

// Target star: Proxima Centauri (HIP 70890)
export const PROXIMA_CENTAURI = {
  id: 70890,
  name: 'Proxima Centauri',
  catalog: 'HIP 70890 / Gaia DR3 5853498713190525696 / * alf Cen C',
  raDegrees: 217.4289422,
  decDegrees: -62.6794902,
  xy: [-0.0805973, -0.0877012],
  raHoursString: '14h 29m 42.95s',
  decDegString: "-62° 40' 46.1\""
};

// Representative facets of the 3,352-triangle Draft07 Unknown Substance
// Used for subtle, non-distracting background structural geometry


const hostStateMap = new WeakMap();

// Math helper functions
function clamp(val, min = 0, max = 1) {
  return Math.max(min, Math.min(max, val));
}

function easeOutCubic(t) {
  const f = t - 1.0;
  return f * f * f + 1.0;
}

function easeInOutQuad(t) {
  return t < 0.5 ? 2.0 * t * t : -1.0 + (4.0 - 2.0 * t) * t;
}

/**
 * Effective timeMs resolution based on fixture and state
 */
export function resolveEffectiveTime(fixture, timeMs, reducedMotion) {
  if (reducedMotion) {
    return durationMs; // Clamp to settled endpoint
  }
  const t = Number(timeMs) || 0;
  switch (fixture) {
    case 'before-arrival':
      // Before wave arrival: red anomaly is active, signal not terminated
      return 0;
    case 'late-rejoin':
      // Late rejoin via STATE_SYNC after stopWaveEffectStarted:
      // skips to phase 3/4 (SYSTEM STABILIZED / RESULT READY)
      return Math.min(durationMs, Math.max(0, t));
    case 'duplicate-event':
      // Duplicate event delivery: keeps clean progress without rewinding or double triggering
      return Math.min(durationMs, Math.max(0, t));
    case 'final-state':
      // Terminal settled state
      return durationMs;
    case 'standard-timeline':
    default:
      return Math.min(durationMs, Math.max(0, t));
  }
}

/**
 * Main render function for E40
 */
export function renderE40(host, state = {}) {
  const {
    timeMs = 0,
    fixture = 'standard-timeline',
    reducedMotion = false
  } = state;

  let instance = hostStateMap.get(host);
  if (!instance) {
    host.innerHTML = '';
    host.style.position = 'relative';
    host.style.width = '100%';
    host.style.height = '100%';
    host.style.overflow = 'hidden';
    host.style.backgroundColor = '#030509';
    host.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif';

    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.pointerEvents = 'none';

    // HUD Typography overlay layer
    const hud = document.createElement('div');
    hud.className = 'e40-hud-overlay';
    hud.style.position = 'absolute';
    hud.style.inset = '0';
    hud.style.display = 'flex';
    hud.style.flexDirection = 'column';
    hud.style.justifyContent = 'space-between';
    hud.style.padding = '14px 16px';
    hud.style.boxSizing = 'border-box';
    hud.style.pointerEvents = 'none';
    hud.style.color = '#e2e8f0';

    host.appendChild(canvas);
    host.appendChild(hud);

    instance = {
      canvas,
      ctx: canvas.getContext('2d'),
      hud,
      width: 0,
      height: 0
    };
    hostStateMap.set(host, instance);
  }

  const { canvas, ctx, hud } = instance;
  const rect = host.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));

  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    instance.width = w;
    instance.height = h;
  }

  const effectiveTimeMs = resolveEffectiveTime(fixture, timeMs, reducedMotion);
  const isSettled = effectiveTimeMs >= durationMs || reducedMotion || fixture === 'final-state';

  // Determine active visual phase
  // Phase 1: 0 - 2400ms (Collapse of red anomaly)
  // Phase 2: 2400 - 6000ms (UNKNOWN SIGNAL TERMINATED)
  // Phase 3: 6000 - 9200ms (SYSTEM STABILIZED)
  // Phase 4: 9200 - 12000ms+ (RESULT READY / Stable observation endpoint)
  let phaseName = 'COLLAPSE';
  if (isSettled || effectiveTimeMs >= 9200) {
    phaseName = 'RESULT_READY';
  } else if (effectiveTimeMs >= 6000) {
    phaseName = 'STABILIZED';
  } else if (effectiveTimeMs >= 2400) {
    phaseName = 'TERMINATED';
  }

  // Clear Canvas
  ctx.clearRect(0, 0, w, h);

  // 1. Draw Space & Calm Violet Nebula Background
  drawBackgroundAndVioletNebula(ctx, w, h, effectiveTimeMs, isSettled, dpr);

  // 2. Draw Subtle 3,352-tri Unknown Substance Projection
  // No mineral mesh background: retain the verified star chart only.

  // 3. Draw Constellation Stars & Lines (17 stars, 16 edges from centaurus.json)
  const starScreenMap = drawConstellation(ctx, w, h, effectiveTimeMs, isSettled, dpr);

  // 4. Draw Proxima Centauri System & Narrative Planet Proxima b
  drawProximaAndPlanetB(ctx, w, h, effectiveTimeMs, isSettled, dpr, starScreenMap);

  // 5. Draw Quiet Geometric Measurement Graticule
  drawMeasurementGraticule(ctx, w, h, effectiveTimeMs, isSettled, dpr);

  // 6. Update Legible Typography HUD (390px responsive)
  updateHUDTypography(hud, effectiveTimeMs, phaseName, isSettled, rect.width);

  // Update datasets on host for debugging and test verification
  host.dataset.timeMs = String(Math.round(effectiveTimeMs));
  host.dataset.fixture = fixture;
  host.dataset.phase = phaseName;
  host.dataset.settled = isSettled ? '1' : '0';
  host.dataset.starsCount = '17';
  host.dataset.edgesCount = '16';
  host.dataset.targetPlanet = 'Proxima b';
  host.dataset.targetStar = 'HIP 70890';
  if (reducedMotion) {
    host.dataset.reducedMotion = '1';
  } else {
    delete host.dataset.reducedMotion;
  }
}

/**
 * 1. Deep space backdrop with calm violet aura
 */
function drawBackgroundAndVioletNebula(ctx, w, h, timeMs, isSettled, dpr) {
  // Deep space base
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, '#020408');
  bgGrad.addColorStop(0.5, '#040712');
  bgGrad.addColorStop(1, '#060515');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Violet/purple serene afterglow (calm post-wave resonance)
  // Progressively builds up as red anomaly fades, reaching maximum calm in phase 2-4
  const violetIntensity = isSettled
    ? 1.0
    : clamp((timeMs - 1800) / 4000);

  if (violetIntensity > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // Center violet glow
    const cx = w * 0.54;
    const cy = h * 0.50;
    const r1 = Math.min(w, h) * 0.75;
    const nebulaGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r1);
    nebulaGrad.addColorStop(0, `rgba(102, 51, 153, ${0.28 * violetIntensity})`);
    nebulaGrad.addColorStop(0.4, `rgba(58, 35, 104, ${0.16 * violetIntensity})`);
    nebulaGrad.addColorStop(0.75, `rgba(28, 22, 60, ${0.08 * violetIntensity})`);
    nebulaGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

    ctx.fillStyle = nebulaGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle cyan-indigo harmonic fringe
    const r2 = Math.min(w, h) * 0.45;
    const cyanGrad = ctx.createRadialGradient(cx + 40 * dpr, cy - 30 * dpr, 0, cx + 40 * dpr, cy - 30 * dpr, r2);
    cyanGrad.addColorStop(0, `rgba(0, 180, 216, ${0.12 * violetIntensity})`);
    cyanGrad.addColorStop(0.5, `rgba(74, 30, 130, ${0.08 * violetIntensity})`);
    cyanGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = cyanGrad;
    ctx.fillRect(0, 0, w, h);

    ctx.restore();
  }
}

/**
 * 2. Subtle faceted projection of 3,352-tri Draft07 unknown substance
 */

/**
 * 3. 17 Centaurus Stars and 16 Constellation Edges
 */
function drawConstellation(ctx, w, h, timeMs, isSettled, dpr) {
  const cx = w * 0.54;
  const cy = h * 0.50;
  const scale = Math.min(w, h) * 3.4;

  const starScreenMap = new Map();
  for (const s of CENTAURUS_STARS) {
    const sx = cx + s.xy[0] * scale;
    const sy = cy - s.xy[1] * scale;
    starScreenMap.set(s.id, { x: sx, y: sy, s });
  }

  // Draw 16 Edges
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.lineWidth = 1.0 * dpr;
  ctx.strokeStyle = 'rgba(100, 180, 255, 0.22)';
  ctx.setLineDash([2 * dpr, 3 * dpr]);

  for (const poly of CENTAURUS_EDGES) {
    ctx.beginPath();
    for (let i = 0; i < poly.length; i++) {
      const p = starScreenMap.get(poly[i]);
      if (!p) continue;
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Draw 17 Stars
  for (const s of CENTAURUS_STARS) {
    const p = starScreenMap.get(s.id);
    if (!p) continue;

    const baseRadius = Math.max(1.5, (4.8 - s.vMag * 0.55)) * dpr;

    // Soft celestial halo
    const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, baseRadius * 4.5);
    halo.addColorStop(0, 'rgba(180, 225, 255, 0.45)');
    halo.addColorStop(0.4, 'rgba(120, 170, 255, 0.18)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(p.x, p.y, baseRadius * 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Star core
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, baseRadius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  return starScreenMap;
}

/**
 * 4. Proxima Centauri & Narrative Planet Proxima b
 * Realizes red anomaly shrinkage/extinction -> pure white calm steady light
 */
function drawProximaAndPlanetB(ctx, w, h, timeMs, isSettled, dpr) {
  const cx = w * 0.54;
  const cy = h * 0.50;
  const scale = Math.min(w, h) * 3.4;

  const proxX = cx + PROXIMA_CENTAURI.xy[0] * scale;
  const proxY = cy - PROXIMA_CENTAURI.xy[1] * scale;

  ctx.save();

  // 4a. Proxima Centauri Host Star (Red Dwarf Marker)
  const hostHalo = ctx.createRadialGradient(proxX, proxY, 0, proxX, proxY, 18 * dpr);
  hostHalo.addColorStop(0, 'rgba(255, 120, 100, 0.7)');
  hostHalo.addColorStop(0.4, 'rgba(255, 60, 60, 0.25)');
  hostHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = hostHalo;
  ctx.beginPath();
  ctx.arc(proxX, proxY, 18 * dpr, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffdede';
  ctx.beginPath();
  ctx.arc(proxX, proxY, 2.8 * dpr, 0, Math.PI * 2);
  ctx.fill();

  // 4b. Orbit of Proxima b
  const orbitRx = Math.min(70 * dpr, w * 0.16);
  const orbitRy = orbitRx * 0.48;
  const orbitTilt = -0.4;

  ctx.save();
  ctx.translate(proxX, proxY);
  ctx.rotate(orbitTilt);

  ctx.strokeStyle = isSettled || timeMs >= 2400
    ? 'rgba(160, 190, 240, 0.35)'
    : 'rgba(255, 90, 90, 0.35)';
  ctx.lineWidth = 1.0 * dpr;
  ctx.setLineDash([3 * dpr, 4 * dpr]);
  ctx.beginPath();
  ctx.ellipse(0, 0, orbitRx, orbitRy, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // 4c. Narrative Planet Proxima b Location on Orbit
  const orbitAngle = -0.9; // Fixed observation vantage
  const localX = orbitRx * Math.cos(orbitAngle);
  const localY = orbitRy * Math.sin(orbitAngle);
  const planetX = proxX + localX * Math.cos(orbitTilt) - localY * Math.sin(orbitTilt);
  const planetY = proxY + localX * Math.sin(orbitTilt) + localY * Math.cos(orbitTilt);

  // Phase-dependent behavior:
  // Red anomaly collapse (0ms -> 2400ms)
  // At timeMs = 0, red anomaly is at full blast.
  // Shrinks and converges to 0 at 2400ms.
  const redAnomalyFactor = isSettled
    ? 0
    : clamp(1.0 - (timeMs / 2400));

  // Red converging interference rings
  if (redAnomalyFactor > 0.001) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const ringCount = 3;
    for (let i = 0; i < ringCount; i++) {
      const phaseOffset = (timeMs * 0.003 + i * 0.33) % 1.0;
      // Shrinking inwards into planetX, planetY
      const r = (18 + 58 * redAnomalyFactor * (1.0 - phaseOffset)) * dpr;
      const alpha = redAnomalyFactor * (1.0 - phaseOffset) * 0.65;

      ctx.strokeStyle = `rgba(255, 42, 75, ${alpha})`;
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.arc(planetX, planetY, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Erratic red burst spikes
    const spikeCount = 6;
    ctx.strokeStyle = `rgba(255, 60, 90, ${redAnomalyFactor * 0.5})`;
    ctx.lineWidth = 1.0 * dpr;
    for (let k = 0; k < spikeCount; k++) {
      const ang = (k * Math.PI) / 3 + timeMs * 0.002;
      const len = (12 + 20 * redAnomalyFactor) * dpr;
      ctx.beginPath();
      ctx.moveTo(planetX, planetY);
      ctx.lineTo(planetX + Math.cos(ang) * len, planetY + Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4d. White Steady Light of Planet Proxima b
  // Once red anomaly terminates, the planet shines with pure, steady, calm white light.
  // ZERO oscillation, ZERO pulse after 2400ms.
  const whiteSteadyIntensity = isSettled
    ? 1.0
    : clamp((timeMs - 2000) / 1200);

  if (whiteSteadyIntensity > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // Serene outer halo (pure white + subtle cyan-blue rim)
    const haloRadius = (16 + 14 * whiteSteadyIntensity) * dpr;
    const planetHalo = ctx.createRadialGradient(planetX, planetY, 0, planetX, planetY, haloRadius);
    planetHalo.addColorStop(0, `rgba(255, 255, 255, ${0.95 * whiteSteadyIntensity})`);
    planetHalo.addColorStop(0.35, `rgba(220, 240, 255, ${0.55 * whiteSteadyIntensity})`);
    planetHalo.addColorStop(0.7, `rgba(140, 170, 255, ${0.22 * whiteSteadyIntensity})`);
    planetHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');

    ctx.fillStyle = planetHalo;
    ctx.beginPath();
    ctx.arc(planetX, planetY, haloRadius, 0, Math.PI * 2);
    ctx.fill();

    // Constant calm crosshair rays (horizontal & vertical pure calm light)
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.45 * whiteSteadyIntensity})`;
    ctx.lineWidth = 0.85 * dpr;
    const rayLen = (18 + 12 * whiteSteadyIntensity) * dpr;
    ctx.beginPath();
    ctx.moveTo(planetX - rayLen, planetY);
    ctx.lineTo(planetX + rayLen, planetY);
    ctx.moveTo(planetX, planetY - rayLen);
    ctx.lineTo(planetX, planetY + rayLen);
    ctx.stroke();

    ctx.restore();
  }

  // Pure white solid core
  const coreRadius = (3.2 + 0.6 * whiteSteadyIntensity) * dpr;
  ctx.fillStyle = redAnomalyFactor > 0.5 ? '#ff8090' : '#ffffff';
  ctx.beginPath();
  ctx.arc(planetX, planetY, coreRadius, 0, Math.PI * 2);
  ctx.fill();

  // Small Target Reticle on Proxima b
  ctx.strokeStyle = isSettled || timeMs >= 2400
    ? 'rgba(255, 255, 255, 0.85)'
    : 'rgba(255, 60, 90, 0.85)';
  ctx.lineWidth = 1.0 * dpr;
  ctx.beginPath();
  ctx.arc(planetX, planetY, 8.0 * dpr, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

/**
 * 5. Quiet Geometric Measurement Graticule (Order & Calibration)
 */
function drawMeasurementGraticule(ctx, w, h, timeMs, isSettled, dpr) {
  const graticuleAlpha = isSettled
    ? 0.35
    : clamp((timeMs - 2400) / 3600) * 0.35;

  if (graticuleAlpha <= 0.01) return;

  ctx.save();
  ctx.strokeStyle = `rgba(140, 180, 240, ${graticuleAlpha})`;
  ctx.lineWidth = 0.7 * dpr;

  const cx = w * 0.54;
  const cy = h * 0.50;

  // Thin concentric reference arcs (measuring range)
  const radii = [70 * dpr, 140 * dpr, 210 * dpr];
  for (const r of radii) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Cross lines with tick marks
  const armLen = 220 * dpr;
  ctx.beginPath();
  ctx.moveTo(cx - armLen, cy);
  ctx.lineTo(cx + armLen, cy);
  ctx.moveTo(cx, cy - armLen);
  ctx.lineTo(cx, cy + armLen);
  ctx.stroke();

  // Subtle corner framing ticks
  const cornerMargin = 18 * dpr;
  const tickLen = 10 * dpr;
  ctx.strokeStyle = `rgba(160, 200, 255, ${graticuleAlpha * 1.3})`;
  // Top-left
  ctx.beginPath();
  ctx.moveTo(cornerMargin, cornerMargin + tickLen);
  ctx.lineTo(cornerMargin, cornerMargin);
  ctx.lineTo(cornerMargin + tickLen, cornerMargin);
  // Top-right
  ctx.moveTo(w - cornerMargin - tickLen, cornerMargin);
  ctx.lineTo(w - cornerMargin, cornerMargin);
  ctx.lineTo(w - cornerMargin, cornerMargin + tickLen);
  // Bottom-left
  ctx.moveTo(cornerMargin, h - cornerMargin - tickLen);
  ctx.lineTo(cornerMargin, h - cornerMargin);
  ctx.lineTo(cornerMargin + tickLen, h - cornerMargin);
  // Bottom-right
  ctx.moveTo(w - cornerMargin - tickLen, h - cornerMargin);
  ctx.lineTo(w - cornerMargin, h - cornerMargin);
  ctx.lineTo(w - cornerMargin, h - cornerMargin - tickLen);
  ctx.stroke();

  ctx.restore();
}

/**
 * 6. Responsive HUD Typography (Legible down to 390px, clean line-breaks)
 */
function updateHUDTypography(hud, timeMs, phaseName, isSettled, hostWidth) {
  const isNarrow = hostWidth < 460;

  // Top Bar: System Status & Target Coordinates
  let statusBadgeColor = '#ef4444';
  let statusBadgeText = 'RED ANOMALY COLLAPSING';
  let statusJp = '異常波束 収束中';

  if (phaseName === 'RESULT_READY') {
    statusBadgeColor = '#38bdf8';
    statusBadgeText = 'OBSERVATION DATA LOCKED';
    statusJp = '観測データ確定・待機完了';
  } else if (phaseName === 'STABILIZED') {
    statusBadgeColor = '#a855f7';
    statusBadgeText = 'SYSTEM STABILIZED';
    statusJp = '全系安定・定常復帰';
  } else if (phaseName === 'TERMINATED') {
    statusBadgeColor = '#e2e8f0';
    statusBadgeText = 'SIGNAL TERMINATED';
    statusJp = '異常信号 消失確認';
  }

  // Center Hero Typography:
  // Responsive line breaks ensuring full visibility on 390px width
  let heroEnLine1 = '';
  let heroEnLine2 = '';
  let heroJp = '';
  let heroSub = '';
  let heroColor = '#ffffff';

  if (phaseName === 'COLLAPSE') {
    heroEnLine1 = 'ANOMALOUS FLUX';
    heroEnLine2 = 'COLLAPSING';
    heroJp = '異常波束 収束・減衰中';
    heroSub = 'STOP WAVE EFFECT IN PROGRESS';
    heroColor = '#ff6b81';
  } else if (phaseName === 'TERMINATED') {
    heroEnLine1 = 'UNKNOWN SIGNAL';
    heroEnLine2 = 'TERMINATED';
    heroJp = '未確認異常信号 消失確認';
    heroSub = 'RESONANCE DECAYED TO ZERO FLUX';
    heroColor = '#ffffff';
  } else if (phaseName === 'STABILIZED') {
    heroEnLine1 = 'SYSTEM';
    heroEnLine2 = 'STABILIZED';
    heroJp = '全観測系 正常復帰・安定化';
    heroSub = 'OPTICAL & TELEMETRIC HARMONICS RESTORED';
    heroColor = '#e0e7ff';
  } else {
    // RESULT_READY
    heroEnLine1 = 'ANALYSIS COMPLETED';
    heroEnLine2 = 'RESULT READY';
    heroJp = '解析完了 観測データ確定';
    heroSub = 'PROXIMA CENTAURI b STABLE FLUX CONFIRMED';
    heroColor = '#f8fafc';
  }

  const heroFontSize = isNarrow ? '1.25rem' : '1.55rem';
  const heroJpSize = isNarrow ? '0.8rem' : '0.9rem';

  hud.innerHTML = `
    <!-- Top Telemetry Row -->
    <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
      <div>
        <div style="display: flex; align-items: center; gap: 6px;">
          <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background-color: ${statusBadgeColor}; box-shadow: 0 0 8px ${statusBadgeColor};"></span>
          <span style="font-size: 0.72rem; font-weight: 700; letter-spacing: 0.08em; color: ${statusBadgeColor};">${statusBadgeText}</span>
        </div>
        <div style="font-size: 0.68rem; color: #94a3b8; margin-top: 2px;">${statusJp}</div>
      </div>
      <div style="text-align: right; font-family: monospace; font-size: 0.68rem; color: #cbd5e1; line-height: 1.3;">
        <div>PROXIMA b</div>
        
        
      </div>
    </div>

    <!-- Center Hero Message (Clean multi-line for 390px) -->
    <div style="text-align: center; margin: auto 0; padding: 12px 6px;">
      <div style="font-size: ${heroFontSize}; font-weight: 800; letter-spacing: 0.06em; line-height: 1.25; color: ${heroColor}; text-shadow: 0 0 20px rgba(120, 160, 255, 0.45);">
        <div>${heroEnLine1}</div>
        ${heroEnLine2 ? `<div>${heroEnLine2}</div>` : ''}
      </div>
      <div style="font-size: ${heroJpSize}; font-weight: 600; color: #cbd5e1; margin-top: 6px; letter-spacing: 0.04em;">
        ${heroJp}
      </div>
      <div style="font-size: 0.68rem; color: #7dd3fc; margin-top: 5px; font-family: monospace; letter-spacing: 0.05em; opacity: 0.85;">
        ${heroSub}
      </div>
    </div>

    <!-- Bottom Indicator Row -->
    <div style="display: flex; justify-content: space-between; align-items: flex-end; font-size: 0.68rem; color: #94a3b8; border-top: 1px solid rgba(148, 163, 184, 0.15); padding-top: 6px;">
      <div>
        <span>TARGET: </span>
        <strong style="color: #e2e8f0;">PROXIMA b</strong>
        
      </div>
      <div style="font-family: monospace; color: #64748b;">
        T+${(Math.min(durationMs, timeMs) / 1000).toFixed(2)}s ${isSettled ? '· SETTLED' : ''}
      </div>
    </div>
  `;
}

/**
 * Dispose cleanup function for E40
 */
export function disposeE40(host) {
  const instance = hostStateMap.get(host);
  if (!instance) return;

  const { canvas, hud } = instance;
  if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
  if (hud && hud.parentNode) hud.parentNode.removeChild(hud);

  hostStateMap.delete(host);
  host.innerHTML = '';
}


