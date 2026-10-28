/**
 * dist/modules/E35-surface.js
 * Effect E35: 星海図HUD展開 サポートモジュール
 *
 * ケンタウルス座実17星16辺の幾何データ管理、合同相似変換、
 * Proxima Centauri / Proxima b 模式軌道展開、
 * および精密研究装置HUDのCanvasベクター描画エンジン。
 */

// 17 stars from pattern_projection.json / E26-v1.js (HIP IDs -> [px, py])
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

// Star names dictionary (Standard astronomical designations)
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

// α Cen (HIP 71683) position in raw 2D
export const ALPHA_CEN_POS = RAW_STARS["71683"];

// Proxima Centauri astronomical relation (physical companion of α Cen)
// Positioned with a clear astronomical companion offset in constellation plane
export const PROXIMA_OFFSET = [0.01095884202584084, -0.01246495470177959];
export const PROXIMA_POS = [-0.08059731507285994, -0.08770122551249841];

/**
 * Smoothstep interpolation
 */
export function smoothstep(min, max, value) {
  const x = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return x * x * (3 - 2 * x);
}

/**
 * Ease in-out cubic
 */
export function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Strict similarity transform (Scale + Translation, 0 distortion)
 * Maps pattern space [px, py] to screen space [sx, sy]
 */
export function transformPoint(px, py, camera, width, height) {
  // camera: { cx, cy, zoom }
  // zoom is the scale multiplier relative to base fitted scale
  const baseScale = Math.min(width, height) / 0.30;
  const s = baseScale * camera.zoom;
  const sx = width * 0.5 + (px - camera.cx) * s;
  const sy = height * 0.5 - (py - camera.cy) * s; // Invert Y for screen
  return { x: sx, y: sy };
}

/**
 * Draw research HUD grid, reticle, and brackets
 */
export function drawHUDFrame(ctx, width, height, isMobile) {
  ctx.save();
  ctx.strokeStyle = "rgba(56, 189, 248, 0.16)";
  ctx.lineWidth = 1;

  // Grid lines
  const gridStep = isMobile ? 40 : 60;
  ctx.beginPath();
  for (let x = 0; x < width; x += gridStep) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = 0; y < height; y += gridStep) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Corner brackets
  const bSize = isMobile ? 14 : 22;
  const pad = isMobile ? 8 : 16;
  ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  // Top-left
  ctx.moveTo(pad, pad + bSize); ctx.lineTo(pad, pad); ctx.lineTo(pad + bSize, pad);
  // Top-right
  ctx.moveTo(width - pad - bSize, pad); ctx.lineTo(width - pad, pad); ctx.lineTo(width - pad, pad + bSize);
  // Bottom-left
  ctx.moveTo(pad, height - pad - bSize); ctx.lineTo(pad, height - pad); ctx.lineTo(pad + bSize, height - pad);
  // Bottom-right
  ctx.moveTo(width - pad - bSize, height - pad); ctx.lineTo(width - pad, height - pad); ctx.lineTo(width - pad, height - pad - bSize);
  ctx.stroke();

  // Top system banner
  ctx.fillStyle = "rgba(15, 23, 42, 0.75)";
  ctx.fillRect(pad + 4, pad + 2, isMobile ? 180 : 260, isMobile ? 22 : 26);
  ctx.strokeStyle = "rgba(56, 189, 248, 0.35)";
  ctx.strokeRect(pad + 4, pad + 2, isMobile ? 180 : 260, isMobile ? 22 : 26);

  ctx.fillStyle = "#38bdf8";
  ctx.font = isMobile ? "9px monospace" : "11px monospace";
  ctx.fillText("CELESTIAL NAVIGATION", pad + 10, pad + (isMobile ? 16 : 19));

  ctx.restore();
}

/**
 * Draw 17 stars and 16 connection lines of Centaurus
 * Strictly preserving relative positions via transformPoint
 */
export function drawConstellation(ctx, camera, width, height, options = {}) {
  const {
    lineAlpha = 0.6,
    starAlpha = 0.9,
    highlightAlpha = 0.0,
    showLabels = true,
    isMobile = false
  } = options;

  ctx.save();

  // 1. Draw 16 connection lines
  ctx.strokeStyle = `rgba(56, 189, 248, ${lineAlpha * 0.75})`;
  ctx.lineWidth = isMobile ? 1.2 : 1.6;
  ctx.beginPath();
  for (const [idA, idB] of CONNECTIONS) {
    const pA = RAW_STARS[idA];
    const pB = RAW_STARS[idB];
    if (!pA || !pB) continue;
    const sA = transformPoint(pA[0], pA[1], camera, width, height);
    const sB = transformPoint(pB[0], pB[1], camera, width, height);
    ctx.moveTo(sA.x, sA.y);
    ctx.lineTo(sB.x, sB.y);
  }
  ctx.stroke();

  // Glow line pass
  ctx.strokeStyle = `rgba(125, 211, 252, ${lineAlpha * 0.35})`;
  ctx.lineWidth = isMobile ? 2.5 : 3.5;
  ctx.stroke();

  // 2. Draw 17 stars
  for (const [id, pos] of Object.entries(RAW_STARS)) {
    const s = transformPoint(pos[0], pos[1], camera, width, height);
    const isAlphaCen = (id === "71683");
    const isMajor = isAlphaCen || (id === "68702") || (id === "68933");
    const r = isAlphaCen ? (isMobile ? 4.5 : 6) : (isMajor ? (isMobile ? 3 : 4.5) : (isMobile ? 2 : 3));

    // Star glow
    const grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 2.8);
    grad.addColorStop(0, `rgba(255, 255, 255, ${starAlpha})`);
    grad.addColorStop(0.4, isAlphaCen ? `rgba(251, 191, 36, ${starAlpha * 0.9})` : `rgba(56, 189, 248, ${starAlpha * 0.8})`);
    grad.addColorStop(1, "rgba(56, 189, 248, 0)");

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r * 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Star core
    ctx.fillStyle = isAlphaCen ? "#fef08a" : "#ffffff";
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.fill();

    // Star label
    if (showLabels && camera.zoom < 2.5) {
      if (isMajor || camera.zoom > 1.2) {
        ctx.fillStyle = isAlphaCen ? "#fde047" : "rgba(224, 242, 254, 0.85)";
        ctx.font = isMobile ? "9px sans-serif" : "11px sans-serif";
        const name = STAR_NAMES[id] || id;
        ctx.fillText(name, s.x + r + 4, s.y + 3);
      }
    }
  }

  ctx.restore();
}

/**
 * Draw Proxima Centauri and its planetary orbit (Proxima b)
 */
export function drawProximaSystem(ctx, camera, width, height, options = {}) {
  const {
    phaseProgress = 0, // 0 to 1
    orbitAlpha = 1.0,
    isTargetAcquired = false,
    isMobile = false,
    timeMs = 0
  } = options;

  if (phaseProgress <= 0.01) return;

  ctx.save();
  const sProxima = transformPoint(PROXIMA_POS[0], PROXIMA_POS[1], camera, width, height);
  const sAlpha = transformPoint(ALPHA_CEN_POS[0], ALPHA_CEN_POS[1], camera, width, height);

  // Companion link indicator between Alpha Cen and Proxima Centauri
  ctx.strokeStyle = `rgba(251, 191, 36, ${0.4 * phaseProgress})`;
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sAlpha.x, sAlpha.y);
  ctx.lineTo(sProxima.x, sProxima.y);
  ctx.stroke();
  ctx.setLineDash([]);

  // Proxima Centauri (Red dwarf star)
  const starR = isMobile ? 3.5 : 5.0;
  const pGrad = ctx.createRadialGradient(sProxima.x, sProxima.y, 0, sProxima.x, sProxima.y, starR * 3.5);
  pGrad.addColorStop(0, `rgba(254, 240, 138, ${phaseProgress})`);
  pGrad.addColorStop(0.3, `rgba(248, 113, 113, ${phaseProgress * 0.9})`);
  pGrad.addColorStop(1, "rgba(248, 113, 113, 0)");

  ctx.fillStyle = pGrad;
  ctx.beginPath();
  ctx.arc(sProxima.x, sProxima.y, starR * 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f87171";
  ctx.beginPath();
  ctx.arc(sProxima.x, sProxima.y, starR, 0, Math.PI * 2);
  ctx.fill();

  // Identification Reticle around Proxima Centauri
  const reticleR = (isMobile ? 16 : 24) * (2.0 - phaseProgress);
  ctx.strokeStyle = `rgba(248, 113, 113, ${phaseProgress * 0.85})`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(sProxima.x, sProxima.y, reticleR, 0, Math.PI * 2);
  ctx.stroke();

  // Orbit of Proxima b (Schematic ellipse around Proxima Centauri)
  // Base scale in pixels for the orbit
  const orbitA = Math.min(width * 0.26, (isMobile ? 32 : 56) * camera.zoom);
  const orbitB = orbitA * 0.45;
  const orbitAngle = -0.35; // tilt angle

  ctx.save();
  ctx.translate(sProxima.x, sProxima.y);
  ctx.rotate(orbitAngle);

  // Draw orbit ellipse
  ctx.strokeStyle = `rgba(56, 189, 248, ${0.55 * orbitAlpha * phaseProgress})`;
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.ellipse(0, 0, orbitA, orbitB, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Compute position of planet Proxima b along the orbit
  // Deterministic orbital motion based on timeMs (no randoms)
  const orbSpeed = 0.0008;
  const theta = (Math.min(12000, timeMs) * orbSpeed) % (Math.PI * 2);
  const planetX = orbitA * Math.cos(theta);
  const planetY = orbitB * Math.sin(theta);

  // Restore rotation context for drawing planet reticle in screen coords
  ctx.restore();

  // Transform planet local position to screen coords
  const cosA = Math.cos(orbitAngle);
  const sinA = Math.sin(orbitAngle);
  const sPlanetX = sProxima.x + (planetX * cosA - planetY * sinA);
  const sPlanetY = sProxima.y + (planetX * sinA + planetY * cosA);

  // Draw planet Proxima b
  const planetR = isMobile ? 3.0 : 4.0;
  ctx.fillStyle = isTargetAcquired ? "#67e8f9" : "#38bdf8";
  ctx.beginPath();
  ctx.arc(sPlanetX, sPlanetY, planetR, 0, Math.PI * 2);
  ctx.fill();

  // Planet target lock reticle
  if (phaseProgress > 0.4) {
    const lockSize = isMobile ? 12 : 18;
    ctx.strokeStyle = isTargetAcquired ? "#22d3ee" : "rgba(56, 189, 248, 0.7)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(sPlanetX - lockSize * 0.5, sPlanetY - lockSize * 0.5, lockSize, lockSize);

    // Planet label
    ctx.fillStyle = "#e0f2fe";
    ctx.font = isMobile ? "bold 10px sans-serif" : "bold 12px sans-serif";
    const labelText = "Proxima b (系外惑星)";
    ctx.fillText(labelText, Math.max(14, Math.min(width - ctx.measureText(labelText).width - 14, sPlanetX + lockSize * 0.5 + 6)), sPlanetY + 22);
  }

  // Label for Proxima Centauri
  ctx.fillStyle = "#fecdd3";
  ctx.font = isMobile ? "9px sans-serif" : "11px sans-serif";
  ctx.fillText("Proxima Centauri", Math.max(14, Math.min(width - 128, sProxima.x + starR + 8)), sProxima.y - 23);

  ctx.restore();

  return { sProxima, sPlanet: { x: sPlanetX, y: sPlanetY } };
}

/**
 * Draw Stop Wave Transmission beam & wave fronts
 */
export function drawStopWave(ctx, origin, target, options = {}) {
  const {
    progress = 0, // 0 (start transmission) to 1 (fully arrived/stabilized)
    isMobile = false,
    phase = "transmitting", // "preparing" | "transmitting" | "arrived" | "stabilized"
    timeMs = 0
  } = options;

  if (progress <= 0 || !origin || !target) return;

  ctx.save();
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dist = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);

  ctx.translate(origin.x, origin.y);
  ctx.rotate(angle);

  // Reach distance of the stop wave beam
  const reach = Math.min(dist, dist * Math.min(1.0, progress * 1.35));

  // Main high-coherence stop wave beam line
  const beamAlpha = phase === "stabilized" ? 0.35 : 0.85;
  const grad = ctx.createLinearGradient(0, 0, reach, 0);
  grad.addColorStop(0, `rgba(56, 189, 248, ${beamAlpha})`);
  grad.addColorStop(0.7, `rgba(99, 102, 241, ${beamAlpha * 0.9})`);
  grad.addColorStop(1, `rgba(192, 132, 252, ${beamAlpha})`);

  ctx.strokeStyle = grad;
  ctx.lineWidth = isMobile ? 2.5 : 4.0;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(reach, 0);
  ctx.stroke();

  // Multi-phase pulse wavefronts propagating forward
  const waveCount = 5;
  for (let i = 0; i < (phase === "stabilized" ? 0 : waveCount); i++) {
    // Wavefront position along the beam
    const offset = (timeMs * 0.00045 + i / waveCount) % 1.0;
    const waveDist = offset * reach;
    if (waveDist > 5 && waveDist <= reach) {
      const wAlpha = (1 - offset) * (phase === "stabilized" ? 0.25 : 0.8);
      ctx.strokeStyle = `rgba(168, 85, 247, ${wAlpha})`;
      ctx.lineWidth = isMobile ? 1.5 : 2.5;

      // Arc wavefront
      const arcR = (isMobile ? 12 : 20) * (0.5 + offset * 0.8);
      ctx.beginPath();
      ctx.arc(waveDist, 0, arcR, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.stroke();
    }
  }

  // Wave impact / neutralization effect at target
  if (reach >= dist * 0.95) {
    const impactProg = Math.max(0, Math.min(1, (progress - 0.7) / 0.3));
    const impactR = (isMobile ? 18 : 32) * (0.8 + impactProg * 0.6);

    const impGrad = ctx.createRadialGradient(dist, 0, 0, dist, 0, impactR);
    if (phase === "stabilized") {
      impGrad.addColorStop(0, "rgba(255, 255, 255, 0.9)");
      impGrad.addColorStop(0.4, "rgba(56, 189, 248, 0.6)");
      impGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
    } else {
      impGrad.addColorStop(0, "rgba(254, 215, 170, 0.95)");
      impGrad.addColorStop(0.4, "rgba(236, 72, 153, 0.7)");
      impGrad.addColorStop(1, "rgba(168, 85, 247, 0)");
    }

    ctx.fillStyle = impGrad;
    ctx.beginPath();
    ctx.arc(dist, 0, impactR, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draw HUD Status Card & Astronomical Info Card
 * Ensured readable at 390px mobile viewport without truncation
 */
export function drawHUDStatusCard(ctx,width,height,data,isMobile) {
 ctx.save();const pad=14,y=height-126,w=width-28;
 ctx.fillStyle='rgba(6,15,30,.96)';ctx.fillRect(pad,y,w,112);
 ctx.strokeStyle=data.isStabilized?'#55bfa8':'#377692';ctx.strokeRect(pad,y,w,112);
 ctx.fillStyle=data.isStabilized?'#9be2c8':'#8bcfe7';ctx.font='12px monospace';
 const states={PREPARED:'STANDBY',RESERVED:'START RESERVED',TRANSMITTING:'TRANSMITTING',COMPLETED:'STABILIZED'};
 ctx.fillText(states[data.protocolState]||data.protocolState,pad+12,y+22);
 ctx.fillStyle='#eef6fa';ctx.font='bold 16px sans-serif';ctx.fillText(data.subTitle,pad+12,y+47);
 ctx.fillStyle='#c3d8e5';ctx.font='14px sans-serif';ctx.fillText(data.statusMessage,pad+12,y+72,w-24);
 ctx.fillStyle='#8fa9ba';ctx.font='12px sans-serif';
 const detail=data.isStabilized?'Proxima b · SYSTEM STABILIZED':data.protocolState==='PREPARED'?'CENTAURUS → PROXIMA CENTAURI': 'PROXIMA CENTAURI → PROXIMA b';
 ctx.fillText(detail,pad+12,y+95,w-24);ctx.restore();
}
