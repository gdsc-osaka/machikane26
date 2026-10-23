/**
 * E09-before.js
 * 改善前（初期比較用）プレビューモジュール
 *
 * 意図的な問題点（改善前）:
 * - 色（赤・青）だけに依存し、輪郭や記号、明確なラベルがない
 * - 文字サイズが小さく、等倍表示や狭い画面で読みにくい
 * - 状態遷移が唐突または均速で終点が不明瞭
 * - 操作のガイダンスがなく、誤操作や追跡喪失時に何をしてよいか分からない
 * - 汎用スピナーによる演出表現
 */

export const durationMs = 6000;
export const loopHoldMs = 2000;
export const fixtures = ['unrecognized', 'recognized', 'applied', 'tracking-lost', 'wrong-operation'];

export function render(host, { timeMs = 0, fixture = 'unrecognized', seed = 1, manual = false, onAction, reducedMotion = false }) {
  let root = host.querySelector('.e09-before-container');
  if (!root) {
    host.innerHTML = `
      <div class="e09-before-container" style="position:relative;width:100%;height:100%;aspect-ratio:4/3;background:#05070d;color:#8899aa;font-family:monospace;overflow:hidden;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;">
        <div class="e09-b-badge" style="position:absolute;top:8px;left:8px;font-size:10px;padding:2px 6px;background:#111827;border:1px solid #374151;color:#6b7280;border-radius:3px;">
          E09 BEFORE (改善前版)
        </div>
        <div class="e09-b-spinner" style="width:36px;height:36px;border:3px solid #1e293b;border-top-color:#38bdf8;border-radius:50%;margin-bottom:12px;"></div>
        <div class="e09-b-color-box" style="width:50px;height:50px;background:#3b82f6;border-radius:4px;margin-bottom:10px;"></div>
        <div class="e09-b-label" style="font-size:11px;color:#94a3b8;letter-spacing:0.5px;">INITIALIZING</div>
        <div class="e09-b-sub" style="font-size:9px;color:#475569;margin-top:4px;">STATUS: WAITING</div>
        <div class="e09-b-btn-wrap" style="margin-top:14px;">
          <button class="e09-b-btn" style="background:#1e293b;color:#64748b;border:1px solid #334155;border-radius:4px;padding:4px 10px;font-size:10px;cursor:pointer;">APPLY</button>
        </div>
      </div>
    `;
    root = host.querySelector('.e09-before-container');
    const btn = root.querySelector('.e09-b-btn');
    btn.addEventListener('click', () => {
      if (root._lastState && root._lastState.fixture === 'recognized') {
        if (root._lastOnAction) root._lastOnAction('apply', { version: 'before' });
      }
    });
  }

  root._lastState = { timeMs, fixture, seed };
  root._lastOnAction = onAction;

  const spinner = root.querySelector('.e09-b-spinner');
  const colorBox = root.querySelector('.e09-b-color-box');
  const label = root.querySelector('.e09-b-label');
  const sub = root.querySelector('.e09-b-sub');
  const btn = root.querySelector('.e09-b-btn');

  // 汎用スピナー回転（deterministic: timeMsによる回転角度算出）
  const deg = Math.floor((timeMs / 1000) * 360) % 360;
  spinner.style.transform = `rotate(${deg}deg)`;

  // fixture別表示（問題点: 色依存、記号なし、説明不足）
  if (fixture === 'unrecognized') {
    spinner.style.display = 'block';
    colorBox.style.display = 'none';
    label.textContent = 'SEARCHING TARGET';
    label.style.color = '#64748b';
    sub.textContent = 'NO MARKER';
    btn.style.opacity = '0.3';
    btn.style.pointerEvents = 'none';
  } else if (fixture === 'recognized') {
    // タイムラインによる唐突な変化
    const isReady = timeMs >= 1000;
    spinner.style.display = isReady ? 'none' : 'block';
    colorBox.style.display = isReady ? 'block' : 'none';
    colorBox.style.background = '#2563eb'; // 単なる青色四角（形での区別なし）
    label.textContent = isReady ? 'BLUE' : 'DETECTING...';
    label.style.color = isReady ? '#3b82f6' : '#64748b';
    sub.textContent = isReady ? 'READY' : 'SCANNING';
    btn.style.opacity = isReady ? '1' : '0.3';
    btn.style.pointerEvents = isReady ? 'auto' : 'none';
  } else if (fixture === 'applied') {
    spinner.style.display = 'none';
    colorBox.style.display = 'block';
    // 3.0sec(3000ms)で混色PURPLEに変わるが色の変化だけで説明なし
    const isPurple = timeMs >= 3000;
    colorBox.style.background = isPurple ? '#9333ea' : '#2563eb';
    label.textContent = isPurple ? 'COLOR CHANGED' : 'APPLIED';
    label.style.color = isPurple ? '#c084fc' : '#60a5fa';
    sub.textContent = isPurple ? 'NEW COLOR' : 'CURRENT';
    btn.style.opacity = '0.3';
    btn.style.pointerEvents = 'none';
  } else if (fixture === 'tracking-lost') {
    spinner.style.display = 'none';
    colorBox.style.display = 'none';
    label.textContent = 'LOST';
    label.style.color = '#ef4444';
    sub.textContent = 'ERROR 404';
    btn.style.opacity = '0.3';
    btn.style.pointerEvents = 'none';
  } else if (fixture === 'wrong-operation') {
    spinner.style.display = 'none';
    colorBox.style.display = 'block';
    colorBox.style.background = '#dc2626'; // 単なる赤
    label.textContent = 'INVALID';
    label.style.color = '#f87171';
    sub.textContent = 'FAILED';
    btn.style.opacity = '0.3';
    btn.style.pointerEvents = 'none';
  }
}
