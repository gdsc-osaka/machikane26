/**
 * dist/modules/E35-v1.js
 * Effect E35: 星海図HUD展開 (Star Map HUD Expansion)
 *
 * Requirements & Specifications:
 * - HUDを主経路として、ポスターなしでも実17星16辺の星座同定から停止波、安定終点まで完結。
 * - 既存E26-v1.jsと共通の実17星16辺を再利用（相似変換のみで幾何合同性を厳密維持、別配置・乱数星図禁止）。
 * - 連続する視点遷移: ケンタウルス座全体 -> 恒星Proxima Centauri -> 軌道/惑星Proxima b同定 -> 停止波照射 -> 安定化。
 * - 最新プロトコル契約モデル:
 *     - FINAL_TRANSMISSION_STARTED: 準備（PREPARED）のみ、発射なし。
 *     - STOP_WAVE_EFFECT_STARTED: 未来の絶対時刻 startedAt / endsAt による待機(RESERVED)・途中復帰(late-rejoin)・終了保持(completed)。
 *     - 受信瞬間から再生しない。AR GAME_CLEARED不要。新座標は表示しない。
 * - 主役は1つ、390px幅（スマートフォン縦画面）でも日本語と天体名が明瞭に読める設計。
 * - Reduced Motion時は静的安定終点（SYSTEM STABILIZED）を表示。終点+10秒以上安定。
 * - 自律RAF/timer禁止、timeMsのみに従う純粋関数的レンダリング。
 * - WeakMapによるhostごとの完全独立とdispose(host)解放。
 */

import {
  RAW_STARS,
  LINE_CHAINS,
  STAR_NAMES,
  CONNECTIONS,
  ALPHA_CEN_POS,
  PROXIMA_POS,
  smoothstep,
  easeInOutCubic,
  transformPoint,
  drawHUDFrame,
  drawConstellation,
  drawProximaSystem,
  drawStopWave,
  drawHUDStatusCard
} from './E35-surface.js';

export const durationMs = 15000;
export const loopHoldMs = 2500;
export const fixtures = ['timeline', 'prepared', 'reserved', 'late-rejoin', 'completed', 'duplicate'];

// Per-host instance storage for DOM elements & canvas contexts
const instances = new WeakMap();

// Protocol Timing Model Constants (Within durationMs)
const T_PREPARE_END = 3000;      // 0 - 3000ms: Constellation to Proxima identification
const T_EVENT_STOPWAVE = 4500;    // Protocol message received
const T_STARTED_AT = 6000;        // Protocol absolute startedAt (Stop wave starts here)
const T_ENDS_AT = 12000;          // Protocol absolute endsAt (Stop wave completes here)

/**
 * Main render function satisfying the preview runner contract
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

  // Retrieve or initialize per-host instance
  let instance = instances.get(host);
  if (!instance) {
    host.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'e35-hud-container';
    container.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;background:#030712;user-select:none;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;';

    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;display:block;';
    container.appendChild(canvas);
    host.appendChild(container);

    instance = {
      container,
      canvas,
      ctx: canvas.getContext('2d'),
      width: 0,
      height: 0,
      dpr: 1
    };
    instances.set(host, instance);
  }

  const { canvas, ctx } = instance;
  const rect = host.getBoundingClientRect();
  const width = Math.floor(rect.width) || 390;
  const height = Math.floor(rect.height) || 600;
  const dpr = window.devicePixelRatio || 1;

  // Handle high-DPI canvas resizing
  if (instance.width !== width || instance.height !== height || instance.dpr !== dpr) {
    instance.width = width;
    instance.height = height;
    instance.dpr = dpr;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const isMobile = width < 500;

  // 1. Determine effective simulation time according to fixture & reducedMotion
  let t = Number(timeMs) || 0;

  if (reducedMotion) {
    // Reduced motion displays the settled completion state statically
    t = T_ENDS_AT + 1000;
  } else {
    switch (fixture) {
      case 'prepared':
        // Fixed at preparation phase (FINAL_TRANSMISSION_STARTED received, NO transmission)
        t = 2200;
        break;

      case 'reserved':
        // Fixed at reserved waiting phase (STOP_WAVE received, awaiting startedAt countdown)
        t = 5200;
        break;

      case 'late-rejoin':
        // Simulates late client rejoin right in the middle of active stop wave transmission
        // Loop locally between 7500ms and 11500ms
        t = Math.min(durationMs, 7500 + Math.max(0, t));
        break;

      case 'completed':
        // Fixed at settled stabilized end state
        t = T_ENDS_AT + 1500;
        break;

      case 'duplicate':
        // Test duplicate event arrivals: sequence continues monotonically without reset or double beam
        t = Math.min(durationMs, Math.max(0, t));
        break;

      case 'timeline':
      default:
        // Full sequence timeline
        if (t >= durationMs) {
          // Loop hold period: keep settled end state stable
          t = durationMs;
        }
        break;
    }
  }

  // 2. Compute Camera Motion & Viewport Interpolation
  // Transition seamlessly:
  // Phase 1 (0 -> 3000ms): Centaurus Overview -> Alpha Cen focus
  // Phase 2 (3000 -> 6000ms): Alpha Cen -> Proxima Centauri & Orbit focus
  // Phase 3 & 4 (6000ms+): Steady framing focused on Stop Wave beam from Station to Proxima b
  let camera = { cx: 0, cy: 0, zoom: 1.0 };

  const targetAlphaCen = { cx: ALPHA_CEN_POS[0], cy: ALPHA_CEN_POS[1], zoom: 2.2 };
  const targetProxima = { cx: PROXIMA_POS[0], cy: PROXIMA_POS[1], zoom: 3.4 };
  const targetFraming = {
    cx: (PROXIMA_POS[0] * 0.7),
    cy: (PROXIMA_POS[1] * 0.7),
    zoom: 2.6
  };

  if (t < T_PREPARE_END) {
    const p = easeInOutCubic(smoothstep(800, T_PREPARE_END, t));
    camera.cx = targetAlphaCen.cx * p;
    camera.cy = targetAlphaCen.cy * p;
    camera.zoom = 1.0 + (targetAlphaCen.zoom - 1.0) * p;
  } else if (t < T_STARTED_AT) {
    const p = easeInOutCubic(smoothstep(T_PREPARE_END, T_STARTED_AT, t));
    camera.cx = targetAlphaCen.cx + (targetProxima.cx - targetAlphaCen.cx) * p;
    camera.cy = targetAlphaCen.cy + (targetProxima.cy - targetAlphaCen.cy) * p;
    camera.zoom = targetAlphaCen.zoom + (targetProxima.zoom - targetAlphaCen.zoom) * p;
  } else {
    const p = easeInOutCubic(smoothstep(T_STARTED_AT, T_STARTED_AT + 1500, t));
    camera.cx = targetProxima.cx + (targetFraming.cx - targetProxima.cx) * p;
    camera.cy = targetProxima.cy + (targetFraming.cy - targetProxima.cy) * p;
    camera.zoom = targetProxima.zoom + (targetFraming.zoom - targetProxima.zoom) * p;
  }

  // Deep space background gradient
  const bgGrad = ctx.createRadialGradient(width * 0.5, height * 0.5, 20, width * 0.5, height * 0.5, Math.max(width, height));
  bgGrad.addColorStop(0, "#080e1e");
  bgGrad.addColorStop(0.7, "#030712");
  bgGrad.addColorStop(1, "#02040a");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // 3. Render Precision HUD Grid & Framing
  drawHUDFrame(ctx, width, height, isMobile);

  // 4. Render Constellation (17 Stars & 16 Edges - Strictly preserving geometry)
  const constLineAlpha = t >= T_STARTED_AT ? 0.35 : 0.75;
  const constStarAlpha = t >= T_STARTED_AT ? 0.55 : 0.95;
  drawConstellation(ctx, camera, width, height, {
    lineAlpha: constLineAlpha,
    starAlpha: constStarAlpha,
    showLabels: (t < 2500 || camera.zoom < 2.0),
    isMobile
  });

  // 5. Render Proxima Centauri System (Star & Planet Proxima b Orbit)
  const proximaProgress = smoothstep(1200, 4500, t);
  const isAcquired = (t >= 4000);
  const sysPositions = drawProximaSystem(ctx, camera, width, height, {
    phaseProgress: proximaProgress,
    orbitAlpha: 1.0,
    isTargetAcquired: isAcquired,
    isMobile,
    timeMs: t
  });

  // 6. Render Stop Wave Transmission
  // Protocol: No transmission before startedAt (T_STARTED_AT = 6000ms)
  let waveProgress = 0;
  let wavePhase = "preparing";

  if (t >= T_STARTED_AT && t < T_ENDS_AT) {
    waveProgress = (t - T_STARTED_AT) / (T_ENDS_AT - T_STARTED_AT);
    wavePhase = waveProgress > 0.7 ? "arrived" : "transmitting";
  } else if (t >= T_ENDS_AT) {
    waveProgress = 1.0;
    wavePhase = "stabilized";
  }

  // Base transmission origin (HUD station emitter at bottom-left corner)
  const origin = {
    x: width * (isMobile ? 0.15 : 0.2),
    y: height * (isMobile ? 0.8 : 0.75)
  };

  if (sysPositions && sysPositions.sPlanet && waveProgress > 0) {
    drawStopWave(ctx, origin, sysPositions.sPlanet, {
      progress: waveProgress,
      isMobile,
      phase: wavePhase,
      timeMs: t
    });
  }

  // 7. Determine Protocol & Astronomical Status Data for HUD Bottom Card
  let statusData = {
    protocolState: "PREPARED",
    subTitle: "ケンタウルス座 同定中",
    targetName: "Centaurus (17 Stars)",
    statusMessage: "星海図照準同期中",
    statusDetail: "停止波の開始を待機",
    isStabilized: false
  };

  if (t < T_PREPARE_END) {
    statusData = {
      protocolState: "PREPARED",
      subTitle: "ケンタウルス座 同定完了",
      targetName: "α Cen 系へ視点移行中",
      statusMessage: "発射準備完了（発射待機）",
      statusDetail: "照準を保持しています",
      isStabilized: false
    };
  } else if (t < T_STARTED_AT) {
    const countdownSec = Math.max(0, ((T_STARTED_AT - t) / 1000)).toFixed(1);
    statusData = {
      protocolState: "RESERVED",
      subTitle: "Proxima b 捕捉完了",
      targetName: "Proxima Centauri 系外惑星",
      statusMessage: `停止波 予約待機中 (T-${countdownSec}s)`,
      statusDetail: `照準を保持しています`,
      isStabilized: false
    };
  } else if (t < T_ENDS_AT) {
    const remainSec = Math.max(0, ((T_ENDS_AT - t) / 1000)).toFixed(1);
    const subPhaseText = waveProgress > 0.65 ? "到達・異常干渉中和中" : "光条伝播中";
    statusData = {
      protocolState: "TRANSMITTING",
      subTitle: "停止波 照射中",
      targetName: `Proxima b 照射ベクター (${subPhaseText})`,
      statusMessage: `停止波伝播中 (残り ${remainSec}s)`,
      statusDetail: `発信源へ伝播しています`,
      isStabilized: false
    };
  } else {
    statusData = {
      protocolState: "COMPLETED",
      subTitle: "停止波 照射完了",
      targetName: "Proxima b 正常化同定",
      statusMessage: "異常信号停止・システム安定",
      statusDetail: "SYSTEM STABILIZED",
      isStabilized: true
    };
  }

  // Draw Bottom Status Card
  drawHUDStatusCard(ctx, width, height, statusData, isMobile);
}

/**
 * Dispose and release all resources for a host
 */
export function dispose(host) {
  if (!host) return;
  const instance = instances.get(host);
  if (instance) {
    // Clear DOM inside host
    host.innerHTML = '';
    instances.delete(host);
  }
}
