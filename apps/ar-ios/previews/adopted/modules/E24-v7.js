// dist/modules/E24-v7.js
// E24-v7: PURPLE 星座強調(混色突破)
// 本実装はブラウザプロトタイプ (BROWSER_PROTOTYPE) であり、本番 RealityKit CustomMaterial / Bloom は未検証 (NOT_IMPLEMENTED / NOT_TESTED)

import { createSurface } from '/modules/E24-surface-v7.js';

// 仕様に準拠した定数 export
export const fixtures = [
  'purple-breakthrough',
  'blue-reference',
  'none',
  'duplicate',
  'late-rejoin'
];

export const durationMs = 6000;
export const loopHoldMs = 2000;

// マウント状態を保持するWeakMap (hostRoot -> instance)
const mountInstances = new WeakMap();

const FRAMING = {
  scale: 2.15,
  center: [0.5, 0.51]
};

const BG_COLOR = '#040910';

// E04に準拠した正規青菱形最小glyph
const BLUE_GLYPH_SVG = '<svg viewBox="0 0 16 16" style="width:11px;height:11px;vertical-align:-1px;margin-right:5px;display:inline-block;fill:currentColor;"><path d="M8 1.5 14.5 8 8 14.5 1.5 8Z"/></svg>';

/**
 * hostRootに対する初期化（同期mount、WeakMapで各host独立保持、自律RAF/timerなし）
 */
function ensureMounted(hostRoot) {
  let instance = mountInstances.get(hostRoot);
  if (instance) return instance;

  hostRoot.style.position = 'relative';
  hostRoot.style.background = BG_COLOR;
  hostRoot.style.overflow = 'hidden';

  // 別jobが提供するcreateSurfaceによりcanvasを生成
  // 戻り値契約: { canvas, draw({framing, timeMs, mode}), dispose() }
  let surface = null;
  try {
    surface = createSurface(hostRoot);
  } catch (err) {
    throw err;
  }

  // HUD: 底部観測継続箱は撤去。上端最小12px以上、無枠・無背景ラベルのみ。
  // 濃い箱/枠/大文字成功宣言/天体名/座標/停止波は配置しない。
  const hud = document.createElement('div');
  hud.className = 'e24-hud';
  hud.style.position = 'absolute';
  hud.style.top = '0';
  hud.style.left = '0';
  hud.style.right = '0';
  hud.style.pointerEvents = 'none';
  hud.style.boxSizing = 'border-box';
  hud.style.padding = '10px 14px';
  hud.style.display = 'flex';
  hud.style.justifyContent = 'space-between';
  hud.style.alignItems = 'center';
  hud.style.fontFamily = 'monospace, sans-serif';
  hud.style.fontSize = '12px';
  hud.style.color = '#c6d4ff';
  hud.style.background = 'transparent';
  hud.style.border = 'none';

  const lblMode = document.createElement('div');
  lblMode.className = 'e24-lbl-mode';
  lblMode.style.fontSize = '12px';
  lblMode.style.letterSpacing = '0.08em';
  lblMode.style.background = 'transparent';
  lblMode.style.border = 'none';
  lblMode.style.padding = '0';
  lblMode.style.margin = '0';
  lblMode.style.color = '#a5b4fc';
  lblMode.textContent = 'FILTER PURPLE';

  const lblStatus = document.createElement('div');
  lblStatus.className = 'e24-lbl-status';
  lblStatus.style.fontSize = '12px';
  lblStatus.style.letterSpacing = '0.08em';
  lblStatus.style.background = 'transparent';
  lblStatus.style.border = 'none';
  lblStatus.style.padding = '0';
  lblStatus.style.margin = '0';
  lblStatus.style.color = '#e0caff';
  lblStatus.textContent = '共鳴増幅';

  hud.appendChild(lblMode);
  hud.appendChild(lblStatus);
  hostRoot.appendChild(hud);

  instance = {
    surface,
    hud,
    lblMode,
    lblStatus,
    disposed: false
  };

  mountInstances.set(hostRoot, instance);
  return instance;
}

/**
 * 親時間駆動のメイン描画関数 (自律RAF/timerなし、親からの呼び出しに同期更新)
 */
export function render(hostRoot, state = {}) {
  const {
    timeMs = 0,
    fixture = 'purple-breakthrough',
    seed = 1,
    manual = false,
    onAction = null,
    reducedMotion = false
  } = state;

  const inst = ensureMounted(hostRoot);
  if (!inst || inst.disposed || !inst.surface) return;

  // タイムライン計算（0..6000msにクランプ、逆seek完全可能、6000ms超過は静止終点クランプ）
  const rawTime = Math.max(0, Math.min(durationMs, Number(timeMs) || 0));
  let surfaceTimeMs = rawTime;

  if (reducedMotion) {
    // Reduced Motionは安定終点 (6000ms)
    surfaceTimeMs = 6000;
  } else if (fixture === 'duplicate') {
    // duplicateは再点火しない安定終点（重複が新イベントになる機構を追加しない）
    surfaceTimeMs = 6000;
  } else if (fixture === 'late-rejoin') {
    // late-rejoinはmax(4000, time)で連続復元
    surfaceTimeMs = Math.max(4000, rawTime);
  } else {
    // 通常 (purple-breakthrough, blue-reference, none): 逆seek可能
    surfaceTimeMs = rawTime;
  }

  // モード判定とHUDラベル更新（状態ごとに灰/正規青[0,.88,1]淡青/淡紫へ色連動、短い基準表示、最小glyph）
  let mode = 'purple';
  if (fixture === 'none') {
    mode = 'none';
    inst.lblMode.textContent = 'FILTER NONE';
    inst.lblStatus.textContent = '未点灯';
    inst.lblMode.style.color = '#94a3b8'; // 灰
    inst.lblStatus.style.color = '#94a3b8';
  } else if (fixture === 'blue-reference') {
    mode = 'blue';
    inst.lblMode.innerHTML = `${BLUE_GLYPH_SVG}FILTER BLUE`;
    inst.lblStatus.textContent = '基準'; // 短い基準表示（技術用語「正規菱形」を除去）
    inst.lblMode.style.color = '#80e5ff'; // 正規青 [0, .88, 1] に整合した淡青
    inst.lblStatus.style.color = '#80e5ff';
  } else {
    mode = 'purple';
    inst.lblMode.textContent = 'FILTER PURPLE'; // PURPLE既存文字維持
    inst.lblStatus.textContent = '共鳴増幅';
    inst.lblMode.style.color = '#c4b5fd'; // 淡紫
    inst.lblStatus.style.color = '#e0caff';
  }

  // hostデータセット同期
  hostRoot.dataset.timeMs = String(surfaceTimeMs);
  hostRoot.dataset.fixture = fixture;
  hostRoot.dataset.reducedMotion = String(reducedMotion);

  // surface描画呼び出し
  // 0-1200mix -> 1200-3400graph propagation -> 3400-4600settle -> 4600-6000静止read
  inst.surface.draw({
    framing: FRAMING,
    timeMs: surfaceTimeMs,
    mode
  });
}

/**
 * リソース破棄
 */
export function dispose(hostRoot) {
  const inst = mountInstances.get(hostRoot);
  if (!inst) return;

  inst.disposed = true;

  if (inst.surface && typeof inst.surface.dispose === 'function') {
    inst.surface.dispose();
  }

  if (inst.hud && inst.hud.parentNode) {
    inst.hud.parentNode.removeChild(inst.hud);
  }

  mountInstances.delete(hostRoot);
}
