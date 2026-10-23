/**
 * E36-v1.js
 * Effect E36: 物理星海図重畳 (Physical Starmap Poster Overlay & Continuous HUD Fallback)
 *
 * Requirements & Specifications:
 * - サンプルの透視平面ポスターfixtureに同じ実17星16辺/強調/波を重ね、認識済なら面に沿う。
 * - 実ARマーカー追跡とは偽らない（Browser Prototypeとしての透視平面モデル）。
 * - 独自のダミー球や乱数星配置は禁止。E26/centaurus.jsonと同一の実17星16辺を使用。
 * - fixtures: 9 fixtures
 *   ['timeline', 'tracked', 'lost', 'not-detected', 'reacquired', 'prepared', 'reserved', 'late-rejoin', 'completed']
 *   先頭 fixture は timeline。
 * - lost/not-detectedなら同じ進行位置のHUDへ即継続、ポスター要求やSection/Sector判定や新ゲート禁止。
 * - HUDは星座/恒星/惑星と停止波の結果を維持。
 * - 手元fixture比較により重畳とfallbackが視覚的にわかる。
 * - E35は依存不可、専用support 'E36-surface.js' に分離。
 * - 最新protocol要点:
 *     - FINAL_TRANSMISSION_STARTED では準備のみ（停止波発射なし）。
 *     - 停止波 STOP_WAVE_EFFECT_STARTED の未来絶対 startedAt/endsAt で待機/途中復帰/終了保持。
 *     - 受信瞬間から再生しない、AR GAME_CLEARED不要。
 *     - 座標値はServerから来ずローカルだが本番未決なので新座標は表示しない。
 *     - durationは模型専用。
 *     - Proxima/惑星は物語フィクション、軌道は模式。
 * - 自律RAF/timer/CSS animation禁止、timeMsのみ、WeakMap独立、disposeで解放。
 * - Reduced Motion時は各fixtureの論理状態を保持した静止snapshot（prepared/reservedは未発射、安定終点へ強制ジャンプしない）。
 * - 技術説明は製品画面に出さずレポートへ。
 */

import {
  RAW_STARS,
  LINE_CHAINS,
  STAR_NAMES,
  CONNECTIONS,
  PROXIMA_STAR,
  POSTER_QUAD,
  projectPosterUV,
  getStarPosterPoint,
  getStarHudPoint,
  getBlendedPoint,
  evaluateTrackingState,
  calculateWaveDynamics,
  smoothstep
} from './E36-surface.js';

export const durationMs = 12000;
export const loopHoldMs = 2000;
export const fixtures = [
  'timeline',
  'tracked',
  'lost',
  'not-detected',
  'reacquired',
  'prepared',
  'reserved',
  'late-rejoin',
  'completed'
];

// 固定されたProxima bのraw座標 (fixed arrival point)
// Proxima Centauri [-0.080597, -0.087701] 近傍
const arrivalAngle = (8000 / 2500) * Math.PI * 2;
export const PROXIMA_B_RAW = [
  PROXIMA_STAR.rawCoords[0] + Math.cos(arrivalAngle) * 0.016,
  PROXIMA_STAR.rawCoords[1] + Math.sin(arrivalAngle) * 0.009
]; // Preserve the original 8000ms schematic orbit endpoint; no new celestial coordinates.

// 地球側観測・送信アンカーのraw座標
export const EARTH_ANCHOR_RAW = [0.10, -0.08];

const instances = new WeakMap();

/**
 * Main render function
 */
export function render(host, {
  timeMs = 0,
  fixture = 'timeline',
  seed = 1,
  manual = false,
  onAction,
  reducedMotion = false
} = {}) {
  if (!host) return;

  let instance = instances.get(host);
  if (!instance) {
    instance = {
      container: null,
      svg: null,
      elements: {}
    };
    instances.set(host, instance);
  }

  // Setup DOM structure once
  if (!instance.container || !host.contains(instance.container)) {
    host.innerHTML = '';

    const container = document.createElement('div');
    container.className = 'e36-container';
    container.style.cssText = `
      position: relative;
      container-type: inline-size;
      width: 100%;
      height: 100%;
      aspect-ratio: 4 / 3;
      margin: 0 auto;
      background: radial-gradient(ellipse at 50% 50%, #061325 0%, #030712 100%);
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      user-select: none;
      box-sizing: border-box;
      color: #ffffff;
    `;

    // SVG Drawing Canvas (800 x 600 reference viewport, 4:3 fit)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'e36-svg-viewport');
    svg.setAttribute('viewBox', '0 0 800 600');
    svg.style.cssText = `
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
    `;

    // Precalculate perspective homography internal grid lines for the physical poster
    const posterGridLines = [];
    const gridDivisions = [0.25, 0.50, 0.75];
    for (const u of gridDivisions) {
      const pTop = projectPosterUV(u, 0.04);
      const pBottom = projectPosterUV(u, 0.96);
      posterGridLines.push(`<line x1="${pTop.x.toFixed(1)}" y1="${pTop.y.toFixed(1)}" x2="${pBottom.x.toFixed(1)}" y2="${pBottom.y.toFixed(1)}" stroke="#162a45" stroke-width="0.8" stroke-dasharray="3 4"/>`);
    }
    for (const v of gridDivisions) {
      const pLeft = projectPosterUV(0.04, v);
      const pRight = projectPosterUV(0.96, v);
      posterGridLines.push(`<line x1="${pLeft.x.toFixed(1)}" y1="${pLeft.y.toFixed(1)}" x2="${pRight.x.toFixed(1)}" y2="${pRight.y.toFixed(1)}" stroke="#162a45" stroke-width="0.8" stroke-dasharray="3 4"/>`);
    }

    svg.innerHTML = `
      <defs>
        <radialGradient id="e36StarHalo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
          <stop offset="30%" stop-color="#7dd3fc" stop-opacity="0.85"/>
          <stop offset="70%" stop-color="#0284c7" stop-opacity="0.3"/>
          <stop offset="100%" stop-color="#0369a1" stop-opacity="0"/>
        </radialGradient>

        <radialGradient id="e36AlphaGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
          <stop offset="25%" stop-color="#fde047" stop-opacity="0.9"/>
          <stop offset="60%" stop-color="#ca8a04" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#854d0e" stop-opacity="0"/>
        </radialGradient>

        <radialGradient id="e36ProximaGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
          <stop offset="35%" stop-color="#f87171" stop-opacity="0.95"/>
          <stop offset="75%" stop-color="#dc2626" stop-opacity="0.4"/>
          <stop offset="100%" stop-color="#991b1b" stop-opacity="0"/>
        </radialGradient>

        <radialGradient id="e36StabilizedGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
          <stop offset="30%" stop-color="#38bdf8" stop-opacity="0.9"/>
          <stop offset="70%" stop-color="#10b981" stop-opacity="0.5"/>
          <stop offset="100%" stop-color="#059669" stop-opacity="0"/>
        </radialGradient>

        <filter id="e36GlowFilter" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.5" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
      </defs>

      <!-- Physical Poster Surface Layer (Perspective Quad, Non-illuminated Matte #0c192c) -->
      <g class="e36-poster-group">
        <!-- Physical Board Polygon (Low-saturation, no glow) -->
        <polygon class="e36-poster-board" points="${POSTER_QUAD.map(p => `${p.x},${p.y}`).join(' ')}"
          fill="#0c192c" stroke="#1e3a5f" stroke-width="1.0" stroke-opacity="0.7"/>

        <!-- Poster Internal Decorative Grid Lines (Homography-aligned via projectPosterUV) -->
        <g class="e36-poster-internal-grid" stroke-opacity="0.5">
          ${posterGridLines.join('')}
        </g>

        <!-- Corner Alignment Marks (Subtle, no glow) -->
        <g class="e36-poster-corners" stroke="#1e3a5f" stroke-width="1.0">
          ${POSTER_QUAD.map(p => `
            <line x1="${p.x - 7}" y1="${p.y}" x2="${p.x + 7}" y2="${p.y}" stroke-opacity="0.7"/>
            <line x1="${p.x}" y1="${p.y - 7}" x2="${p.x}" y2="${p.y + 7}" stroke-opacity="0.7"/>
          `).join('')}
        </g>

        <!-- Low-key Poster Identification Text (Printed Matte) -->
        <text class="e36-poster-title" x="160" y="125" fill="#334155" font-size="11" font-family="monospace" letter-spacing="1.5">
          CENTAURUS
        </text>
      </g>

      <!-- Central HUD Celestial Frame (Minimal, subtle guides when in fallback) -->
      <g class="e36-hud-celestial-frame">
        <circle cx="400" cy="305" r="235" fill="none" stroke="#0ea5e9" stroke-width="0.8" stroke-opacity="0.18" stroke-dasharray="3 5"/>
        <line x1="400" y1="80" x2="400" y2="530" stroke="#0ea5e9" stroke-width="0.5" stroke-opacity="0.15" stroke-dasharray="2 6"/>
        <line x1="170" y1="305" x2="630" y2="305" stroke="#0ea5e9" stroke-width="0.5" stroke-opacity="0.15" stroke-dasharray="2 6"/>
      </g>

      <!-- Wave Emission Layer (Stop Wave Rings & Pulses) -->
      <g class="e36-wave-layer" filter="url(#e36GlowFilter)"></g>

      <!-- 16 Constellation Edges Layer -->
      <g class="e36-edges-layer" filter="url(#e36GlowFilter)"></g>

      <!-- Target Orbit & Planet Layer (Proxima Centauri & Proxima b) -->
      <g class="e36-target-layer" filter="url(#e36GlowFilter)"></g>

      <!-- 17 Constellation Stars Layer -->
      <g class="e36-stars-layer"></g>

      <!-- HUD Reticle & Crosshair over Target -->
      <g class="e36-target-reticle"></g>
    `;
    container.appendChild(svg);

    // Build static SVG lines and star nodes
    const edgesLayer = svg.querySelector('.e36-edges-layer');
    const starsLayer = svg.querySelector('.e36-stars-layer');

    const edgeElements = [];
    CONNECTIONS.forEach(([s1, s2], idx) => {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('class', `e36-edge e36-edge-${idx}`);
      line.setAttribute('stroke', '#38bdf8');
      line.setAttribute('stroke-width', '1.6');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('stroke-opacity', '0.75');
      edgesLayer.appendChild(line);
      edgeElements.push(line);
    });

    const starNodes = {};
    Object.keys(RAW_STARS).forEach(id => {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', `e36-star-node e36-star-${id}`);

      const halo = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      halo.setAttribute('class', 'e36-star-halo');
      halo.setAttribute('r', id === '71683' || id === '68702' ? '12' : '8');
      halo.setAttribute('fill', id === '71683' ? 'url(#e36AlphaGlow)' : 'url(#e36StarHalo)');
      halo.setAttribute('opacity', '0.65');
      g.appendChild(halo);

      const core = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      core.setAttribute('class', 'e36-star-core');
      core.setAttribute('r', id === '71683' || id === '68702' ? '3.2' : '2.0');
      core.setAttribute('fill', '#ffffff');
      core.setAttribute('stroke', '#38bdf8');
      core.setAttribute('stroke-width', '1.0');
      g.appendChild(core);

      const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      label.setAttribute('class', 'e36-star-label');
      label.setAttribute('font-family', 'monospace');
      label.setAttribute('fill', '#94a3b8');
      label.setAttribute('dx', '8');
      label.setAttribute('dy', '4');
      label.textContent = id === '71683' ? 'α Cen' : id === '68702' ? 'β Cen' : (STAR_NAMES[id] || id);
      // Detailed star labels hidden to prevent crowding; α and β Cen remain visible
      label.setAttribute('visibility', 'hidden');
      g.appendChild(label);

      starsLayer.appendChild(g);
      starNodes[id] = { g, halo, core, label };
    });

    // Top Header HUD Bar (Short tracking status / target identity)
    // All displayed characters maintain 12px or larger for readable screen rendering
    const hudTop = document.createElement('div');
    hudTop.className = 'e36-hud-top';
    hudTop.style.cssText = `
      position: absolute;
      top: 8px;
      left: 12px;
      right: 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      pointer-events: none;
      z-index: 10;
      font-size: 12px;
      line-height: 1.2;
    `;
    hudTop.innerHTML = `
      <div style="display: flex; align-items: center; gap: 6px;">
        <span class="e36-tracking-led" style="width: 8px; height: 8px; border-radius: 50%; background: #38bdf8; box-shadow: 0 0 6px #38bdf8; flex-shrink: 0;"></span>
        <span class="e36-tracking-badge" style="font-size: 12px; font-weight: 600; color: #38bdf8; font-family: monospace;">
          ポスター重畳
        </span>
      </div>
      <div class="e36-target-title" style="font-size: 12px; font-weight: 600; color: #e2e8f0; font-family: monospace;">
        Proxima Centauri · Proxima b
      </div>
    `;
    container.appendChild(hudTop);

    // Bottom HUD Status Bar (Short status & progress readout only)
    const hudBottom = document.createElement('div');
    hudBottom.className = 'e36-hud-bottom';
    hudBottom.style.cssText = `
      position: absolute;
      bottom: 8px;
      left: 12px;
      right: 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      pointer-events: none;
      z-index: 10;
      font-size: 12px;
      line-height: 1.2;
    `;
    hudBottom.innerHTML = `
      <div class="e36-seq-status" style="font-size: 12px; font-weight: 600; color: #e2e8f0; font-family: monospace;">
        待機中
      </div>
      <div class="e36-time-readout" style="font-size: 12px; font-weight: 600; color: #38bdf8; font-family: monospace; text-align: right;">
        STANDBY
      </div>
    `;
    container.appendChild(hudBottom);

    host.appendChild(container);

    instance.container = container;
    instance.svg = svg;
    instance.elements = {
      posterGroup: svg.querySelector('.e36-poster-group'),
      posterTitle: svg.querySelector('.e36-poster-title'),
      hudFrame: svg.querySelector('.e36-hud-celestial-frame'),
      waveLayer: svg.querySelector('.e36-wave-layer'),
      edgesLayer,
      edgeElements,
      starsLayer,
      starNodes,
      targetLayer: svg.querySelector('.e36-target-layer'),
      targetReticle: svg.querySelector('.e36-target-reticle'),
      trackingLed: container.querySelector('.e36-tracking-led'),
      trackingBadge: container.querySelector('.e36-tracking-badge'),
      targetTitle: container.querySelector('.e36-target-title'),
      seqStatus: container.querySelector('.e36-seq-status'),
      timeReadout: container.querySelector('.e36-time-readout')
    };
  }

  // --- Dynamic Frame Rendering based purely on timeMs, fixture, reducedMotion ---
  const { elements } = instance;

  // Compute effective timeMs per fixture rules
  // Reduced Motion preserves the logical snapshot of each fixture rather than jumping to durationMs
  let t = Math.min(durationMs, Math.max(0, Number(timeMs) || 0));
  if (fixture === 'late-rejoin') t = Math.min(durationMs, 5000 + t);
  if (fixture === 'completed') t = durationMs;
  if (fixture === 'prepared') t = 1000;
  if (fixture === 'reserved') t = 1500;

  // ViewBox maintains 4:3 fit (800 x 600) for all screen sizes, preserving projection extent
  instance.svg.setAttribute('viewBox', '0 0 800 600');

  // Compute adaptive SVG font-size to guarantee >= 12px real screen reading legibility
  // 332px host width -> 12 * (800 / 332) ≈ 29 SVG units
  const hostW = host.clientWidth || 332;
  const svgFontSize = Math.max(12, Math.round(12 * (800 / hostW)));

  // Evaluate tracking condition (tracked vs HUD continuous fallback)
  const trackInfo = evaluateTrackingState(fixture, t, reducedMotion);
  const trackWeight = trackInfo.weight;

  // Evaluate wave transmission dynamics
  const wave = calculateWaveDynamics(t, fixture, reducedMotion);

  // Settle progress for 8000 -> 9200ms arrival ring attenuation and shield stabilization
  // Guaranteed fallback if surface support has not yet populated wave.settleProgress
  const settleProgress = typeof wave.settleProgress === 'number'
    ? wave.settleProgress
    : (wave.completed ? 1.0 : (t >= 8000 ? Math.min(1.0, Math.max(0.0, (t - 8000) / 1200)) : 0.0));

  // 1. Update Tracking LED and Badges
  if (trackInfo.state === 'TRACKED') {
    elements.trackingLed.style.background = '#38bdf8';
    elements.trackingLed.style.boxShadow = '0 0 6px #38bdf8';
    elements.trackingBadge.style.color = '#38bdf8';
  } else if (trackInfo.state === 'DEGRADING' || trackInfo.state === 'REACQUIRING') {
    elements.trackingLed.style.background = '#f59e0b';
    elements.trackingLed.style.boxShadow = '0 0 6px #f59e0b';
    elements.trackingBadge.style.color = '#f59e0b';
  } else {
    // LOST or NOT_DETECTED -> Seamless HUD Fallback
    elements.trackingLed.style.background = '#0ea5e9';
    elements.trackingLed.style.boxShadow = '0 0 6px #0ea5e9';
    elements.trackingBadge.style.color = '#7dd3fc';
  }
  elements.trackingBadge.textContent = trackWeight === 1.0 ? '紙面重畳' : trackWeight === 0.0 ? 'HUD継続' : '切替中';

  // 2. Poster visibility vs HUD frame prominence
  elements.posterGroup.setAttribute('opacity', String(trackWeight));
  if (elements.posterTitle) elements.posterTitle.setAttribute('visibility', 'hidden');
  elements.hudFrame.setAttribute('opacity', String(0.15 + 0.85 * (1.0 - trackWeight)));

  // 3. Compute 17 stars coordinates smoothly blended between Poster & HUD
  const starCoords = {};
  for (const [id, [px, py]] of Object.entries(RAW_STARS)) {
    const pt = getBlendedPoint(px, py, trackWeight);
    starCoords[id] = pt;

    const node = elements.starNodes[id];
    if (node) {
      node.g.setAttribute('transform', `translate(${pt.x}, ${pt.y})`);
      const isAlpha = id === '71683';
      node.halo.setAttribute('opacity', isAlpha ? '0.85' : '0.55');
      // Update font size on visible stars (α Cen, β Cen)
      if (id === '71683' || id === '68702') {
        node.label.setAttribute('font-size', String(svgFontSize));
      }
    }
  }

  // 4. Update 16 Constellation Edges
  CONNECTIONS.forEach(([s1, s2], idx) => {
    const p1 = starCoords[s1];
    const p2 = starCoords[s2];
    const line = elements.edgeElements[idx];
    if (line && p1 && p2) {
      line.setAttribute('x1', p1.x);
      line.setAttribute('y1', p1.y);
      line.setAttribute('x2', p2.x);
      line.setAttribute('y2', p2.y);

      if (wave.emitting && !reducedMotion) {
        line.setAttribute('stroke-opacity', String(0.6 + 0.35 * Math.sin(wave.waveProgress * Math.PI)));
        line.setAttribute('stroke-width', '1.8');
      } else if (wave.completed) {
        line.setAttribute('stroke-opacity', '0.85');
        line.setAttribute('stroke-width', '1.6');
      } else {
        line.setAttribute('stroke-opacity', '0.65');
        line.setAttribute('stroke-width', '1.4');
      }
    }
  });

  // 5. Target System (Proxima Centauri & Proxima b)
  // Proxima Centauri coordinates
  const proximaPt = getBlendedPoint(PROXIMA_STAR.rawCoords[0], PROXIMA_STAR.rawCoords[1], trackWeight);

  // Proxima b: Fixed arrival point unified across all beam tips, rings, and shield
  const planetPt = getBlendedPoint(PROXIMA_B_RAW[0], PROXIMA_B_RAW[1], trackWeight);

  // Schematic Proxima b orbit ellipse around Proxima Centauri under identical homography
  const orbitAngleSteps = 48;
  const orbitRawDx = PROXIMA_B_RAW[0] - PROXIMA_STAR.rawCoords[0];
  const orbitRawDy = PROXIMA_B_RAW[1] - PROXIMA_STAR.rawCoords[1];
  const orbitSemiMajor = 0.016;
  const orbitSemiMinor = 0.009;
  const orbitPoints = Array.from({ length: orbitAngleSteps + 1 }, (_, i) => {
    const angle = (i / orbitAngleSteps) * Math.PI * 2;
    const rawX = PROXIMA_STAR.rawCoords[0] + Math.cos(angle) * orbitSemiMajor;
    const rawY = PROXIMA_STAR.rawCoords[1] + Math.sin(angle) * orbitSemiMinor;
    return getBlendedPoint(rawX, rawY, trackWeight);
  });
  const orbitPath = orbitPoints.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') + 'Z';

  // Interference alpha on planet Proxima b: attenuated upon wave arrival (settleProgress)
  const baseInterference = wave.completed ? 0.0 : wave.targetInterferenceAlpha;
  const planetInterferenceAlpha = Math.max(0, baseInterference * (1.0 - settleProgress));

  // Shield alpha on planet Proxima b: stabilized firmly by settleProgress (8000-9200ms), perfectly static after 9200ms
  const shieldAlpha = Math.min(0.75, 0.75 * settleProgress);

  // Target HTML construction:
  // - Proxima Centauri: steady red core r=2.8, halo r=6, opacity=0.45 constant throughout (no greening, no extinction)
  // - Proxima b: independent anomalous red halo diminishing upon arrival; green shield stabilizing firmly
  let targetHtml = `
    <!-- Schematic Proxima b Orbit Ellipse (Homography-mapped) -->
    <path d="${orbitPath}" fill="none" stroke="#334155" stroke-width="0.8" stroke-dasharray="2 3"/>

    <!-- Proxima Centauri Host Star (Steady small red core r2.8, halo r6, opacity 0.45 throughout) -->
    <g transform="translate(${proximaPt.x}, ${proximaPt.y})">
      <circle r="6.0" fill="url(#e36ProximaGlow)" opacity="0.45"/>
      <circle r="2.8" fill="#f87171" stroke="#ef4444" stroke-width="1.0"/>
    </g>

    <!-- Planet Proxima b (Fixed Arrival Target) -->
    <g transform="translate(${planetPt.x}, ${planetPt.y})">
      ${shieldAlpha > 0.01 ? `
        <!-- Stabilized Shield after neutralization (Settles firmly by 9200ms, completely static) -->
        <circle r="10.0" fill="url(#e36StabilizedGlow)" opacity="${shieldAlpha}"/>
        <circle r="2.4" fill="#ffffff" stroke="#10b981" stroke-width="1.2"/>
      ` : `
        <!-- Active Anomalous Signal on Planet prior to neutralization -->
        ${planetInterferenceAlpha > 0.01 ? `
          <circle r="${8 + 3 * (1 - wave.waveProgress)}" fill="url(#e36ProximaGlow)" opacity="${planetInterferenceAlpha}"/>
        ` : ''}
        <circle r="2.4" fill="${wave.completed ? '#d1fae5' : '#fecaca'}" stroke="${wave.completed ? '#10b981' : '#ef4444'}" stroke-width="1.0"/>
      `}
    </g>
  `;
  elements.targetLayer.innerHTML = targetHtml;

  // 6. Stop Wave Transmission Wavefronts
  // Origin: Observer baseline at bottom-right of chart (0.10, -0.08)
  const originPt = getBlendedPoint(EARTH_ANCHOR_RAW[0], EARTH_ANCHOR_RAW[1], trackWeight);
  let waveHtml = `
    <!-- Baseline Observer Anchor Point (Small, non-distracting) -->
    <circle cx="${originPt.x}" cy="${originPt.y}" r="2.0" fill="#38bdf8" opacity="0.6"/>
  `;

  if (wave.emitting) {
    const dx = planetPt.x - originPt.x;
    const dy = planetPt.y - originPt.y;
    const totalDist = Math.hypot(dx, dy);

    // Current wavefront position along line to fixed planetPt
    const currDist = totalDist * wave.waveProgress;
    const frontRawX = EARTH_ANCHOR_RAW[0] + (PROXIMA_B_RAW[0] - EARTH_ANCHOR_RAW[0]) * wave.waveProgress;
    const frontRawY = EARTH_ANCHOR_RAW[1] + (PROXIMA_B_RAW[1] - EARTH_ANCHOR_RAW[1]) * wave.waveProgress;
    const frontPt = getBlendedPoint(frontRawX, frontRawY, trackWeight);
    const currX = frontPt.x;
    const currY = frontPt.y;

    // Concentric wave rings along transmission vector (mapped under identical homography)
    if (!reducedMotion) {
      wave.pulses.forEach(p => {
        const radius = 20 + p.progress * 40;
        const rawX = EARTH_ANCHOR_RAW[0] + (PROXIMA_B_RAW[0] - EARTH_ANCHOR_RAW[0]) * p.progress;
        const rawY = EARTH_ANCHOR_RAW[1] + (PROXIMA_B_RAW[1] - EARTH_ANCHOR_RAW[1]) * p.progress;
        const ring = Array.from({ length: 37 }, (_, i) => {
          const v = (i / 36) * Math.PI * 2;
          return getBlendedPoint(rawX + Math.cos(v) * (radius / 1550), rawY + Math.sin(v) * (radius / 1550), trackWeight);
        });
        const ringPath = ring.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ') + 'Z';

        waveHtml += `
          <path d="${ringPath}" fill="none" stroke="#38bdf8"
            stroke-width="${(2.0 * p.intensity).toFixed(1)}" stroke-opacity="${(0.8 * p.intensity).toFixed(2)}"/>
        `;
      });
    }

    // Core transmission beam trace to current wavefront tip
    waveHtml += `
      <line x1="${originPt.x}" y1="${originPt.y}" x2="${currX}" y2="${currY}"
        stroke="#67e8f9" stroke-width="2.2" stroke-linecap="round" stroke-opacity="0.8"/>
      <circle cx="${currX}" cy="${currY}" r="5" fill="#ffffff" stroke="#06b6d4" stroke-width="1.8"/>
    `;
  } else if (wave.completed || t >= 8000) {
    // Arrival and settled stabilization phase (8000 -> 9200ms attenuation, 12000/+10000 complete calm)
    const arrivalRingAlpha = Math.max(0, 1.0 - settleProgress);
    if (arrivalRingAlpha > 0.01 && !reducedMotion) {
      const ringRadius = 16 + settleProgress * 24;
      const arrivalRing = Array.from({ length: 37 }, (_, i) => {
        const v = (i / 36) * Math.PI * 2;
        return getBlendedPoint(PROXIMA_B_RAW[0] + Math.cos(v) * (ringRadius / 1550), PROXIMA_B_RAW[1] + Math.sin(v) * (ringRadius / 1550), trackWeight);
      });
      const arrivalPath = arrivalRing.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ') + 'Z';
      waveHtml += `
        <path d="${arrivalPath}" fill="none" stroke="#10b981"
          stroke-width="1.8" stroke-opacity="${(0.7 * arrivalRingAlpha).toFixed(2)}"/>
      `;
    }

    // Settled transmission vector preserved quietly (no infinite pulsations)
    waveHtml += `
      <line x1="${originPt.x}" y1="${originPt.y}" x2="${planetPt.x}" y2="${planetPt.y}"
        stroke="#10b981" stroke-width="1.0" stroke-opacity="0.3" stroke-dasharray="3 4"/>
    `;
  }
  elements.waveLayer.innerHTML = waveHtml;

  // 7. Reticle over target (subtle guidance, no screen crowding)
  let reticleHtml = `
    <g transform="translate(${planetPt.x}, ${planetPt.y})" stroke="${settleProgress > 0.5 ? '#10b981' : '#38bdf8'}" stroke-width="0.8" opacity="0.5">
      <circle r="14" fill="none" stroke-dasharray="2 3"/>
      <line x1="-18" y1="0" x2="-11" y2="0"/>
      <line x1="11" y1="0" x2="18" y2="0"/>
      <line x1="0" y1="-18" x2="0" y2="-11"/>
      <line x1="0" y1="11" x2="0" y2="18"/>
    </g>
  `;
  elements.targetReticle.innerHTML = reticleHtml;

  // Keep the lower-left target and print corner clear; one short status is sufficient.
  instance.container.querySelector('.e36-hud-bottom').style.justifyContent = 'flex-end';
  elements.timeReadout.style.display = 'none';

  // 8. Update Short HUD Status and Readouts (Guaranteed >= 12px legibility, concise)
  if (wave.completed || settleProgress >= 1.0) {
    elements.seqStatus.textContent = '停止波到達 · 安定';
    elements.seqStatus.style.color = '#10b981';
    elements.timeReadout.textContent = 'STABILIZED';
    elements.timeReadout.style.color = '#10b981';
  } else if (wave.emitting) {
    elements.seqStatus.textContent = `停止波送信中 · ${Math.round(wave.waveProgress * 100)}%`;
    elements.seqStatus.style.color = '#38bdf8';
    elements.timeReadout.textContent = `T+${(t / 1000).toFixed(2)}s`;
    elements.timeReadout.style.color = '#38bdf8';
  } else {
    // Standby / Arming phase (Phase 0, prepared, reserved)
    elements.seqStatus.textContent = '待機中 (準備完了)';
    elements.seqStatus.style.color = '#94a3b8';
    elements.timeReadout.textContent = 'STANDBY';
    elements.timeReadout.style.color = '#94a3b8';
  }
}

/**
 * Dispose function: cleans up all references, listeners, and DOM elements
 */
export function dispose(host) {
  if (!host) return;
  const instance = instances.get(host);
  if (instance) {
    instances.delete(host);
  }
  host.innerHTML = '';
}
