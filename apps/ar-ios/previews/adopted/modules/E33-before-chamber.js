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
      <!-- 背景グリッド & レーダー風ライン -->
      <svg class="e33-bg-grid" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:0.25;" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="e33-grid-pat" width="30" height="30" patternUnits="userSpaceOnUse">
            <path d="M 30 0 L 0 0 0 30" fill="none" stroke="#00e5ff" stroke-width="0.5" stroke-dasharray="2 2" />
          </pattern>
          <linearGradient id="e33-beam-grad" x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stop-color="#00e5ff" stop-opacity="0" />
            <stop offset="100%" stop-color="#00e5ff" stop-opacity="0.8" />
          </linearGradient>
          <radialGradient id="e33-core-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#00e5ff" stop-opacity="0.9" />
            <stop offset="40%" stop-color="#3b82f6" stop-opacity="0.5" />
            <stop offset="100%" stop-color="#050914" stop-opacity="0" />
          </radialGradient>
        </defs>
        <rect width="100%" height="100%" fill="url(#e33-grid-pat)" />
        <circle cx="50%" cy="45%" r="35%" fill="none" stroke="#1e293b" stroke-width="1.5" />
        <circle cx="50%" cy="45%" r="22%" fill="none" stroke="#0f2b48" stroke-width="1" stroke-dasharray="4 4" />
        <line x1="50%" y1="10%" x2="50%" y2="80%" stroke="#1e293b" stroke-width="0.5" />
        <line x1="15%" y1="45%" x2="85%" y2="45%" stroke="#1e293b" stroke-width="0.5" />
      </svg>

      <!-- ヘッダーHUD: 端末識別 & 参加者誘導 -->
      <div style="position:relative;z-index:2;display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid rgba(0,229,255,0.2);padding-bottom:clamp(3px, 0.8cqi, 5px);flex-shrink:0;">
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#00e5ff;box-shadow:0 0 8px #00e5ff;" class="e33-status-dot"></span>
          <span style="font-size:clamp(11px, 2.2cqi, 12px);font-weight:700;letter-spacing:1px;color:#00e5ff;">ENERGY UNIT</span>
        </div>
        <div style="text-align:right;flex:1 1 auto;min-width:0;">
          <span style="font-size:clamp(12px, 2.5cqi, 13px);color:#f59e0b;font-weight:600;letter-spacing:0.3px;display:inline-block;line-height:1.2;">
            全体開始はStaff操作で行われます
          </span>
        </div>
      </div>

      <!-- 中央充填コア / エネルギー蓄積ユニット (8個のcapacitorセル + 中央storage容器 + 下部コンジット注入流) -->
      <div style="position:relative;flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:2;min-height:0;padding:clamp(2px, 0.8cqi, 6px) 0;gap:clamp(3px, 1cqi, 6px);">
        <div class="e33-core-wrap" style="position:relative;width:min(42cqi, 190px);height:min(42cqi, 190px);aspect-ratio:1/1;flex-shrink:0;display:flex;align-items:center;justify-content:center;">
          <!-- 装置外郭・蓄積セル・コンジットSVG -->
          <svg viewBox="0 0 200 200" style="position:absolute;inset:0;width:100%;height:100%;display:block;">
            <defs>
              <filter id="e33-glow-cyan" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="2.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <filter id="e33-glow-emerald" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="2.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <linearGradient id="e33-conduit-grad" x1="0%" y1="100%" x2="0%" y2="0%">
                <stop offset="0%" stop-color="#00e5ff" stop-opacity="0.1" />
                <stop offset="100%" stop-color="#00e5ff" stop-opacity="0.9" />
              </linearGradient>
            </defs>

            <!-- 装置外殻ベースフレーム (8角形・円形ハイブリッド機構) -->
            <circle cx="100" cy="100" r="88" fill="none" stroke="#0e2238" stroke-width="2" />
            <circle cx="100" cy="100" r="88" fill="none" stroke="#163b5c" stroke-width="1" stroke-dasharray="3 6" />
            <circle cx="100" cy="100" r="70" fill="none" stroke="#0a192c" stroke-width="1" />

            <!-- 下部タップ位置からのエネルギー注入コンジットライン (Tap -> Conduit -> Hub) -->
            <path d="M 100 195 L 100 135" stroke="#102a45" stroke-width="3" stroke-linecap="round" />
            <!-- 動的注入フローパルス線 (下から上への移動パルス) -->
            <line class="e33-conduit-flow" x1="100" y1="195" x2="100" y2="135" stroke="#00e5ff" stroke-width="3" stroke-linecap="round" stroke-dasharray="15 45" stroke-dashoffset="0" style="opacity:0;" />

            <!-- 8個のCapacitor蓄積セル (角度45度刻み: 0=上, 45, 90, 135, 180, 225, 270, 315) -->
            <!-- 各セルは外郭コネクタとセル本体(小円筒カプセル) -->
            <g class="e33-capacitor-bank">
              <!-- セル0 (0度: 上 100, 22) -->
              <rect class="e33-cap-cell" data-idx="0" x="93" y="16" width="14" height="18" rx="3" fill="#091b2c" stroke="#1a3d5e" stroke-width="1.5" />
              <!-- セル1 (45度: 右上 155, 45) -->
              <rect class="e33-cap-cell" data-idx="1" x="148" y="38" width="14" height="18" rx="3" fill="#091b2c" stroke="#1a3d5e" stroke-width="1.5" transform="rotate(45 155 47)" />
              <!-- セル2 (90度: 右 178, 100) -->
              <rect class="e33-cap-cell" data-idx="2" x="171" y="91" width="14" height="18" rx="3" fill="#091b2c" stroke="#1a3d5e" stroke-width="1.5" transform="rotate(90 178 100)" />
              <!-- セル3 (135度: 右下 155, 155) -->
              <rect class="e33-cap-cell" data-idx="3" x="148" y="146" width="14" height="18" rx="3" fill="#091b2c" stroke="#1a3d5e" stroke-width="1.5" transform="rotate(135 155 155)" />
              <!-- セル4 (180度: 下 100, 178 - コンジット合流部) -->
              <rect class="e33-cap-cell" data-idx="4" x="93" y="166" width="14" height="18" rx="3" fill="#091b2c" stroke="#1a3d5e" stroke-width="1.5" />
              <!-- セル5 (225度: 左下 45, 155) -->
              <rect class="e33-cap-cell" data-idx="5" x="38" y="146" width="14" height="18" rx="3" fill="#091b2c" stroke="#1a3d5e" stroke-width="1.5" transform="rotate(225 45 155)" />
              <!-- セル6 (270度: 左 22, 100) -->
              <rect class="e33-cap-cell" data-idx="6" x="15" y="91" width="14" height="18" rx="3" fill="#091b2c" stroke="#1a3d5e" stroke-width="1.5" transform="rotate(270 22 100)" />
              <!-- セル7 (315度: 左上 45, 45) -->
              <rect class="e33-cap-cell" data-idx="7" x="38" y="38" width="14" height="18" rx="3" fill="#091b2c" stroke="#1a3d5e" stroke-width="1.5" transform="rotate(315 45 47)" />
            </g>

            <!-- 各セルから中央Storage Chamberへの内部給電バス配線 -->
            <g class="e33-bus-lines" stroke="#122a42" stroke-width="1" stroke-dasharray="2 3">
              <line x1="100" y1="34" x2="100" y2="65" />
              <line x1="150" y1="52" x2="125" y2="75" />
              <line x1="171" y1="100" x2="135" y2="100" />
              <line x1="150" y1="148" x2="125" y2="125" />
              <line x1="100" y1="166" x2="100" y2="135" />
              <line x1="50" y1="148" x2="75" y2="125" />
              <line x1="29" y1="100" x2="65" y2="100" />
              <line x1="50" y1="52" x2="75" y2="75" />
            </g>

            <!-- 中央Storage Chamber外壁リング & アークガイド -->
            <circle cx="100" cy="100" r="35" fill="#061220" stroke="#132f4c" stroke-width="2" />
            <circle class="e33-storage-ring" cx="100" cy="100" r="35" fill="none" stroke="#00e5ff" stroke-width="2" stroke-dasharray="220" stroke-dashoffset="220" style="opacity:0.6;" />
            <circle class="e33-core-inner-level" cx="100" cy="100" r="28" fill="#0b1e33" stroke="none" />
          </svg>

          <!-- コア中央部 (内部エネルギー蓄積体・CSS radial-gradient) -->
          <div class="e33-core-glow" style="position:absolute;width:44%;height:44%;border-radius:50%;background:radial-gradient(circle, rgba(0,229,255,0.75) 0%, rgba(59,130,246,0.35) 50%, transparent 72%);opacity:0.2;pointer-events:none;"></div>
          
          <div style="position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;z-index:3;">
            <div class="e33-pct-text" style="font-size:clamp(15px, 4.2cqi, 22px);font-weight:800;color:#f8fafc;letter-spacing:-0.5px;text-shadow:0 0 10px rgba(0,229,255,0.7);">0%</div>
            <div class="e33-sub-state" style="font-size:clamp(10px, 2.1cqi, 11px);letter-spacing:1px;color:#94a3b8;font-weight:600;margin-top:1px;">STANDBY</div>
          </div>

          <!-- パルス波リング (単発停止型) -->
          <div class="e33-pulse-ring" style="position:absolute;inset:-4px;border-radius:50%;border:1px solid #00e5ff;opacity:0;pointer-events:none;"></div>
        </div>

        <!-- 状態説明メッセージバナー (1行・高さ抑制・可読性12px以上) -->
        <div class="e33-message-bar" style="padding:clamp(3px, 0.8cqi, 5px) clamp(8px, 1.8cqi, 12px);border-radius:4px;background:rgba(15,23,42,0.85);border:1px solid #1e293b;font-size:clamp(12px, 2.5cqi, 13px);color:#cbd5e1;text-align:center;max-width:96%;flex-shrink:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.2;">
          タップしてエネルギーを充填してください
        </div>
      </div>

      <!-- 下部操作パネル: タップボタン -->
      <div style="position:relative;z-index:3;display:flex;flex-direction:column;gap:4px;border-top:1px solid rgba(0,229,255,0.2);padding-top:clamp(3px, 0.8cqi, 5px);flex-shrink:0;">
        <div style="display:flex;gap:8px;align-items:center;">
          <!-- 手元充填ボタン -->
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
            box-shadow: 0 0 12px rgba(0,229,255,0.2);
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

  // 0〜100% の整数パーセント値
  const pct = Math.min(100, Math.max(0, Math.round(chargeProgress * 100)));

  // --- DOM更新 (全置換せず該当ノードの属性/テキストのみ更新) ---
  const pctText = root.querySelector('.e33-pct-text');
  const subState = root.querySelector('.e33-sub-state');
  const coreGlow = root.querySelector('.e33-core-glow');
  const pulseRing = root.querySelector('.e33-pulse-ring');
  const messageBar = root.querySelector('.e33-message-bar');
  const chargeBtn = root.querySelector('.e33-charge-btn');
  const btnLabel = root.querySelector('.e33-btn-label');
  const statusDot = root.querySelector('.e33-status-dot');
  const conduitFlow = root.querySelector('.e33-conduit-flow');
  const capCells = root.querySelectorAll('.e33-cap-cell');
  const storageRing = root.querySelector('.e33-storage-ring');
  const innerLevel = root.querySelector('.e33-core-inner-level');
  const busLines = root.querySelector('.e33-bus-lines');

  pctText.textContent = `${pct}%`;

  // 8個のCapacitor蓄積セル充填計算 (各セルが順次または蓄積量に応じてアクティブ化)
  // セルの充填順序: 下部コンジット(セル4: 下部180度)から始まり、左右に分岐して上部(セル0)へ満ちる物理的経路
  // 順序マッピング: [4, 3, 5, 2, 6, 1, 7, 0] (下部から上部への充填)
  const cellFillOrder = [4, 3, 5, 2, 6, 1, 7, 0];
  const activeCellCount = Math.floor(chargeProgress * 8); // 0〜8個
  const partialCellFraction = (chargeProgress * 8) - activeCellCount; // 次のセルの充填比率

  // コンジット注入流 (Tap -> Conduit -> Core): 充填中は下から上への移動パルス
  if (isCharging && !reducedMotion) {
    conduitFlow.style.opacity = '1';
    // timeMsに基づく決定論的ダッシュオフセット移動 (毎秒100px相当の上昇流)
    const conduitOffset = ((timeMs * 0.12) % 60);
    conduitFlow.setAttribute('stroke-dashoffset', (-conduitOffset).toFixed(1));
    conduitFlow.setAttribute('stroke', '#00e5ff');
  } else if (isComplete) {
    conduitFlow.style.opacity = '0.4';
    conduitFlow.setAttribute('stroke', '#10b981');
    conduitFlow.setAttribute('stroke-dashoffset', '0');
  } else {
    conduitFlow.style.opacity = '0';
  }

  // 中央Storage Chamber外郭リングの進行
  // 円周長: 2 * PI * 35 ~= 219.91
  const storageCircumference = 219.91;
  const storageOffset = storageCircumference * (1 - chargeProgress);
  storageRing.style.strokeDashoffset = storageOffset.toFixed(2);

  // 8個のCapacitorセルの点灯・蓄積状態更新
  cellFillOrder.forEach((cellIdx, orderIdx) => {
    const cellEl = capCells[cellIdx];
    if (!cellEl) return;

    if (isComplete) {
      // 完了時: 全セルがエメラルドグリーンREADY発光を安定保持
      cellEl.setAttribute('fill', '#064e3b');
      cellEl.setAttribute('stroke', '#10b981');
      cellEl.setAttribute('filter', 'url(#e33-glow-emerald)');
      cellEl.style.opacity = '1';
    } else if (orderIdx < activeCellCount) {
      // 充填済みセル: シアン発光
      cellEl.setAttribute('fill', '#083344');
      cellEl.setAttribute('stroke', '#00e5ff');
      cellEl.setAttribute('filter', 'url(#e33-glow-cyan)');
      cellEl.style.opacity = '1';
    } else if (orderIdx === activeCellCount && isCharging) {
      // 現在充填中のセル: 進行度に応じたブレンド
      const fillAlpha = 0.3 + partialCellFraction * 0.7;
      cellEl.setAttribute('fill', `rgba(8, 51, 68, ${fillAlpha})`);
      cellEl.setAttribute('stroke', '#38bdf8');
      cellEl.setAttribute('filter', partialCellFraction > 0.5 ? 'url(#e33-glow-cyan)' : 'none');
      cellEl.style.opacity = String(fillAlpha);
    } else {
      // 未充填セル: 暗いスタンドバイ外観
      cellEl.setAttribute('fill', '#091b2c');
      cellEl.setAttribute('stroke', '#1a3d5e');
      cellEl.setAttribute('filter', 'none');
      cellEl.style.opacity = '0.5';
    }
  });

  if (isComplete) {
    subState.textContent = 'READY';
    subState.style.color = '#10b981';
    statusDot.style.background = '#10b981';
    statusDot.style.boxShadow = '0 0 10px #10b981';
    storageRing.style.stroke = '#10b981';
    storageRing.style.opacity = '0.9';
    innerLevel.setAttribute('fill', '#064e3b');
    busLines.setAttribute('stroke', '#10b981');
    busLines.style.opacity = '0.5';

    coreGlow.style.background = 'radial-gradient(circle, rgba(16,185,129,0.85) 0%, rgba(5,150,105,0.35) 50%, transparent 72%)';
    coreGlow.style.opacity = reducedMotion ? '0.5' : '0.85';
    pctText.style.textShadow = '0 0 12px rgba(16,185,129,0.85)';

    // 1行の簡潔なメッセージ（Staff誘導の重複を排除し主役コアを潰さない）
    messageBar.textContent = '充填完了：蓄積セル満充填 (準備完了)';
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

    // 完了時パルスリング: 単発停止で固定（リピート脈動を抑え、到達後800msで1回だけ拡散して消灯・静止安定）
    const completeElapsed = timeMs - 3000;
    pulseRing.style.borderColor = '#10b981';
    if (!reducedMotion && completeElapsed >= 0 && completeElapsed < 800) {
      const p = completeElapsed / 800;
      pulseRing.style.opacity = String((1 - p) * 0.7);
      pulseRing.style.transform = `scale(${1 + p * 0.25})`;
    } else {
      pulseRing.style.opacity = '0';
      pulseRing.style.transform = 'scale(1)';
    }
  } else if (isCharging) {
    subState.textContent = 'CHARGING';
    subState.style.color = '#00e5ff';
    statusDot.style.background = '#00e5ff';
    statusDot.style.boxShadow = '0 0 8px #00e5ff';
    storageRing.style.stroke = '#00e5ff';
    storageRing.style.opacity = '0.8';
    innerLevel.setAttribute('fill', '#0c2742');
    busLines.setAttribute('stroke', '#00e5ff');
    busLines.style.opacity = String(0.2 + chargeProgress * 0.4);

    coreGlow.style.background = 'radial-gradient(circle, rgba(0,229,255,0.75) 0%, rgba(59,130,246,0.35) 50%, transparent 72%)';
    coreGlow.style.opacity = String(0.25 + chargeProgress * 0.45);
    pctText.style.textShadow = '0 0 10px rgba(0,229,255,0.7)';
    pulseRing.style.borderColor = '#00e5ff';
    pulseRing.style.opacity = '0';

    messageBar.textContent = `蓄積セル充填中 (${activeCellCount}/8 セル)... お待ちください`;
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
    subState.style.color = '#94a3b8';
    statusDot.style.background = '#00e5ff';
    statusDot.style.boxShadow = '0 0 6px #00e5ff';
    storageRing.style.stroke = '#00e5ff';
    storageRing.style.opacity = '0.3';
    innerLevel.setAttribute('fill', '#071626');
    busLines.setAttribute('stroke', '#122a42');
    busLines.style.opacity = '0.2';

    coreGlow.style.background = 'radial-gradient(circle, rgba(0,229,255,0.75) 0%, rgba(59,130,246,0.35) 50%, transparent 72%)';
    coreGlow.style.opacity = '0.2';
    pctText.style.textShadow = '0 0 10px rgba(0,229,255,0.7)';
    pulseRing.style.borderColor = '#00e5ff';
    pulseRing.style.opacity = '0';

    messageBar.textContent = 'タップしてエネルギーを充填してください';
    messageBar.style.borderColor = '#1e293b';
    messageBar.style.color = '#cbd5e1';

    chargeBtn.removeAttribute('disabled');
    chargeBtn.classList.remove('is-locked');
    chargeBtn.style.background = 'linear-gradient(180deg, #0e2748 0%, #061324 100%)';
    chargeBtn.style.borderColor = '#00e5ff';
    chargeBtn.style.color = '#00e5ff';
    chargeBtn.style.cursor = 'pointer';
    chargeBtn.style.boxShadow = '0 0 12px rgba(0,229,255,0.2)';
    btnLabel.textContent = 'タップして充填開始';
  }
}

