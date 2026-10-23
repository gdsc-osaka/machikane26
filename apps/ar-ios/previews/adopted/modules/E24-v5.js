// notebook-browser/E24/E24-v5.js
// E24-v5: PURPLE 共鳴増幅 (ケンタウルス座 17星・16接続辺 表面UVグラフパルス＆紫発光)
// 本実装はブラウザプロトタイプ (BROWSER_PROTOTYPE) であり、本番 RealityKit CustomMaterial / Bloom は未検証 (NOT_IMPLEMENTED / NOT_TESTED)

import {
  pattern,
  stars,
  sourceCamera,
  createSubstance,
  projectStars,
  framedMatrix,
  pulseGraph
} from '/modules/black-bismuth-resonance.js';

// 仕様に準拠した定数 export
export const fixtures = [
  'purple-breakthrough',
  'blue-reference',
  'none',
  'duplicate',
  'late-rejoin'
];

export const durationMs = 6000;
export const holdMs = 2000;
export const loopHoldMs = 2000;

// マウント状態を保持するWeakMap (hostRoot -> state / initPromise)
const mountInstances = new WeakMap();

const FRAMING = {
  scale: 2.15,
  center: [0.5, 0.51]
};

const DPR = 1.5;
const BG_COLOR = '#040910';

/**
 * hostRootに対する初期化（同期mount1回、Promise保持で連打防止）
 */
function ensureMounted(hostRoot) {
  let instance = mountInstances.get(hostRoot);
  if (instance) return instance;

  hostRoot.style.position = 'relative';
  hostRoot.style.background = BG_COLOR;
  hostRoot.style.overflow = 'hidden';

  // 2Dオーバーレイ (星の微細blur halo描画用)
  const overlay = document.createElement('canvas');
  overlay.className = 'e24-overlay';
  overlay.style.position = 'absolute';
  overlay.style.inset = '0';
  overlay.style.width = '100%';
  overlay.style.height = '100%';
  overlay.style.pointerEvents = 'none';

  // HUDコンテナ (上端2ラベル、下端1ラベルのみ。LOCKED/成功は一切出さない)
  const hud = document.createElement('div');
  hud.className = 'e24-hud';
  hud.style.position = 'absolute';
  hud.style.inset = '0';
  hud.style.pointerEvents = 'none';
  hud.style.boxSizing = 'border-box';
  hud.style.padding = '16px';
  hud.style.display = 'flex';
  hud.style.flexDirection = 'column';
  hud.style.justifyContent = 'space-between';
  hud.style.fontFamily = 'monospace, sans-serif';
  hud.style.color = '#c6d4ff';

  const topHud = document.createElement('div');
  topHud.style.display = 'flex';
  topHud.style.justifyContent = 'space-between';
  topHud.style.alignItems = 'center';

  const label1 = document.createElement('div');
  label1.className = 'e24-lbl-mode';
  label1.style.fontSize = '12px';
  label1.style.letterSpacing = '0.08em';
  label1.style.padding = '4px 8px';
  label1.style.background = 'rgba(6, 14, 28, 0.75)';
  label1.style.border = '1px solid rgba(138, 92, 246, 0.4)';
  label1.style.borderRadius = '3px';
  label1.textContent = 'FILTER PURPLE';

  const label2 = document.createElement('div');
  label2.className = 'e24-lbl-status';
  label2.style.fontSize = '12px';
  label2.style.letterSpacing = '0.08em';
  label2.style.padding = '4px 8px';
  label2.style.background = 'rgba(6, 14, 28, 0.75)';
  label2.style.border = '1px solid rgba(138, 92, 246, 0.3)';
  label2.style.borderRadius = '3px';
  label2.style.color = '#e0caff';
  label2.textContent = '共鳴増幅';

  topHud.appendChild(label1);
  topHud.appendChild(label2);

  const btmHud = document.createElement('div');
  btmHud.style.display = 'flex';
  btmHud.style.justifyContent = 'center';

  const labelBottom = document.createElement('div');
  labelBottom.className = 'e24-lbl-action';
  labelBottom.style.fontSize = '12px';
  labelBottom.style.letterSpacing = '0.1em';
  labelBottom.style.padding = '6px 14px';
  labelBottom.style.background = 'rgba(6, 14, 28, 0.8)';
  labelBottom.style.border = '1px solid rgba(138, 92, 246, 0.35)';
  labelBottom.style.borderRadius = '4px';
  labelBottom.style.color = '#a5b4fc';
  labelBottom.textContent = '観測継続';

  btmHud.appendChild(labelBottom);

  hud.appendChild(topHud);
  hud.appendChild(btmHud);

  // substance-renderer-pulse-v1.js の createSubstance(host) は同期関数で内部で canvas を作って host に append
  // 戻り値: { canvas, draw({framing, tint, emission, sweep, pulseDistance, pulseStrength}), dispose }
  let substance = null;
  try {
    substance = createSubstance(hostRoot);
    // 描画順序を保つため overlay と hud を substance の canvas の後に配置
    hostRoot.appendChild(overlay);
    hostRoot.appendChild(hud);
  } catch (err) {
    throw err; // Required mesh failure must reach controller error/retry UI
  }

  instance = {
    substance,
    overlay,
    overlayCtx: overlay.getContext('2d'),
    hud,
    label1,
    label2,
    labelBottom,
    disposed: false
  };

  mountInstances.set(hostRoot, instance);
  return instance;
}

/**
 * 2D星オーバーレイ描画
 * projectStars(framing) は各星IDに対して 0〜1 の正規化座標 {x, y} を返す
 * 白丸や巨大マークは禁止。近接nu/mu星 (67464, 67472) は距離数pxで独立識別可能に。
 */
function drawOverlayStars(ctx, width, height, starProjNorm, pulseEnergy, isPurple, isRM) {
  ctx.clearRect(0, 0, width, height);
  if (isRM || pulseEnergy <= 0.01) return;

  // 主星トップ3 (明るい星のみ、微細なblur halo)
  // ケンタウルス座 Alpha (71683), Beta (68702), Theta (68933/66657)
  const keyStars = ['71683', '68702', '66657'];

  ctx.save();
  ctx.filter = 'blur(2px)';
  for (const id of keyStars) {
    const ptNorm = starProjNorm[id];
    if (!ptNorm) continue;
    const px = ptNorm.x * width;
    const py = ptNorm.y * height;

    const haloRadius = (4 + pulseEnergy * 4) * (width / 400); // 画面サイズに応じたスケール
    const grad = ctx.createRadialGradient(px, py, 0, px, py, haloRadius);
    if (isPurple) {
      grad.addColorStop(0, `rgba(180, 120, 255, ${0.4 * pulseEnergy})`);
      grad.addColorStop(0.5, `rgba(147, 51, 234, ${0.15 * pulseEnergy})`);
      grad.addColorStop(1, 'rgba(147, 51, 234, 0)');
    } else {
      grad.addColorStop(0, `rgba(96, 165, 250, ${0.35 * pulseEnergy})`);
      grad.addColorStop(0.5, `rgba(37, 99, 235, ${0.12 * pulseEnergy})`);
      grad.addColorStop(1, 'rgba(37, 99, 235, 0)');
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, haloRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.filter = 'none';
  // 近接 nu (67464) と mu (67472) の微細点 (重なり・巨大丸防止)
  const nuNorm = starProjNorm['67464'];
  const muNorm = starProjNorm['67472'];
  if (nuNorm && muNorm) {
    const nux = nuNorm.x * width;
    const nuy = nuNorm.y * height;
    const mux = muNorm.x * width;
    const muy = muNorm.y * height;

    ctx.fillStyle = isPurple ? 'rgba(216, 180, 254, 0.75)' : 'rgba(191, 219, 254, 0.65)';
    ctx.beginPath();
    ctx.arc(nux, nuy, 1.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(mux, muy, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * 親時間駆動のメイン描画関数 (noRAF / 親から渡された時間で同期更新)
 */
export function render(hostRoot, state = {}) {
  const {
    timeMs = 0,
    fixture = 'purple-breakthrough',
    reducedMotion = false,
  } = state;

  const inst = ensureMounted(hostRoot);
  if (!inst || inst.disposed || !inst.substance) return;

  const rect = hostRoot.getBoundingClientRect();
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);

  // overlay解像度設定
  const targetW = Math.round(width * DPR);
  const targetH = Math.round(height * DPR);
  if (inst.overlay.width !== targetW || inst.overlay.height !== targetH) {
    inst.overlay.width = targetW;
    inst.overlay.height = targetH;
  }

  // タイムライン計算
  const time = Math.max(0, Math.min(durationMs, Number(timeMs) || 0));
  let effectiveTime = time;
  hostRoot.dataset.timeMs = String(time);
  hostRoot.dataset.fixture = fixture;
  hostRoot.dataset.reducedMotion = String(reducedMotion);

  if (fixture === 'late-rejoin') {
    effectiveTime = Math.max(4000, time % (durationMs + holdMs));
  } else {
    effectiveTime = time % (durationMs + holdMs);
  }

  const isNone = (fixture === 'none');
  const isBlueRef = (fixture === 'blue-reference');
  const isPurple = !isNone && !isBlueRef;

  let emission = 0.0;
  let sweep = 0.0;
  let pulseEnergy = 0.0;
  let tint = [0.0, 0.0, 0.0];
  let pulseDistance = -1.0;
  let pulseStrength = 0.0;

  if (isNone) {
    emission = 0.0;
    sweep = 0.0;
    pulseEnergy = 0.0;
    tint = [0.0, 0.0, 0.0];
    pulseDistance = -1.0;
    pulseStrength = 0.0;
    inst.label1.textContent = 'FILTER NONE';
    inst.label2.textContent = '非共鳴';
    inst.labelBottom.textContent = '観測待機';
  } else if (isBlueRef) {
    emission = 0.45;
    sweep = 1.0;
    pulseEnergy = 0.2;
    tint = [0.2, 0.5, 1.0];
    pulseDistance = -1.0;
    pulseStrength = 0.0;
    inst.label1.textContent = 'FILTER BLUE';
    inst.label2.textContent = '基準波長';
    inst.labelBottom.textContent = '観測継続';
  } else {
    inst.label1.textContent = 'FILTER PURPLE';
    inst.label2.textContent = '共鳴増幅';
    inst.labelBottom.textContent = '観測継続';

    if (reducedMotion) {
      emission = 1.15;
      sweep = 1.0;
      pulseEnergy = 0.0;
      tint = [0.65, 0.25, 0.95];
      pulseDistance = -1.0;
      pulseStrength = 0.0;
    } else {
      if (effectiveTime < 1500) {
        // 青から紫への導入 (0〜1500ms)
        const t = effectiveTime / 1500;
        emission = 0.4 + t * 0.3;
        sweep = 0.0;
        pulseEnergy = 0.2 + t * 0.2;
        tint = [0.25 + t * 0.3, 0.5 - t * 0.2, 0.95];
        pulseDistance = -1.0;
        pulseStrength = 0.0;
      } else if (effectiveTime < 3800) {
        // パルス走査と共鳴励起 (1500〜3800ms)
        const sweepT = (effectiveTime - 1500) / 2300;
        sweep = sweepT;
        const pulsePeak = Math.sin(sweepT * Math.PI);
        emission = 0.7 + pulsePeak * 0.7;
        pulseEnergy = 0.4 + pulsePeak * 0.6;
        tint = [0.55 + sweepT * 0.15, 0.3 - sweepT * 0.08, 0.95];

        // グラフ距離に沿う表面パルス
        const maxDist = (pulseGraph && typeof pulseGraph.maxDistance === 'number')
          ? pulseGraph.maxDistance
          : 0.3640544826848949;
        pulseDistance = maxDist * sweepT;
        pulseStrength = 2.2 * Math.sin(Math.PI * sweepT) ** 2;
      } else {
        // 最終静定: 強い紫の静かな発光 (3800ms〜)
        emission = 1.15;
        sweep = 1.0;
        pulseEnergy = 0.25;
        tint = [0.70, 0.22, 0.96];
        pulseDistance = -1.0;
        pulseStrength = 0.0;
      }
    }
  }

  // substance-renderer-pulse-v1.js の draw 呼び出し
  // substance.draw({ framing, tint, emission, sweep, pulseDistance, pulseStrength })
  inst.substance.draw({
    framing: FRAMING,
    tint,
    emission,
    sweep: -.25 + .5 * sweep,
    pulseDistance,
    pulseStrength
  });

  // projectStars は projectStars(framing) で呼び出し、正規化 {x, y} を返す
  const starProjNorm = projectStars(FRAMING);

  // 2Dオーバーレイ描画
  drawOverlayStars(
    inst.overlayCtx,
    inst.overlay.width,
    inst.overlay.height,
    starProjNorm,
    pulseEnergy,
    isPurple,
    reducedMotion
  );
}

/**
 * リソース破棄
 */
export function dispose(hostRoot) {
  const inst = mountInstances.get(hostRoot);
  if (!inst) return;

  inst.disposed = true;
  if (inst.substance && typeof inst.substance.dispose === 'function') {
    inst.substance.dispose();
  }

  if (inst.hud && inst.hud.parentNode) {
    inst.hud.parentNode.removeChild(inst.hud);
  }
  if (inst.overlay && inst.overlay.parentNode) {
    inst.overlay.parentNode.removeChild(inst.overlay);
  }

  mountInstances.delete(hostRoot);
}
