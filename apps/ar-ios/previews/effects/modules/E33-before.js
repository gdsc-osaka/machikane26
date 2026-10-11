/**
 * sites/effects-preview/dist/modules/E33-before.js
 * E33: 参加者タップエネルギー充填 (改善前・比較版)
 *
 * 改善前の問題点 (E33-v1で解消):
 * 1. 「全体待機」と「手元の反応」の混同 (「全体同期待ち 3/4 人」のような表示で誤解を生む)
 * 2. ボタン連打時に内部状態が壊れる、あるいは連打で毎フレームDOMがリセットされる
 * 3. 視覚的フィードバックが薄く、自分が何を充填したのか手応えが伝わらない
 * 4. Staff操作による全体開始とローカル準備完了の区別が曖昧
 */

export const durationMs = 6000;
export const loopHoldMs = 2000;
export const fixtures = ['idle', 'tap-once', 'repeated-tap'];

export function render(host, { timeMs = 0, fixture = 'idle', seed = 1, manual = false, onAction, reducedMotion = false }) {
  let root = host.querySelector('.e33-before-root');
  if (!root) {
    host.innerHTML = '';
    root = document.createElement('div');
    root.className = 'e33-before-root';
    root.style.cssText = 'position:relative;width:100%;height:100%;background:#0a0e17;color:#94a3b8;font-family:monospace;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;';
    host.appendChild(root);
  }

  // 改善前: 誤解を生みやすい全体待機風表示
  const progress = Math.min(1, Math.max(0, timeMs / durationMs));
  const pct = Math.floor(progress * 100);

  root.innerHTML = `
    <div style="border:1px solid #334155;background:#0f172a;padding:16px;border-radius:8px;width:90%;max-width:320px;text-align:center;">
      <div style="font-size:0.75rem;color:#ef4444;margin-bottom:8px;">【旧設計/改善前】全体同期待機中...</div>
      <div style="font-size:0.85rem;color:#e2e8f0;margin-bottom:6px;">停止波送信準備 (待機 2/4 人)</div>
      <div style="background:#1e293b;height:12px;border-radius:6px;overflow:hidden;margin-bottom:12px;">
        <div style="background:#3b82f6;width:${pct}%;height:100%;transition:none;"></div>
      </div>
      <div style="font-size:0.7rem;color:#64748b;margin-bottom:12px;">タップで参加 (連打可能・フィードバック弱)</div>
      <button style="background:#1e293b;color:#94a3b8;border:1px solid #475569;padding:8px 16px;border-radius:4px;cursor:pointer;width:100%;">
        ENERGY CHARGE (${pct}%)
      </button>
      <div style="font-size:0.65rem;color:#eab308;margin-top:10px;">
        ※ 問題点: 全員押下待ちに見える / 通信が存在するように錯覚する
      </div>
    </div>
  `;
}
