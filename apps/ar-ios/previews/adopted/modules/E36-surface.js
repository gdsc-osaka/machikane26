/**
 * E36-surface.js
 * Specialized geometry, perspective projection, and celestial calculation support for E36 (Physical Starmap Poster Overlay & Continuous HUD Fallback).
 *
 * Isolated support module strictly adhering to:
 * - Real 17 stars & 16 edges from Centaurus constellation (identical to E26 / pattern_projection.json).
 * - No dummy spheres, no pseudo-random stars.
 * - Pure deterministic mathematical calculations driven purely by parameters (no RAF, no setInterval, no wall-clock Date.now).
 * - Independent geometry helper isolated from E35.
 */

// 17 stars from Centaurus constellation
// Keys: HIP IDs, Values: raw 2D pattern coordinates [px, py] normalized in roughly [-0.12, 0.12]
export const RAW_STARS = {
  "56480": [ 0.11321711300375142, -0.030861515127332102],
  "56561": [ 0.1120867589795019,  -0.09],
  "59196": [ 0.0759980658129757,  -0.006940213340787597],
  "60823": [ 0.05419506190492616, -0.0036185438076702667],
  "61932": [ 0.03926458132501287,  0.004964532759627959],
  "65109": [-0.00402762043105542,  0.08768768300690993],
  "65936": [-0.015601214311022023, 0.06948496988366784],
  "66657": [-0.025397853140656235,-0.02547363529024123],
  "67464": [-0.0360515138301736,   0.0540825522407019],
  "67472": [-0.03617544269760826,  0.04877354233608073],
  "68002": [-0.04273723723161622,  0.01625424430381241],
  "68282": [-0.04621503723328662,  0.03303713261017913],
  "68702": [-0.05191385247036599, -0.07212284763445895],
  "68933": [-0.05508108412110187,  0.09],
  "71352": [-0.08701290011608517,  0.050907265787620684],
  "71683": [-0.09155615709870078, -0.07523627081071882],
  "73334": [-0.11321711300375162,  0.05126948854656164]
};

// 4 polylines connecting the 17 stars (total 16 segments)
export const LINE_CHAINS = [
  [71683, 68702, 66657, 68002, 68282, 67472, 67464, 65936, 65109],
  [67464, 68933],
  [67472, 71352, 73334],
  [68002, 61932, 60823, 59196, 56480, 56561]
];

// Star names dictionary
export const STAR_NAMES = {
  "56480": "A Cen",
  "56561": "λ Cen",
  "59196": "δ Cen",
  "60823": "σ Cen",
  "61932": "γ Cen",
  "65109": "ι Cen",
  "65936": "d Cen",
  "66657": "ε Cen",
  "67464": "ν Cen",
  "67472": "μ Cen",
  "68002": "ζ Cen",
  "68282": "υ¹ Cen",
  "68702": "β Cen (Hadar)",
  "68933": "θ Cen (Menkent)",
  "71352": "η Cen",
  "71683": "α Cen (Rigil Kent)",
  "73334": "κ Cen"
};

// 16 distinct connections
export const CONNECTIONS = [];
for (const chain of LINE_CHAINS) {
  for (let i = 0; i < chain.length - 1; i++) {
    CONNECTIONS.push([String(chain[i]), String(chain[i + 1])]);
  }
}

// Proxima Centauri (α Cen C) position relative to raw 2D pattern
// Proxima is located roughly 2.2 degrees away from Alpha Centauri (HIP 71683)
// For schematic storytelling, positioned near Rigil Kent:
export const PROXIMA_STAR = {
  id: "70890",
  name: "Proxima Centauri",
  hipId: "HIP 70890",
  rawCoords: [-0.08059731507285994, -0.08770122551249841],
  orbitRadiusRaw: 0.012
};

/**
 * Standard Perspective Poster quad in normalized reference canvas [0, 800] x [0, 600].
 * Models a physical poster hanging on a research room wall viewed at an oblique angle.
 */
export const POSTER_QUAD = [
  { x: 130, y: 95 },   // Top-Left (p0)
  { x: 670, y: 65 },   // Top-Right (p1)
  { x: 720, y: 525 },  // Bottom-Right (p2)
  { x: 160, y: 555 }   // Bottom-Left (p3)
];

/**
 * Project a point from poster UV space [0, 1]x[0, 1] into the perspective quad on screen.
 * Uses bilinear interpolation with perspective depth weighting.
 */
export function projectPosterUV(u,v) {
 const [p0,p1,p2,p3]=POSTER_QUAD;
 const dx1=p1.x-p2.x,dx2=p3.x-p2.x,dx3=p0.x-p1.x+p2.x-p3.x;
 const dy1=p1.y-p2.y,dy2=p3.y-p2.y,dy3=p0.y-p1.y+p2.y-p3.y;
 const den=dx1*dy2-dx2*dy1,g=(dx3*dy2-dx2*dy3)/den,h=(dx1*dy3-dx3*dy1)/den;
 const d=g*u+h*v+1;
 return {x:((p1.x-p0.x+g*p1.x)*u+(p3.x-p0.x+h*p3.x)*v+p0.x)/d,y:((p1.y-p0.y+g*p1.y)*u+(p3.y-p0.y+h*p3.y)*v+p0.y)/d};
}

/**
 * Converts raw 2D pattern coordinate [px, py] to Poster UV [0, 1]x[0, 1].
 * px range: [-0.125, 0.125], py range: [-0.10, 0.10]
 * Centered and scaled with margin on poster.
 */
export function rawToPosterUV(px, py) {
  const u = 0.5 + (px / 0.28);
  const v = 0.5 - (py / 0.23); // Invert Y for UV space
  return {
    u: Math.max(0.04, Math.min(0.96, u)),
    v: Math.max(0.04, Math.min(0.96, v))
  };
}

/**
 * Computes the screen position of a star on the physical poster surface.
 */
export function getStarPosterPoint(px, py) {
  const uv = rawToPosterUV(px, py);
  return projectPosterUV(uv.u, uv.v);
}

/**
 * Computes standard celestial HUD screen coordinates [0, 800] x [0, 600].
 * When tracking is lost or poster is not detected, HUD fallback presents
 * the identical 17 stars in an upright, centered scientific coordinate frame.
 */
export function getStarHudPoint(px, py) {
  // Center: (400, 305), Scale: 1400px per unit
  const hx = 400 + px * 1550;
  const hy = 305 - py * 1550;
  return { x: hx, y: hy };
}

/**
 * Computes interpolated coordinates between physical poster overlay and HUD fallback.
 * @param {number} px Raw X coordinate
 * @param {number} py Raw Y coordinate
 * @param {number} trackWeight 1.0 = fully tracked onto poster, 0.0 = fully in HUD fallback
 */
export function getBlendedPoint(px, py, trackWeight) {
  const posterPt = getStarPosterPoint(px, py);
  const hudPt = getStarHudPoint(px, py);
  const w = Math.max(0, Math.min(1, trackWeight));
  return {
    x: posterPt.x * w + hudPt.x * (1 - w),
    y: posterPt.y * w + hudPt.y * (1 - w)
  };
}

/**
 * Smooth Hermite / EaseInOut cubic interpolation helper
 */
export function smoothstep(min, max, value) {
  const x = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return x * x * (3 - 2 * x);
}

/**
 * Computes the tracking weight (0.0 to 1.0) and status string for a given fixture and timeMs.
 * Ensures seamless, uninterrupted time progression across tracking loss and reacquisition.
 */
export function evaluateTrackingState(fixture, timeMs, reducedMotion) {
  const t = Math.max(0, Number(timeMs) || 0);

  switch (fixture) {
    case 'tracked':
      return { weight: 1.0, state: 'TRACKED', badge: 'POSTER OVERLAY (ACTIVE)' };

    case 'not-detected':
      return { weight: 0.0, state: 'NOT_DETECTED', badge: 'HUD FALLBACK (CONTINUOUS)' };

    case 'lost':
      // Tracking lost at 1800ms -> seamlessly falls back to HUD by 2400ms without stopping sequence
      if (t < 1800) {
        return { weight: 1.0, state: 'TRACKED', badge: 'POSTER OVERLAY (ACTIVE)' };
      } else if (t < 2400) {
        const p = smoothstep(1800, 2400, t);
        return { weight: 1.0 - p, state: 'DEGRADING', badge: 'TRANSITIONING TO HUD' };
      } else {
        return { weight: 0.0, state: 'LOST', badge: 'HUD FALLBACK (CONTINUOUS)' };
      }

    case 'reacquired':
      // Starts in HUD fallback, reacquires physical poster at 3200ms -> 3800ms
      if (t < 3200) {
        return { weight: 0.0, state: 'NOT_DETECTED', badge: 'HUD FALLBACK (CONTINUOUS)' };
      } else if (t < 3800) {
        const p = smoothstep(3200, 3800, t);
        return { weight: p, state: 'REACQUIRING', badge: 'ALIGNING TO POSTER' };
      } else {
        return { weight: 1.0, state: 'TRACKED', badge: 'POSTER OVERLAY (ACTIVE)' };
      }

    case 'prepared':
    case 'reserved':
      // Staff preparation / reservation phase; tracking is active, awaiting wave trigger
      return { weight: 1.0, state: 'TRACKED', badge: 'POSTER OVERLAY (READY)' };

    case 'late-rejoin':
      // Late joiners immediately resume at ongoing time; poster tracked
      return { weight: 1.0, state: 'TRACKED', badge: 'POSTER OVERLAY (SYNCED)' };

    case 'completed':
      // End state held; poster tracked
      return { weight: 1.0, state: 'TRACKED', badge: 'POSTER OVERLAY (COMPLETED)' };

    case 'timeline':
    case 'standard':
    default:
      // Representative multi-phase test fixture:
      // 0 - 3200ms: tracked on poster
      // 3200 - 3800ms: tracking lost (e.g. angle / backlighting perturbation)
      // 3800 - 6200ms: continuous HUD fallback (no sequence stoppage, wave propagation continues!)
      // 6200 - 6800ms: reacquired onto poster
      // 6800 - 12000ms: settled overlay through completion
      if (t < 3200) {
        return { weight: 1.0, state: 'TRACKED', badge: 'POSTER OVERLAY (ACTIVE)' };
      } else if (t < 3800) {
        const p = smoothstep(3200, 3800, t);
        return { weight: 1.0 - p, state: 'DEGRADING', badge: 'TRANSITIONING TO HUD' };
      } else if (t < 6200) {
        return { weight: 0.0, state: 'LOST', badge: 'HUD FALLBACK (CONTINUOUS)' };
      } else if (t < 6800) {
        const p = smoothstep(6200, 6800, t);
        return { weight: p, state: 'REACQUIRING', badge: 'ALIGNING TO POSTER' };
      } else {
        return { weight: 1.0, state: 'TRACKED', badge: 'POSTER OVERLAY (ACTIVE)' };
      }
  }
}

/**
 * Calculates stop wave transmission parameters.
 * Sequence protocol milestones:
 * - 0 - 2000ms: Preparation & Arming (FINAL_TRANSMISSION_STARTED). No wave emitted yet!
 * - 2000ms (startedAt): Wave emission commences.
 * - 2000 - 8000ms: Wave wavefront propagates across constellation toward Proxima b.
 * - 8000ms (endsAt): Wave reaches Proxima b, neutralizing the unknown signal.
 * - 8000 - 9200ms: Short stabilization settle phase (settleProgress 0 -> 1).
 * - >= 9200ms: Fully settled and static through completion (+10s held).
 *
 * Reduced Motion rule:
 * - prepared / reserved: armed true, emitting false, completed false, waveProgress 0, settleProgress 0, pulses [] (not prematurely finished).
 * - others: maintains the logical state at the given timestamp without skipping to completion; pulses omitted [].
 */
export function calculateWaveDynamics(timeMs, fixture, reducedMotion) {
  let effectiveTime = Math.max(0, Number(timeMs) || 0);
  if (fixture === 'late-rejoin' && effectiveTime < 5000) {
    effectiveTime = 5000;
  }

  // Prepared & reserved fixtures hold in arming state without launching wave
  if (fixture === 'prepared' || fixture === 'reserved') {
    return {
      armed: true,
      emitting: false,
      completed: false,
      waveProgress: 0.0,
      settleProgress: 0.0,
      targetInterferenceAlpha: 0.85,
      targetStabilizedAlpha: 0.0,
      pulses: []
    };
  }

  // Completed fixture immediately exhibits settled state
  if (fixture === 'completed') {
    return {
      armed: true,
      emitting: false,
      completed: true,
      waveProgress: 1.0,
      settleProgress: 1.0,
      targetInterferenceAlpha: 0.0,
      targetStabilizedAlpha: 1.0,
      pulses: []
    };
  }

  // Phase 2: effectiveTime >= 8000: Wave has reached destination, settling down
  if (effectiveTime >= 8000) {
    const settleProgress = Math.min(1.0, (effectiveTime - 8000) / 1200);
    const targetStabilizedAlpha = settleProgress;
    return {
      armed: true,
      emitting: false,
      completed: true,
      waveProgress: 1.0,
      settleProgress,
      targetInterferenceAlpha: 0.0,
      targetStabilizedAlpha,
      pulses: []
    };
  }

  // Phase 0: effectiveTime < 2000: Standby / Ready (No premature wave emission!)
  if (effectiveTime < 2000) {
    const targetInterferenceAlpha = reducedMotion
      ? 0.85
      : 0.7 + 0.2 * Math.sin((effectiveTime / 500) * Math.PI);
    return {
      armed: true,
      emitting: false,
      completed: false,
      waveProgress: 0.0,
      settleProgress: 0.0,
      targetInterferenceAlpha,
      targetStabilizedAlpha: 0.0,
      pulses: []
    };
  }

  // Phase 1: 2000 <= effectiveTime < 8000: Active wave propagation
  const tWave = (effectiveTime - 2000) / 6000; // 0.0 to 1.0
  const waveProgress = smoothstep(0, 1, tWave);

  // Generate 4 coherent pulse ripples traveling behind the wavefront (omitted for Reduced Motion)
  const pulses = [];
  if (!reducedMotion) {
    for (let i = 0; i < 4; i++) {
      const offset = i * 0.18;
      const pProg = tWave * 1.5 - offset;
      if (pProg > 0 && pProg <= 1.05) {
        pulses.push({
          progress: Math.min(1.0, pProg),
          intensity: Math.sin(Math.min(1.0, pProg) * Math.PI) * (1.0 - i * 0.18)
        });
      }
    }
  }

  // Target interference diminishes as wave reaches it
  const targetInterferenceAlpha = Math.max(0, 0.9 * (1.0 - smoothstep(0.7, 1.0, waveProgress)));
  // Stabilized alpha connects to short settle after 8000ms; remains 0.0 before arrival
  const targetStabilizedAlpha = 0.0;

  return {
    armed: true,
    emitting: true,
    completed: false,
    waveProgress,
    settleProgress: 0.0,
    targetInterferenceAlpha,
    targetStabilizedAlpha,
    pulses
  };
}
