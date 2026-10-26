/**
 * E09-v1.js
 * 床・Filter認識UI (SwiftUI HUD認識状態のBrowser模型)
 *
 * 設計仕様:
 *   - viewport: 4/3 aspect-ratio (390px, 768px, 1365px レスポンシブ対応)
 *   - durationMs: 6000, loopHoldMs: 2000
 *   - fixtures: ['unrecognized', 'recognized', 'applied', 'mixed', 'tracking-lost', 'wrong-operation']
 *   - 契約: render(host, { timeMs, fixture, seed, manual, onAction, reducedMotion }), dispose(host)
 *   - 決定論的描画: 親からのtimeMsのみで描画。タイマー/RAF/CSS animation/transition不使用。
 *   - 画面構成:
 *       上部: 簡潔な日本語状態 + 次操作指示 (短文、文字孤立・溢れなし、最小12px以上)
 *       中央: 文字なしターゲットの空の観測空間 (不透明カード・全画面グリッド・OS絵文字・微小英語を排除)
 *       下部: 床・Filter状態バッジ + 独立した適用ボタン
 *   - 視覚的差異:
 *       tracking-lost: 下部床台形ガイド (視覚的差異の提示、実AR追跡主張なし)
 *       wrong-operation: 正立カード枠ガイド (視覚的差異の提示)
 *   - 色非依存:
 *       青: 菱形 (recognizedは中空・未適用、appliedはベタ塗り+微細ハッチング)
 *       紫: 六角形 (mixedは紫六角形+クロスハッチング)
 *       文字と形状を併用し、中心と下部で一貫化。光彩は抑制。
 *   - 適用ボタン動作:
 *       常時 '適用' ラベル。recognized(timeMs >= 1000)でのみ有効化。
 *       クリック時はonAction('apply', payload)を発火。自己完結のDONE変異は行わず親描画待ち。
 *   - スタイル正規化:
 *       毎render冒頭で全ボタン・指示文・バッジのインラインスタイルを正準デフォルトにリセット。
 *       Sol QAではfresh描画と遷移後描画のcanonical DOM/style値一致を確認。raw CSS宣言順の一致は未保証。
 */

export const durationMs = 6000;
export const loopHoldMs = 2000;
export const fixtures = ['unrecognized', 'recognized', 'applied', 'mixed', 'tracking-lost', 'wrong-operation'];

const hostMap = new WeakMap();

export function render(host, { timeMs = 0, fixture = 'unrecognized', seed = 1, manual = false, onAction, reducedMotion = false }) {
  let instance = hostMap.get(host);

  if (!instance) {
    host.innerHTML = `
      <div class="e09-stage" style="
        position: relative;
        width: 100%;
        height: 100%;
        aspect-ratio: 4/3;
        background: radial-gradient(circle at 50% 50%, #0d1929 0%, #060b14 100%);
        color: #e2e8f0;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'SF Pro Display', monospace, sans-serif;
        overflow: hidden;
        box-sizing: border-box;
        user-select: none;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: clamp(6px, 1.6cqi, 12px);
        container-type: inline-size;
      ">
        <style>
          .e09-stage * {
            box-sizing: border-box;
          }
          .e09-stage .e09-top-bar {
            position: relative; top: auto; width: auto; margin: 0; backdrop-filter: none; min-height: 45px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: rgba(10, 20, 35, 0.85);
            border: 1px solid rgba(56, 189, 248, 0.25);
            border-radius: 6px;
            padding: 4px clamp(6px, 1.6cqi, 10px);
            flex-shrink: 0;
            z-index: 10;
          }
          .e09-bottom-bar {
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: rgba(10, 20, 35, 0.85);
            border: 1px solid rgba(56, 189, 248, 0.25);
            border-radius: 6px;
            padding: 4px clamp(6px, 1.6cqi, 10px);
            gap: 6px;
            flex-shrink: 0;
            z-index: 10;
          }
          .e09-badge-slot {
            display: flex;
            align-items: center;
            gap: 5px;
            padding: 2px clamp(6px, 1.4cqi, 8px);
            border-radius: 4px;
            background: #0f172a;
            border: 1px solid #334155;
            font-size: 12px;
            white-space: nowrap;
          }
          .e09-apply-btn {
            background: #1e293b;
            color: #64748b;
            border: 1px solid #334155;
            border-radius: 4px;
            padding: 3px clamp(8px, 1.8cqi, 14px);
            font-size: 12px;
            font-weight: 700;
            cursor: pointer;
            white-space: nowrap;
          }
          .e09-apply-btn:disabled {
            cursor: not-allowed;
          }
        </style>

        <!-- 上部: 短い日本語状態 + 次操作指示 -->
        <header class="e09-top-bar">
          <div style="display:flex; flex-direction:column; gap:2px; min-width:0; overflow:hidden;">
            <div style="display:flex; align-items:center; gap:6px; font-size:13px; font-weight:700; white-space:nowrap;">
              <span class="e09-state-dot" style="display:inline-block; width:7px; height:7px; border-radius:50%; background:#38bdf8; flex-shrink:0;"></span>
              <span class="e09-state-text" style="color:#f8fafc;">探索中</span>
            </div>
            <div class="e09-instruction-text" style="display:block; font-size:12px; color:#94a3b8; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
              床マーカーを枠へ
            </div>
          </div>
          <div style="flex-shrink:0; margin-left:8px;">
            <span class="e09-time-readout" style="font-family:monospace; font-size:12px; color:#38bdf8;">0.00s</span>
          </div>
        </header>

        <!-- 中央: 文字なしターゲットの空の観測空間 -->
        <main class="e09-center-view" style="
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          flex: 1 1 auto;
          min-height: 0;
          overflow: hidden;
          z-index: 5;
        ">
          <div class="e09-target-container" style="
            position: relative;
            height: min(94%, 190px);
            aspect-ratio: 1;
            flex-shrink: 1;
          ">
            <svg class="e09-target-svg" viewBox="0 0 200 200" style="width:100%;height:100%;display:block;filter:drop-shadow(0 0 6px rgba(56,189,248,0.25));" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <!-- 青ハッチング (斜線) -->
                <pattern id="e09-blue-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="8" stroke="#93c5fd" stroke-width="1.5" opacity="0.6"/>
                </pattern>
                <!-- 紫クロスハッチング (格子) -->
                <pattern id="e09-purple-crosshatch" width="8" height="8" patternUnits="userSpaceOnUse">
                  <line x1="0" y1="0" x2="8" y2="8" stroke="#e9d5ff" stroke-width="1.2" opacity="0.65"/>
                  <line x1="8" y1="0" x2="0" y2="8" stroke="#e9d5ff" stroke-width="1.2" opacity="0.65"/>
                </pattern>
              </defs>

              <!-- 外枠ターゲットブラケット (四隅マーカー) -->
              <path d="M 24 44 L 24 24 L 44 24" fill="none" stroke="#38bdf8" stroke-width="1.5" opacity="0.4"/>
              <path d="M 176 44 L 176 24 L 156 24" fill="none" stroke="#38bdf8" stroke-width="1.5" opacity="0.4"/>
              <path d="M 24 156 L 24 176 L 44 176" fill="none" stroke="#38bdf8" stroke-width="1.5" opacity="0.4"/>
              <path d="M 176 156 L 176 176 L 156 176" fill="none" stroke="#38bdf8" stroke-width="1.5" opacity="0.4"/>

              <!-- アニメーション走査線 (親timeMs駆動) -->
              <line class="e09-scanline" x1="26" y1="20" x2="174" y2="20" stroke="#38bdf8" stroke-width="1.5" opacity="0.5"/>

              <!-- 状態別シンボル (完全テキストフリー) -->
              <g class="e09-symbol-group"></g>
            </svg>
          </div>
        </main>

        <!-- 下部: 床・Filter状態バッジ ＆ 独立した適用ボタン -->
        <footer class="e09-bottom-bar">
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0;">
            <div class="e09-badge-slot e09-slot-floor" style="border: 1px solid #334155;">
              <span class="e09-shape-floor" style="display:inline-block; width:9px; height:9px; border:1.5px solid #94a3b8; background:transparent; clip-path:none; border-radius:0;"></span>
              <span class="e09-text-floor" style="color:#94a3b8;">床: 探索中</span>
            </div>
            <div class="e09-badge-slot e09-slot-filter" style="border: 1px solid #334155;">
              <span class="e09-shape-filter" style="display:inline-block; width:9px; height:9px; border:1.5px dashed #64748b; background:transparent; clip-path:none; border-radius:50%;"></span>
              <span class="e09-text-filter" style="color:#94a3b8;">フィルター: なし</span>
            </div>
          </div>

          <div style="flex-shrink:0;">
            <button class="e09-apply-btn" disabled style="background:#1e293b; border-color:#334155; color:#64748b; box-shadow:none;">
              適用
            </button>
          </div>
        </footer>
      </div>
    `;

    const root = host.querySelector('.e09-stage');
    const applyBtn = root.querySelector('.e09-apply-btn');

    const applyHandler = () => {
      const cur = hostMap.get(host);
      if (!cur) return;
      if (cur.fixture === 'recognized' && cur.timeMs >= 1150) {
        if (cur.onAction) {
          cur.onAction('apply', {
            effectId: 'E09',
            fixture: 'applied',
            filter: 'BLUE',
            triggerTimeMs: cur.timeMs,
            targetPortal: 'FLOOR_A1'
          });
        }
      }
    };

    applyBtn.addEventListener('click', applyHandler);

    instance = {
      root,
      timeReadout: root.querySelector('.e09-time-readout'),
      scanline: root.querySelector('.e09-scanline'),
      symbolGroup: root.querySelector('.e09-symbol-group'),
      stateDot: root.querySelector('.e09-state-dot'),
      stateText: root.querySelector('.e09-state-text'),
      instructionText: root.querySelector('.e09-instruction-text'),
      slotFloor: root.querySelector('.e09-slot-floor'),
      shapeFloor: root.querySelector('.e09-shape-floor'),
      textFloor: root.querySelector('.e09-text-floor'),
      slotFilter: root.querySelector('.e09-slot-filter'),
      shapeFilter: root.querySelector('.e09-shape-filter'),
      textFilter: root.querySelector('.e09-text-filter'),
      applyBtn,
      applyHandler
    };

    hostMap.set(host, instance);
  }

  // 状態スナップショット更新
  instance.timeMs = Math.min(6000, Math.max(0, Number(timeMs) || 0));
  instance.fixture = fixture;
  instance.seed = seed;
  instance.manual = manual;
  instance.onAction = onAction;
  instance.reducedMotion = reducedMotion;

  // 時間表示
  const clampedTime = instance.timeMs;
  instance.timeReadout.textContent = `${(clampedTime / 1000).toFixed(2)}s`;

  // 走査線: 親timeMsのみで決定論的に上下 (2.0s周期)
  if (!reducedMotion && (fixture === 'unrecognized' || (fixture === 'recognized' && clampedTime < 1150))) {
    const scanPeriod = 2000;
    const norm = ((clampedTime % scanPeriod) + scanPeriod) % scanPeriod / scanPeriod;
    const yPos = 24 + 152 * (norm < 0.5 ? norm * 2 : (1 - norm) * 2);
    instance.scanline.setAttribute('y1', yPos.toFixed(1));
    instance.scanline.setAttribute('y2', yPos.toFixed(1));
    instance.scanline.style.display = 'block';
  } else {
    instance.scanline.style.display = 'none';
    instance.scanline.setAttribute('y1', '24.0');
    instance.scanline.setAttribute('y2', '24.0');
  }

  // -------------------------------------------------------------
  // 全インラインスタイルの正準デフォルト初期化 (毎render冒頭で実行)
  // リーク防止。Sol QAはfresh vs 遷移後のcanonical DOM/style値一致を検証（raw CSS宣言順は対象外）
  // -------------------------------------------------------------
  instance.applyBtn.disabled = true;
  instance.applyBtn.textContent = '適用';
  instance.applyBtn.style.background = '#1e293b';
  instance.applyBtn.style.borderColor = '#334155';
  instance.applyBtn.style.color = '#64748b';
  instance.applyBtn.style.boxShadow = 'none';

  instance.instructionText.style.display = 'block';
  instance.instructionText.textContent = '';

  instance.slotFloor.style.borderColor = '#334155';
  instance.shapeFloor.style.border = '1.5px solid #94a3b8';
  instance.shapeFloor.style.background = 'transparent';
  instance.shapeFloor.style.clipPath = 'none';
  instance.shapeFloor.style.borderRadius = '0';
  instance.textFloor.textContent = '床: 探索中';
  instance.textFloor.style.color = '#94a3b8';

  instance.slotFilter.style.borderColor = '#334155';
  instance.shapeFilter.innerHTML = '';
  instance.shapeFilter.style.width = '9px';
  instance.shapeFilter.style.height = '9px';
  instance.shapeFilter.style.border = '1.5px dashed #64748b';
  instance.shapeFilter.style.background = 'transparent';
  instance.shapeFilter.style.clipPath = 'none';
  instance.shapeFilter.style.borderRadius = '50%';
  instance.textFilter.textContent = 'フィルター: なし';
  instance.textFilter.style.color = '#94a3b8';

  // -------------------------------------------------------------
  // 各fixtureごとの完全正規化描画
  // -------------------------------------------------------------

  if (fixture === 'unrecognized') {
    // 1. 未認識 (unrecognized)
    instance.stateDot.style.background = '#38bdf8';
    instance.stateDot.style.boxShadow = '0 0 5px #38bdf8';
    instance.stateText.textContent = '探索中';
    instance.stateText.style.color = '#38bdf8';
    instance.instructionText.textContent = '床マーカーを枠へ';

    instance.symbolGroup.innerHTML = `
      <circle cx="100" cy="100" r="42" fill="none" stroke="#38bdf8" stroke-width="1.5" stroke-dasharray="4,6" opacity="0.6"/>
      <line x1="88" y1="100" x2="112" y2="100" stroke="#38bdf8" stroke-width="1.5" opacity="0.7"/>
      <line x1="100" y1="88" x2="100" y2="112" stroke="#38bdf8" stroke-width="1.5" opacity="0.7"/>
    `;
  }

  else if (fixture === 'recognized') {
    // 2. カード認識 (recognized)
    const isReady = clampedTime >= 1150;

    if (!isReady) {
      // 0〜1.0s: 照合中
      instance.stateDot.style.background = '#0284c7';
      instance.stateDot.style.boxShadow = '0 0 5px #0284c7';
      instance.stateText.textContent = '照合中';
      instance.stateText.style.color = '#38bdf8';
      instance.instructionText.textContent = 'カードを動かさず待機';

      instance.symbolGroup.innerHTML = `
        <circle cx="100" cy="100" r="42" fill="none" stroke="#0284c7" stroke-width="2" stroke-dasharray="8,6" opacity="0.8"/>
      `;

      instance.shapeFilter.style.border = '1.5px solid #0284c7';
      instance.textFilter.textContent = 'フィルター: 照合中';
      instance.textFilter.style.color = '#38bdf8';
    } else {
      // 1.0s〜: 認識完了 (中空形状・未適用)
      instance.stateDot.style.background = '#3b82f6';
      instance.stateDot.style.boxShadow = '0 0 6px #3b82f6';
      instance.stateText.textContent = '青を認識';
      instance.stateText.style.color = '#60a5fa';
      instance.instructionText.textContent = '適用してください';

      // 中空の青菱形 (unapplied)
      instance.symbolGroup.innerHTML = `
        <path d="M100 54 146 100 100 146 54 100Z" fill="none" stroke="#3b82f6" stroke-width="2.5"/>
        <path d="M100 62 138 100 100 138 62 100Z" fill="none" stroke="#60a5fa" stroke-width="1.5" stroke-dasharray="6,4" opacity="0.7"/>
      `;

      instance.slotFloor.style.borderColor = '#0284c7';
      instance.shapeFloor.style.border = '1.5px solid #38bdf8';
      instance.textFloor.textContent = '床: 待機';
      instance.textFloor.style.color = '#38bdf8';

      instance.slotFilter.style.borderColor = '#3b82f6';
      instance.shapeFilter.style.border = '0';
      instance.shapeFilter.style.background = 'transparent';
      instance.shapeFilter.style.width = '14px';
      instance.shapeFilter.style.height = '14px';
      instance.shapeFilter.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style="display:block"><path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="none" stroke="#60a5fa" stroke-width="1.5"/></svg>';
      instance.textFilter.textContent = '青・未適用';
      instance.textFilter.style.color = '#60a5fa';

      // 適用ボタン有効化 (ready時のみ青スタイルを適用)
      instance.applyBtn.disabled = false;
      instance.applyBtn.style.background = '#0284c7';
      instance.applyBtn.style.borderColor = '#38bdf8';
      instance.applyBtn.style.color = '#ffffff';
      instance.applyBtn.style.boxShadow = '0 0 8px rgba(56, 189, 248, 0.4)';
    }
  }

  else if (fixture === 'applied') {
    // 3. 適用状態 (applied): 青ベタ塗り + 微細ハッチング
    instance.stateDot.style.background = '#2563eb';
    instance.stateDot.style.boxShadow = '0 0 6px #2563eb';
    instance.stateText.textContent = '青を適用中';
    instance.stateText.style.color = '#60a5fa';
    // 同義重複排除: 指示文は空・非表示
    instance.instructionText.style.display = 'none';
    instance.instructionText.textContent = '';

    // ソリッド菱形 + 斜線ハッチング
    instance.symbolGroup.innerHTML = `
      <path d="M100 54 146 100 100 146 54 100Z" fill="#1d4ed8" stroke="#60a5fa" stroke-width="2.5"/>
      <path d="M100 54 146 100 100 146 54 100Z" fill="url(#e09-blue-hatch)"/>
    `;

    instance.slotFloor.style.borderColor = '#0284c7';
    instance.shapeFloor.style.border = '1.5px solid #38bdf8';
    instance.textFloor.textContent = '床: 待機';
    instance.textFloor.style.color = '#38bdf8';

    instance.slotFilter.style.borderColor = '#2563eb';
    instance.shapeFilter.style.border = '0';
      instance.shapeFilter.style.background = 'transparent';
      instance.shapeFilter.style.width = '14px';
      instance.shapeFilter.style.height = '14px';
      instance.shapeFilter.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style="display:block"><path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="#2563eb" stroke="#60a5fa" stroke-width="1.5"/><path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="url(#e09-blue-hatch)"/></svg>';
    instance.textFilter.textContent = '青・適用';
    instance.textFilter.style.color = '#60a5fa';
  }

  else if (fixture === 'mixed') {
    // 3b. 混色状態 (mixed): 紫六角形 + クロスハッチング
    instance.stateDot.style.background = '#a855f7';
    instance.stateDot.style.boxShadow = '0 0 6px #a855f7';
    instance.stateText.textContent = '青と赤を混色中';
    instance.stateText.style.color = '#c084fc';
    // 同義重複排除: 指示文は空・非表示
    instance.instructionText.style.display = 'none';
    instance.instructionText.textContent = '';

    // 紫六角形 + 格子クロスハッチング
    instance.symbolGroup.innerHTML = `
      <polygon points="100,52 142,76 142,124 100,148 58,124 58,76" fill="#7e22ce" stroke="#c084fc" stroke-width="2.5"/>
      <polygon points="100,52 142,76 142,124 100,148 58,124 58,76" fill="url(#e09-purple-crosshatch)"/>
    `;

    instance.slotFloor.style.borderColor = '#0284c7';
    instance.shapeFloor.style.border = '1.5px solid #38bdf8';
    instance.textFloor.textContent = '床: 待機';
    instance.textFloor.style.color = '#38bdf8';

    instance.slotFilter.style.borderColor = '#a855f7';
    instance.shapeFilter.style.border = '1px solid #c084fc';
    instance.shapeFilter.style.background = '#a855f7';
    instance.shapeFilter.style.clipPath = 'polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)';
    instance.shapeFilter.style.borderRadius = '0';
    instance.textFilter.textContent = '紫・混色';
    instance.textFilter.style.color = '#c084fc';
  }

  else if (fixture === 'tracking-lost') {
    // 4. トラッキング中断: 下部床台形ガイド (視覚的差異の提示、実AR追跡主張なし)
    instance.stateDot.style.background = '#f59e0b';
    instance.stateDot.style.boxShadow = '0 0 6px #f59e0b';
    instance.stateText.textContent = '中断';
    instance.stateText.style.color = '#fbbf24';
    instance.instructionText.textContent = '床マーカーに向けて静止';

    instance.symbolGroup.innerHTML = `
      <polygon points="45,165 155,165 125,115 75,115" fill="rgba(245, 158, 11, 0.08)" stroke="#f59e0b" stroke-width="2" stroke-dasharray="6,4"/>
      <line x1="100" y1="115" x2="100" y2="165" stroke="#f59e0b" stroke-width="1.5" stroke-dasharray="3,3" opacity="0.6"/>
      <line x1="60" y1="140" x2="140" y2="140" stroke="#f59e0b" stroke-width="1.5" stroke-dasharray="3,3" opacity="0.6"/>
    `;

    instance.slotFloor.style.borderColor = '#f59e0b';
    instance.shapeFloor.style.border = '1.5px solid #f59e0b';
    instance.textFloor.textContent = '床: 喪失';
    instance.textFloor.style.color = '#fbbf24';

    instance.slotFilter.style.borderColor = '#334155';
    instance.textFilter.textContent = 'フィルター: なし';
    instance.textFilter.style.color = '#64748b';
  }

  else if (fixture === 'wrong-operation') {
    // 5. 条件不一致: 正立カード枠ガイド (視覚的差異の提示)
    instance.stateDot.style.background = '#ef4444';
    instance.stateDot.style.boxShadow = '0 0 6px #ef4444';
    instance.stateText.textContent = '条件不一致';
    instance.stateText.style.color = '#f87171';
    instance.instructionText.textContent = '指定カードを枠へ';

    instance.symbolGroup.innerHTML = `
      <rect x="65" y="45" width="70" height="110" rx="4" fill="rgba(239, 68, 68, 0.08)" stroke="#ef4444" stroke-width="1.5" stroke-dasharray="6,4"/>
      <path d="M 65 60 L 65 45 L 80 45" stroke="#ef4444" stroke-width="2.5" fill="none"/>
      <path d="M 120 45 L 135 45 L 135 60" stroke="#ef4444" stroke-width="2.5" fill="none"/>
      <path d="M 65 140 L 65 155 L 80 155" stroke="#ef4444" stroke-width="2.5" fill="none"/>
      <path d="M 120 155 L 135 155 L 135 140" stroke="#ef4444" stroke-width="2.5" fill="none"/>
    `;

    instance.slotFilter.style.borderColor = '#ef4444';
    instance.shapeFilter.style.border = '1.5px solid #ef4444';
    instance.textFilter.textContent = 'フィルター: 不一致';
    instance.textFilter.style.color = '#f87171';
  }

  // Canonical state treatment: floor capture precedes card matching.
  const stateColor = fixture === 'mixed' ? '#c084fc' : fixture === 'tracking-lost' ? '#fbbf24' : fixture === 'wrong-operation' ? '#f87171' : '#60a5fa';
  const locked = fixture === 'applied' || fixture === 'mixed' || (fixture === 'recognized' && clampedTime >= 1150);
  const progress = Math.max(0, Math.min(1, (clampedTime - 800) / 350));
  const ease = progress * progress * (3 - 2 * progress);
  const bracketScale = fixture === 'recognized' ? 1.08 - .08 * ease : 1;
  instance.root.querySelectorAll('.e09-target-svg > path').forEach(p => {
    p.setAttribute('stroke', stateColor);
    p.setAttribute('opacity', locked ? '.75' : '.45');
    p.setAttribute('transform', `translate(100 100) scale(${bracketScale}) translate(-100 -100)`);
  });
  instance.root.querySelector('.e09-target-svg').style.filter = `drop-shadow(0 0 4px ${stateColor}30)`;
  instance.scanline.setAttribute('stroke', stateColor);
  if (fixture === 'recognized' || fixture === 'wrong-operation') {
    instance.textFloor.textContent = '床: 待機';
    instance.textFloor.style.color = '#38bdf8';
    instance.slotFloor.style.borderColor = '#0284c7';
    instance.shapeFloor.style.border = '1.5px solid #38bdf8';
  }
  if (fixture === 'recognized') {
    const k = reducedMotion ? (clampedTime >= 1150 ? 1 : 0) : ease;
    instance.symbolGroup.innerHTML = `<circle cx="100" cy="100" r="42" fill="none" stroke="#0284c7" stroke-width="2" stroke-dasharray="8,6" opacity="${.8*(1-k)}"/><g opacity="${k}" transform="translate(100 100) scale(${1.12-.12*k}) translate(-100 -100)"><path d="M100 54 146 100 100 146 54 100Z" fill="none" stroke="#3b82f6" stroke-width="2.5"/><path d="M100 62 138 100 100 138 62 100Z" fill="none" stroke="#60a5fa" stroke-width="1.5" stroke-dasharray="6,4" opacity=".7"/></g>`;
    if (reducedMotion) instance.root.querySelectorAll('.e09-target-svg > path').forEach(p=>p.removeAttribute('transform'));
  }
  if (fixture === 'applied' || fixture === 'mixed') {
    instance.instructionText.style.display = 'block';
    instance.instructionText.textContent = fixture === 'mixed' ? '混色した床の反応を確認' : '床の反応を確認';
    instance.applyBtn.style.background = '#10253a';
    instance.applyBtn.style.borderColor = stateColor;
    instance.applyBtn.style.color = stateColor;
    instance.applyBtn.setAttribute('aria-label', '適用済み');
  } else instance.applyBtn.setAttribute('aria-label', '適用');
  // One icon vocabulary and size in every state, with no CSS clip-path substitutes.
  const filled = fixture === 'applied' || fixture === 'mixed';
  const shape = fixture === 'mixed' ? '<path d="M8 1 14 4.5V11.5L8 15 2 11.5V4.5Z" fill="#7e22ce" stroke="#c084fc"/><path d="M3 5 11 13M3 10 9 4M5 14 13 6M5 3 13 11" stroke="#e9d5ff" stroke-width=".7"/>' : (fixture === 'recognized' || fixture === 'applied') ? `<path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="${filled?'#2563eb':'none'}" stroke="${stateColor}" stroke-width="1.5"/>${filled?'<path d="M4 7 9 12M7 4 12 9" stroke="#93c5fd" stroke-width=".7"/>':''}` : `<circle cx="8" cy="8" r="5.5" fill="none" stroke="${stateColor}" stroke-dasharray="2 2" stroke-width="1.3"/>`;
  Object.assign(instance.shapeFilter.style,{width:'14px',height:'14px',border:'0',background:'transparent',clipPath:'none',borderRadius:'0',flexShrink:'0'});
  instance.shapeFilter.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style="display:block">${shape}</svg>`;

}

export function dispose(host) {
  const instance = hostMap.get(host);
  if (instance) {
    if (instance.applyBtn && instance.applyHandler) {
      instance.applyBtn.removeEventListener('click', instance.applyHandler);
    }
    hostMap.delete(host);
  }
  host.innerHTML = '';
}

