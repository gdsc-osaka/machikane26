/**
 * sites/effects-preview/dist/modules/E33-v1.js
 * E33: 参加者タップエネルギー充填 (参加者Web局所充填反応模型・研究装置風HUD)
 *
 * 契約・制約:
 * - durationMs = 6000, loopHoldMs = 2000
 * - fixtures = ['idle', 'tap-once', 'repeated-tap']
 * - 手元buttonタップ → 充填 → 準備反応保持
 * - 明記表示: 『手元の反応』『全体開始はStaff操作』
 * - 人数表示 / 全員押下待ちは絶対に設けない
 * - fetch / WebSocket / Server event は一切なし (0件, 完全localOnly)
 * - AR / HW発射はなし (この段階では発射しない)
 * - 重複タップ: 充填中または完了後はdisabled、実操作クリック時にonAction('charge', {localOnly: true})を呼ぶ
 * - render関数呼び出し自体での誤発火なし (クリックイベントリスナー経由のみ)
 * - DOM全置換を避け、フォーカスや状態を保持する持続的DOM構造
 * - RAF/timer不使用 (deterministic timeMs進行契約)
 * - Reduced Motion対応 (アニメーション抑制、即時反映)
 */

export const durationMs = 6000;
export const loopHoldMs = 2000;
export const fixtures = ['idle', 'tap-once', 'repeated-tap'];

export function render(host, { timeMs = 0, fixture = 'idle', seed = 1, manual = false, onAction, reducedMotion = false }) {
  // DOM骨組みの持続的初期化 (フォーカス喪失や再生成チラつき防止)
  let root = host.querySelector('.e33-hud-root');
  if (!root) {
    host.innerHTML = '';
    root = document.createElement('div');
    root.className = 'e33-hud-root';
    root.style.cssText = `
      position: relative;
      width: 100%;
      height: 100%;
      aspect-ratio: 4 / 3;
      max-width: 100%;
      max-height: 100%;
      background: radial-gradient(circle at 50% 40%, #0b1528 0%, #050914 100%);
      color: #e2e8f0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", monospace, sans-serif;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      padding: clamp(6px, 2cqi, 12px);
      user-select: none;
      container-type: inline-size;
    `;

    root.innerHTML = `
      <!-- 背景グリッド & 装置フレーム (静かな陰影・円枠背景の主張を抑制) -->
      <svg class="e33-bg-grid" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:0.2;" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="e33-grid-pat" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#1e293b" stroke-width="0.5" stroke-dasharray="2 2" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#e33-grid-pat)" />
        <line x1="50%" y1="0%" x2="50%" y2="100%" stroke="#0f172a" stroke-width="0.5" />
      </svg>

      <!-- ヘッダーHUD: 端末識別 & 参加者誘導 (基準12px以上遵守) -->
      <div style="position:relative;z-index:2;display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid rgba(0,229,255,0.18);padding-bottom:clamp(3px, 0.8cqi, 5px);flex-shrink:0;">
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#00e5ff;box-shadow:0 0 8px #00e5ff;" class="e33-status-dot"></span>
          <span style="font-size:clamp(12px, 2.5cqi, 13px);font-weight:700;letter-spacing:1px;color:#00e5ff;">ENERGY UNIT</span>
        </div>
        <div style="text-align:right;flex:1 1 auto;min-width:0;">
          <span style="font-size:clamp(12px, 2.5cqi, 13px);color:#f59e0b;font-weight:600;letter-spacing:0.3px;display:inline-block;line-height:1.2;">
            全体開始はStaff操作で行われます
          </span>
        </div>
      </div>



      <!-- 状態説明メッセージバナー (chamberより上へ配置・基準12px以上遵守) -->
      <div style="position:relative;z-index:2;display:flex;justify-content:center;padding-top:clamp(2px, 0.6cqi, 4px);flex-shrink:0;">
        <div class="e33-message-bar" style="padding:clamp(2px, 0.6cqi, 4px) clamp(8px, 1.8cqi, 12px);border-radius:4px;background:rgba(15,23,42,0.85);border:1px solid #1e293b;font-size:clamp(12px, 2.5cqi, 13px);color:#cbd5e1;text-align:center;max-width:96%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.2;">
          タップしてエネルギーを充填してください
        </div>
      </div>

      <!-- 中央充填コア: 縦長蓄積容器 (Chamber) & 連続する細い導管 (Conduit) -->
      <div style="position:relative;flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;z-index:2;min-height:0;padding:0;">
        <!-- 容器ヘッダー情報HUD: DOM要素で>=10pxを厳守 (左: 主状態READY/CHARGING/STANDBY, 右: 蓄積率%) -->
        <div style="width:100%;max-width:240px;display:flex;justify-content:space-between;align-items:center;padding:0 12px;margin-bottom:2px;flex-shrink:0;box-sizing:border-box;">
          <div class="e33-sub-state" style="font-size:clamp(10px, 2.2cqi, 11px);font-weight:700;letter-spacing:1px;font-family:monospace;color:#64748b;">STANDBY</div>
          <div class="e33-pct-badge" style="display:flex;align-items:center;gap:4px;background:#08101e;border:1px solid #1e293b;border-radius:3px;padding:1px 6px;">
            <span style="font-size:clamp(10px, 1.8cqi, 11px);color:#64748b;font-family:monospace;">CHARGE:</span>
            <span class="e33-pct-text" style="font-size:clamp(11px, 2.4cqi, 12px);font-weight:700;color:#94a3b8;font-family:monospace;">0%</span>
          </div>
        </div>

        <div class="e33-chamber-wrap" style="position:relative;width:100%;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;">
          <!-- SVG: 縦長蓄積容器、平行セル、底部取入口、最下端まで連続する導管 (preserveAspectRatio xMidYMax meet) -->
          <svg viewBox="0 0 200 160" preserveAspectRatio="xMidYMax meet" style="width:100%;height:100%;max-height:100%;display:block;">
            <defs>
              <linearGradient id="e33-metal-rim" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#334155" />
                <stop offset="30%" stop-color="#1e293b" />
                <stop offset="70%" stop-color="#0f172a" />
                <stop offset="100%" stop-color="#334155" />
              </linearGradient>
              <linearGradient id="e33-chamber-bg" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stop-color="#030712" />
                <stop offset="100%" stop-color="#091424" />
              </linearGradient>
              <clipPath id="e33-window-clip">
                <rect x="52" y="16" width="96" height="92" rx="4" />
              </clipPath>
            </defs>

            <!-- === 1. 縦長蓄積容器外郭フレーム (金属縁・断面・静かな陰影) === -->
            <!-- 容器外郭シャドウ & ベースプレート -->
            <rect x="46" y="10" width="108" height="106" rx="6" fill="#080f1e" stroke="#1e293b" stroke-width="1.5" />
            <rect x="48" y="12" width="104" height="102" rx="5" fill="none" stroke="url(#e33-metal-rim)" stroke-width="1.5" />

            <!-- ボルト/リベット装飾 (研究装置の構造感) -->
            <circle cx="50" cy="14" r="1.5" fill="#475569" />
            <circle cx="150" cy="14" r="1.5" fill="#475569" />
            <circle cx="50" cy="112" r="1.5" fill="#475569" />
            <circle cx="150" cy="112" r="1.5" fill="#475569" />

            <!-- 観測窓（Chamber Window）内側背景 -->
            <rect x="52" y="16" width="96" height="92" rx="4" fill="url(#e33-chamber-bg)" stroke="#112236" stroke-width="1" />

            <!-- === 2. 窓内の複数平行セル (4本の縦型セルコラム: 人数ではなく装置の蓄積部品) === -->
            <!-- クリップ領域内で底→上へ液面/エネルギーが上昇 -->
            <g clip-path="url(#e33-window-clip)">
              <!-- 底からせり上がる蓄積エネルギー体 -->
              <rect class="e33-fill-mass" x="52" y="108" width="96" height="0" fill="rgba(0, 229, 255, 0.22)" />

              <!-- 4本の平行セル（装置部品スリット構造: x=55, 78, 101, 124, 各幅21, 高さ90） -->
              <!-- 各セル内部に底から充填されるバー -->
              <g class="e33-parallel-cells">
                <!-- セル0 (Col 1) -->
                <rect x="55" y="18" width="20" height="88" rx="2" fill="none" stroke="#13273e" stroke-width="1" />
                <rect class="e33-cell-bar" data-col="0" x="56" y="106" width="18" height="0" rx="1.5" fill="#0284c7" />

                <!-- セル1 (Col 2) -->
                <rect x="78" y="18" width="20" height="88" rx="2" fill="none" stroke="#13273e" stroke-width="1" />
                <rect class="e33-cell-bar" data-col="1" x="79" y="106" width="18" height="0" rx="1.5" fill="#0284c7" />

                <!-- セル2 (Col 3) -->
                <rect x="101" y="18" width="20" height="88" rx="2" fill="none" stroke="#13273e" stroke-width="1" />
                <rect class="e33-cell-bar" data-col="2" x="102" y="106" width="18" height="0" rx="1.5" fill="#0284c7" />

                <!-- セル3 (Col 4) -->
                <rect x="124" y="18" width="20" height="88" rx="2" fill="none" stroke="#13273e" stroke-width="1" />
                <rect class="e33-cell-bar" data-col="3" x="125" y="106" width="18" height="0" rx="1.5" fill="#0284c7" />
              </g>

              <!-- セル仕切り・断面スリット線 -->
              <g stroke="#0f2136" stroke-width="0.75" stroke-dasharray="2 3">
                <line x1="53" y1="38" x2="147" y2="38" />
                <line x1="53" y1="60" x2="147" y2="60" />
                <line x1="53" y1="82" x2="147" y2="82" />
              </g>
              <!-- 水平充填メニスカス（境界線・少数の静かな金属光） -->
              <line class="e33-meniscus-line" x1="53" y1="107" x2="147" y2="107" stroke="#38bdf8" stroke-width="1.5" style="opacity:0;" />
            </g>

            <!-- 窓ガラスの静かな斜め反射（金属/ガラス断面ハイライト） -->
            <path d="M 53 17 L 110 17 L 70 107 L 53 107 Z" fill="rgba(255,255,255,0.02)" pointer-events="none" />

            <!-- === 3. 容器底部取入口 (Intake Manifold / Bottom Flange) === -->
            <!-- 容器底部のマニホールド結合部 (x: 88〜112, y: 114〜124) -->
            <rect x="88" y="115" width="24" height="9" rx="2" fill="#111d2e" stroke="#334155" stroke-width="1.2" />
            <rect x="94" y="123" width="12" height="4" rx="1" fill="#0a1422" stroke="#1e293b" stroke-width="1" />
            <circle cx="91" cy="119.5" r="1.2" fill="#475569" />
            <circle cx="109" cy="119.5" r="1.2" fill="#475569" />

            <!-- 内部取入口ディフューザー矢印（底から上への流入を示す微細モールド） -->
            <path d="M 97 121 L 100 118 L 103 121" fill="none" stroke="#38bdf8" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" class="e33-intake-arrow" style="opacity:0.4;" />

            <!-- === 4. 取入口から最下端まで完全に実連続する導管 (Continuous Conduit Pipe: y=126 → y=160) === -->
            <!-- 外郭ライン -->
            <line x1="100" y1="126" x2="100" y2="160" stroke="#0e1a2b" stroke-width="6" stroke-linecap="butt" />
            <line x1="97" y1="126" x2="97" y2="160" stroke="#1e293b" stroke-width="1" />
            <line x1="103" y1="126" x2="103" y2="160" stroke="#334155" stroke-width="1" />

            <!-- 導管固定クランプ (中央部の支持金具) -->
            <rect x="95" y="140" width="10" height="4" rx="0.8" fill="#334155" stroke="#475569" stroke-width="0.6" />

            <!-- 導管内部の細い流入路 (core flow line) -->
            <line class="e33-conduit-bg-flow" x1="100" y1="160" x2="100" y2="126" stroke="#06182c" stroke-width="2.5" />
            <!-- 動的エネルギーパルス流 (ボタン押下時に下から上へ途切れず走る細い流線) -->
            <line class="e33-conduit-flow" x1="100" y1="160" x2="100" y2="126" stroke="#00e5ff" stroke-width="2" stroke-linecap="round" stroke-dasharray="8 16" stroke-dashoffset="0" style="opacity:0;" />

            <!-- 容器右脇のレベル目盛り線 (微小文字を廃止し線だけに整理) -->
            <g stroke="#334155" stroke-width="1">
              <line x1="148" y1="21" x2="153" y2="21" />
              <line x1="148" y1="43" x2="153" y2="43" />
              <line x1="148" y1="65" x2="153" y2="65" />
              <line x1="148" y1="87" x2="153" y2="87" />
            </g>
          </svg>
        </div>
      </div>

      <!-- 下部操作パネル: タップボタン (上端フランジ金具と導管最下端が物理的に完全一致・直結) -->
      <div class="e33-controls-panel" style="position:relative;z-index:3;display:flex;flex-direction:column;gap:3px;border-top:1px solid rgba(0,229,255,0.25);padding-top:clamp(4px, 1cqi, 6px);flex-shrink:0;">
        <!-- ボタン上端中央のフランジ金具（SVG導管y=160と直結する結合部） -->
        <div style="position:absolute;top:-4px;left:50%;transform:translateX(-50%);width:14px;height:4px;background:#1e293b;border:1px solid #00e5ff;border-radius:1px;pointer-events:none;z-index:4;"></div>
        <div style="display:flex;gap:8px;align-items:center;">
          <!-- 手元充填ボタン (基準12px以上遵守) -->
          <button type="button" class="e33-charge-btn" style="
            flex: 1;
            background: linear-gradient(180deg, #0e2748 0%, #061324 100%);
            border: 1px solid #00e5ff;
            color: #00e5ff;
            padding: clamp(6px, 1.4cqi, 9px) clamp(10px, 2.2cqi, 14px);
            border-radius: 6px;
            font-size: clamp(12px, 2.5cqi, 14px);
            font-weight: 700;
            letter-spacing: 1px;
            cursor: pointer;
            box-shadow: 0 0 10px rgba(0,229,255,0.18);
            outline: none;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            line-height: 1.2;
          ">
            <span class="e33-btn-label">タップして充填開始</span>
          </button>
        </div>
      </div>
    `;

    // クリックイベントのリスナー登録 (render毎の誤発火を防ぐため初回のみ登録)
    const btn = root.querySelector('.e33-charge-btn');
    btn.addEventListener('click', () => {
      // 充填完了または処理中は重複アクションを起こさない
      if (btn.hasAttribute('disabled') || btn.classList.contains('is-locked')) {
        return;
      }

      // 手元クリックのカスタムイベント発火
      // detail.jsの共通ハンドラーが payload.fixture ('tap-once') を受けて reset + once を自律的に実行
      if (typeof onAction === 'function') {
        onAction('charge', { fixture: 'tap-once', localOnly: true });
      }
    });

    host.appendChild(root);
  }

  // --- 状態計算 (Deterministic timeMs & Fixture) ---
  // fixtureの挙動契約:
  // - 'idle': タップ前待機 (timeMsによらず常に未充填状態を維持。手動クリックのテスト用)
  // - 'tap-once': 0ms時点で即座にタップ受付・加速開始、3000msにかけて100%充填、その後6000msまでREADY保持
  // - 'repeated-tap': 0ms時点でタップ開始、充填中に連続タップが発生するが無重複で安全に推移
  
  let chargeProgress = 0; // 0.0 ~ 1.0
  let isCharging = false;
  let isComplete = false;

  if (fixture === 'idle') {
    chargeProgress = 0;
    isComplete = false;
  } else if (fixture === 'tap-once') {
    // 0msから即時加速開始し、3000msで100%到達 (空白停止なし)
    if (timeMs < 3000) {
      const t = timeMs / 3000;
      chargeProgress = reducedMotion ? 1.0 : (1 - Math.pow(1 - t, 3));
      isCharging = true;
    } else {
      chargeProgress = 1.0;
      isComplete = true;
    }
  } else if (fixture === 'repeated-tap') {
    // 連打シミュレーション: 0msから開始し重複ガード
    if (timeMs < 3000) {
      const t = timeMs / 3000;
      chargeProgress = reducedMotion ? 1.0 : (1 - Math.pow(1 - t, 3));
      isCharging = true;
    } else {
      chargeProgress = 1.0;
      isComplete = true;
    }
  }

  // 0〜100% の整数パーセント値 (副情報)
  const pct = Math.min(100, Math.max(0, Math.round(chargeProgress * 100)));

  // --- DOM更新 (持続的DOM・属性/テキストのみ更新) ---
  const pctText = root.querySelector('.e33-pct-text');
  const subState = root.querySelector('.e33-sub-state');
  const messageBar = root.querySelector('.e33-message-bar');
  const chargeBtn = root.querySelector('.e33-charge-btn');
  const btnLabel = root.querySelector('.e33-btn-label');
  const statusDot = root.querySelector('.e33-status-dot');
  const conduitFlow = root.querySelector('.e33-conduit-flow');
  const fillMass = root.querySelector('.e33-fill-mass');
  const cellBars = root.querySelectorAll('.e33-cell-bar');
  const meniscusLine = root.querySelector('.e33-meniscus-line');
  const intakeArrow = root.querySelector('.e33-intake-arrow');

  pctText.textContent = `${pct}%`;

  // 縦長蓄積窓内の寸法: y=16(上) 〜 y=108(底)、総高さ 92px
  // 充填は底(y=108)から上(y=16)へせり上がる
  const maxFillHeight = 88; // 各セルバーの有効高さ
  const currentHeight = maxFillHeight * chargeProgress;
  const currentTopY = 106 - currentHeight;

  // 1. 全体液面 (Mass) の更新
  if (fillMass) {
    fillMass.setAttribute('y', (108 - (92 * chargeProgress)).toFixed(1));
    fillMass.setAttribute('height', (92 * chargeProgress).toFixed(1));
    if (isComplete) {
      fillMass.setAttribute('fill', 'rgba(16, 185, 129, 0.28)');
    } else {
      fillMass.setAttribute('fill', 'rgba(0, 229, 255, 0.22)');
    }
  }

  // 2. 4本の平行セルの更新 (底から上へ)
  cellBars.forEach((bar) => {
    bar.setAttribute('y', currentTopY.toFixed(1));
    bar.setAttribute('height', currentHeight.toFixed(1));
    if (isComplete) {
      bar.setAttribute('fill', '#059669'); // 完了エメラルドグリーン
    } else if (isCharging) {
      bar.setAttribute('fill', '#0284c7'); // 充填中シアンブルー
    } else {
      bar.setAttribute('fill', '#075985');
    }
  });

  // 3. 水平メニスカスライン（境界線）
  if (meniscusLine) {
    if (chargeProgress > 0.01) {
      meniscusLine.style.opacity = '1';
      meniscusLine.setAttribute('y1', currentTopY.toFixed(1));
      meniscusLine.setAttribute('y2', currentTopY.toFixed(1));
      meniscusLine.setAttribute('stroke', isComplete ? '#34d399' : '#38bdf8');
    } else {
      meniscusLine.style.opacity = '0';
    }
  }

  // 4. ボタンから取入口への連続する細い導管 (Conduit Flow: y=160 → y=126)
  if (isCharging && !reducedMotion) {
    conduitFlow.style.opacity = '1';
    // 下から上への連続流 (導管長 34px)
    const conduitOffset = ((timeMs * 0.08) % 24);
    conduitFlow.setAttribute('stroke-dashoffset', (-conduitOffset).toFixed(1));
    conduitFlow.setAttribute('stroke', '#00e5ff');
    if (intakeArrow) {
      intakeArrow.style.opacity = '0.9';
      intakeArrow.setAttribute('stroke', '#00e5ff');
    }
  } else if (isComplete) {
    // 終点保持: 導管は充填完了の静止状態
    conduitFlow.style.opacity = '0.5';
    conduitFlow.setAttribute('stroke', '#10b981');
    conduitFlow.setAttribute('stroke-dashoffset', '0');
    if (intakeArrow) {
      intakeArrow.style.opacity = '0.7';
      intakeArrow.setAttribute('stroke', '#10b981');
    }
  } else {
    conduitFlow.style.opacity = '0';
    if (intakeArrow) intakeArrow.style.opacity = '0.3';
  }

  // 5. 状態テキスト・ボタン制御
  if (isComplete) {
    subState.textContent = 'READY';
    subState.style.color = '#10b981';
    pctText.style.color = '#10b981';
    statusDot.style.background = '#10b981';
    statusDot.style.boxShadow = '0 0 10px #10b981';

    // 1行メッセージ (基準12px以上遵守)
    messageBar.textContent = '充填完了：蓄積容器満充填 (準備完了)';
    messageBar.style.borderColor = 'rgba(16,185,129,0.4)';
    messageBar.style.color = '#6ee7b7';

    // ボタン: disabled & 充填完了表示
    chargeBtn.setAttribute('disabled', 'true');
    chargeBtn.classList.add('is-locked');
    chargeBtn.style.background = '#09271d';
    chargeBtn.style.borderColor = '#10b981';
    chargeBtn.style.color = '#10b981';
    chargeBtn.style.cursor = 'default';
    chargeBtn.style.boxShadow = 'none';
    btnLabel.textContent = '充填完了 (蓄積完了)';
  } else if (isCharging) {
    subState.textContent = 'CHARGING';
    subState.style.color = '#00e5ff';
    pctText.style.color = '#e0f2fe';
    statusDot.style.background = '#00e5ff';
    statusDot.style.boxShadow = '0 0 8px #00e5ff';

    messageBar.textContent = `蓄積容器充填中 (${pct}%)... お待ちください`;
    messageBar.style.borderColor = 'rgba(0,229,255,0.4)';
    messageBar.style.color = '#e0f2fe';

    // 充填中: 重複タップ防止のため disabled
    chargeBtn.setAttribute('disabled', 'true');
    chargeBtn.classList.remove('is-locked');
    chargeBtn.style.background = '#0e2748';
    chargeBtn.style.borderColor = '#00e5ff';
    chargeBtn.style.color = '#38bdf8';
    chargeBtn.style.cursor = 'wait';
    btnLabel.textContent = `充填中 (${pct}%)`;
  } else {
    // idle / 未充填
    subState.textContent = 'STANDBY';
    subState.style.color = '#64748b';
    pctText.style.color = '#94a3b8';
    statusDot.style.background = '#00e5ff';
    statusDot.style.boxShadow = '0 0 6px #00e5ff';

    messageBar.textContent = 'タップしてエネルギーを充填してください';
    messageBar.style.borderColor = '#1e293b';
    messageBar.style.color = '#cbd5e1';

    chargeBtn.removeAttribute('disabled');
    chargeBtn.classList.remove('is-locked');
    chargeBtn.style.background = 'linear-gradient(180deg, #0e2748 0%, #061324 100%)';
    chargeBtn.style.borderColor = '#00e5ff';
    chargeBtn.style.color = '#00e5ff';
    chargeBtn.style.cursor = 'pointer';
    chargeBtn.style.boxShadow = '0 0 10px rgba(0,229,255,0.18)';
    btnLabel.textContent = 'タップして充填開始';
  }
}

