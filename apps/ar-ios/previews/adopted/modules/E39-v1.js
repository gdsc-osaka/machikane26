// dist/modules/E39-v1.js
// E39: 惑星点滅の白色化・鎮静 (Sites プレビュー標準コンポーネント)
//
// 契約遵守事項:
// 1. render(host, { timeMs, fixture, seed, manual, onAction, reducedMotion })
// 2. durationMs, loopHoldMs, fixtures, dispose 契約完全適合
// 3. 自律RAF/timer完全禁止。入力timeMsのみで同期的に1フレームを描画
// 4. hostごとのWeakMapで状態とcanvasを完全カプセル化し、dispose(host)で即時解放
// 5. Reduced Motion時は安定終点を描画
// 6. 技術解説は製品画面内に出さず、reports/E39.md へ集約
// 7. 終点+10秒保持時も残留パルス皆無

import { drawE39Surface } from './E39-surface.js';

export const durationMs = 10000;
export const loopHoldMs = 2000;
export const fixtures = [
  'timeline-standard',
  'before-arrival',
  'wave-arrival-mid',
  'late-rejoin',
  'duplicate-event',
  'final-stabilized'
];

// hostごとのインスタンス管理 WeakMap (自律タイマーなし、メモリリークなし)
const instances = new WeakMap();

/**
 * E39 レンダリング関数
 * @param {HTMLElement} host 描画先DOMノード
 * @param {Object} params レンダリングパラメータ
 */
export function render(host, {
  timeMs = 0,
  fixture = 'timeline-standard',
  seed = 1,
  manual = false,
  onAction = null,
  reducedMotion = false
} = {}) {
  if (!host) return;

  let inst = instances.get(host);
  if (!inst) {
    // 新規Canvas作成
    const canvas = document.createElement('canvas');
    canvas.className = 'e39-preview-canvas';
    canvas.style.cssText = 'width:100%;height:100%;display:block;background:#030509;';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'E39 惑星点滅の白色化・鎮静 プレビュー');

    host.replaceChildren(canvas);
    const ctx = canvas.getContext('2d', { alpha: false });

    inst = {
      canvas,
      ctx,
      lastWidth: 0,
      lastHeight: 0,
      lastDpr: 0
    };
    instances.set(host, inst);
  }

  const { canvas, ctx } = inst;
  if (!canvas || !ctx) return;

  // ViewportサイズとDPRの同期
  const dpr = window.devicePixelRatio || 1;
  const rect = host.getBoundingClientRect();
  const displayW = Math.max(1, Math.floor(rect.width || host.clientWidth || 390));
  const displayH = Math.max(1, Math.floor(rect.height || host.clientHeight || 292)); // 4:3 default

  if (inst.lastWidth !== displayW || inst.lastHeight !== displayH || inst.lastDpr !== dpr) {
    canvas.width = Math.floor(displayW * dpr);
    canvas.height = Math.floor(displayH * dpr);
    inst.lastWidth = displayW;
    inst.lastHeight = displayH;
    inst.lastDpr = dpr;
  }

  // 描画実行 (自律タイマーなし、決定論的描画)
  drawE39Surface(ctx, {
    width: canvas.width,
    height: canvas.height,
    dpr,
    timeMs: Number(timeMs) || 0,
    fixture,
    seed: Number(seed) || 1,
    reducedMotion: Boolean(reducedMotion)
  });

  // デバッグ・検証属性設定
  host.dataset.effectId = 'E39';
  host.dataset.timeMs = String(timeMs);
  host.dataset.fixture = String(fixture);
  host.dataset.reducedMotion = String(Boolean(reducedMotion));
  host.dataset.version = 'E39-v1-20261018';
}

/**
 * リソース解放関数
 * @param {HTMLElement} host 対象DOMノード
 */
export function dispose(host) {
  if (!host) return;
  const inst = instances.get(host);
  if (inst) {
    if (inst.canvas && inst.canvas.parentNode === host) {
      host.removeChild(inst.canvas);
    }
    instances.delete(host);
  }
  // 属性クリーンアップ
  delete host.dataset.timeMs;
  delete host.dataset.fixture;
  delete host.dataset.reducedMotion;
  delete host.dataset.version;
}
