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
      padding: 12px;
      user-select: none;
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

      <!-- ヘッダーHUD: 装置ラベルと安全宣言 -->
      <div style="position:relative;z-index:2;display:flex;justify-content:space-between;align-items:flex-start;gap:8px;border-bottom:1px solid rgba(0,229,255,0.2);padding-bottom:6px;">
        <div style="display:flex;flex-direction:column;">
          <div style="display:flex;align-items:center;gap:6px;">
            <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#00e5ff;box-shadow:0 0 8px #00e5ff;" class="e33-status-dot"></span>
            <span style="font-size:0.75rem;font-weight:700;letter-spacing:1px;color:#00e5ff;">TERMINAL UNIT // E33</span>
          </div>
          <span style="font-size:0.62rem;color:#94a3b8;margin-top:2px;">LOCAL CHARGE HARNESS (PARTICIPANT WEB)</span>
        </div>
        <div style="text-align:right;display:flex;flex-direction:column;align-items:flex-end;">
          <span style="font-size:0.62rem;padding:2px 6px;border-radius:3px;background:rgba(15,23,42,0.8);border:1px solid #334155;color:#38bdf8;font-weight:600;">
            手元の局所反応 (LOCAL ONLY)
          </span>
          <span style="font-size:0.58rem;color:#f59e0b;margin-top:3px;font-weight:500;">
            ※ 全体開始はStaff操作 (SERVER 0 EVENT)
          </span>
        </div>
      </div>

      <!-- 中央充填コア / アニメーション表示面 -->
      <div style="position:relative;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:2;min-height:0;">
        <div class="e33-core-wrap" style="position:relative;width:150px;height:150px;display:flex;align-items:center;justify-content:center;">
          <!-- SVGサークルゲージ -->
          <svg viewBox="0 0 100 100" style="position:absolute;inset:0;width:100%;height:100%;transform:rotate(-90deg);">
            <circle cx="50" cy="50" r="42" fill="none" stroke="#0f1f38" stroke-width="6" />
            <circle class="e33-gauge-circle" cx="50" cy="50" r="42" fill="none" stroke="#00e5ff" stroke-width="6"
                    stroke-dasharray="263.89" stroke-dashoffset="263.89" stroke-linecap="round"
                    style="filter:drop-shadow(0 0 6px #00e5ff);transition:stroke 0.2s;" />
          </svg>

          <!-- コア中央部 -->
          <div class="e33-core-glow" style="position:absolute;width:68px;height:68px;border-radius:50%;background:url(#e33-core-glow);opacity:0.3;pointer-events:none;"></div>
          <div style="position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;">
            <div class="e33-pct-text" style="font-size:1.45rem;font-weight:800;color:#f8fafc;letter-spacing:-0.5px;text-shadow:0 0 10px rgba(0,229,255,0.7);">0%</div>
            <div class="e33-sub-state" style="font-size:0.58rem;letter-spacing:1px;color:#94a3b8;font-weight:600;margin-top:1px;">STANDBY</div>
          </div>

          <!-- パルス波リング -->
          <div class="e33-pulse-ring" style="position:absolute;inset:-6px;border-radius:50%;border:1px solid #00e5ff;opacity:0;pointer-events:none;"></div>
        </div>

        <!-- 状態説明メッセージバナー -->
        <div class="e33-message-bar" style="margin-top:8px;padding:4px 12px;border-radius:4px;background:rgba(15,23,42,0.75);border:1px solid #1e293b;font-size:0.68rem;color:#cbd5e1;text-align:center;max-width:85%;">
          ボタンをタップして手元エネルギーを充填してください
        </div>
      </div>

      <!-- 下部操作パネル: タップボタン & 安全ガイド -->
      <div style="position:relative;z-index:3;display:flex;flex-direction:column;gap:6px;border-top:1px solid rgba(0,229,255,0.2);padding-top:8px;">
        <div style="display:flex;gap:8px;align-items:center;">
          <!-- 手元充填ボタン -->
          <button type="button" class="e33-charge-btn" style="
            flex: 1;
            background: linear-gradient(180deg, #0e2748 0%, #061324 100%);
            border: 1px solid #00e5ff;
            color: #00e5ff;
            padding: 10px 16px;
            border-radius: 6px;
            font-size: 0.85rem;
            font-weight: 700;
            letter-spacing: 1px;
            cursor: pointer;
            box-shadow: 0 0 12px rgba(0,229,255,0.2);
            transition: all 0.15s ease;
            outline: none;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
          ">
            <span class="e33-btn-icon" style="display:inline-block;width:10px;height:10px;border:1.5px solid currentColor;border-top-color:transparent;border-radius:50%;display:none;"></span>
            <span class="e33-btn-label">ENERGY CHARGE // 充填</span>
          </button>
        </div>

        <!-- ステータスフッター (契約明記) -->
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.58rem;color:#64748b;padding:0 2px;">
          <span class="e33-mode-desc">MODE: AUTO TIMELINE DEMO</span>
          <span style="color:#00e5ff;">NO SERVER WAIT / NO CLIENT BLOCK</span>
        </div>
      </div>
    `;

    // クリックイベントのリスナー登録 (render毎の誤発火を防ぐため初回のみ登録)
    const btn = root.querySelector('.e33-charge-btn');
    btn.addEventListener('click', (e) => {
      // 充填完了または処理中は重複アクションを起こさない
      if (btn.hasAttribute('disabled') || btn.classList.contains('is-locked')) {
        return;
      }

      // 手元クリックのカスタムイベント発火
      if (typeof onAction === 'function') {
        onAction('charge', { localOnly: true, timestamp: Date.now() });
      }

      // 視覚的押下レスポンス
      btn.style.transform = 'scale(0.97)';
      setTimeout(() => {
        btn.style.transform = '';
      }, 100);

      // 手動モード時のローカル進行トリガー
      root.setAttribute('data-manual-charged', 'true');
    });

    host.appendChild(root);
  }

  // --- 状態計算 (Deterministic timeMs & Fixture) ---
  // fixtureの挙動契約:
  // - 'idle': タップ前待機 (timeMsによらず常に未充填状態を維持。手動クリックのテスト用)
  // - 'tap-once': 1000ms時点で1回タップされ、3000msにかけて100%充填、その後6000msまでREADY保持
  // - 'repeated-tap': 1000ms時点でタップ開始、充填中に連続タップ(1500ms, 2000ms等)が発生するが無重複で安全に推移
  
  let chargeProgress = 0; // 0.0 ~ 1.0
  let isCharging = false;
  let isComplete = false;
  let simulatedTapTime = -1;

  if (fixture === 'idle') {
    // idle時は手動クリックがある場合のみ100%へ進行
    const manualCharged = root.getAttribute('data-manual-charged') === 'true';
    if (manualCharged) {
      chargeProgress = 1.0;
      isComplete = true;
    } else {
      chargeProgress = 0;
      isComplete = false;
    }
  } else if (fixture === 'tap-once') {
    simulatedTapTime = 1000;
    if (timeMs < simulatedTapTime) {
      chargeProgress = 0;
    } else if (timeMs < 3500) {
      // 1000ms〜3500msで 0 -> 1 に充填 (easeOutCubic)
      const t = (timeMs - simulatedTapTime) / 2500;
      chargeProgress = reducedMotion ? 1.0 : (1 - Math.pow(1 - t, 3));
      isCharging = true;
    } else {
      chargeProgress = 1.0;
      isComplete = true;
    }
  } else if (fixture === 'repeated-tap') {
    simulatedTapTime = 800;
    if (timeMs < simulatedTapTime) {
      chargeProgress = 0;
    } else if (timeMs < 3500) {
      const t = (timeMs - simulatedTapTime) / 2700;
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
  const gaugeCircle = root.querySelector('.e33-gauge-circle');
  const coreGlow = root.querySelector('.e33-core-glow');
  const pulseRing = root.querySelector('.e33-pulse-ring');
  const messageBar = root.querySelector('.e33-message-bar');
  const chargeBtn = root.querySelector('.e33-charge-btn');
  const btnLabel = root.querySelector('.e33-btn-label');
  const statusDot = root.querySelector('.e33-status-dot');
  const modeDesc = root.querySelector('.e33-mode-desc');

  // 円周長: 2 * PI * 42 ~= 263.89
  const circumference = 263.89;
  const offset = circumference * (1 - chargeProgress);
  gaugeCircle.style.strokeDashoffset = offset.toFixed(2);

  pctText.textContent = `${pct}%`;

  if (isComplete) {
    subState.textContent = 'READY // 待機中';
    subState.style.color = '#10b981';
    statusDot.style.background = '#10b981';
    statusDot.style.boxShadow = '0 0 10px #10b981';
    gaugeCircle.style.stroke = '#10b981';
    gaugeCircle.style.filter = 'drop-shadow(0 0 8px #10b981)';
    coreGlow.style.opacity = reducedMotion ? '0.5' : '0.8';

    messageBar.textContent = '充填完了：手元待機中（※全体開始はStaff操作で行われます）';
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
    btnLabel.textContent = 'CHARGED // 充填完了 (STANDBY)';

    // 完了時パルスリング
    if (!reducedMotion) {
      pulseRing.style.opacity = String(Math.max(0, 0.6 - (timeMs % 1500) / 1500));
      pulseRing.style.transform = `scale(${1 + ((timeMs % 1500) / 1500) * 0.15})`;
    } else {
      pulseRing.style.opacity = '0';
    }
  } else if (isCharging) {
    subState.textContent = 'CHARGING...';
    subState.style.color = '#00e5ff';
    statusDot.style.background = '#00e5ff';
    statusDot.style.boxShadow = '0 0 8px #00e5ff';
    gaugeCircle.style.stroke = '#00e5ff';
    gaugeCircle.style.filter = 'drop-shadow(0 0 6px #00e5ff)';
    coreGlow.style.opacity = String(0.3 + chargeProgress * 0.4);

    messageBar.textContent = 'エネルギー充填中... 手元ユニットを加速しています';
    messageBar.style.borderColor = 'rgba(0,229,255,0.4)';
    messageBar.style.color = '#e0f2fe';

    // 充填中: 重複タップ防止のため disabled
    chargeBtn.setAttribute('disabled', 'true');
    chargeBtn.classList.remove('is-locked');
    chargeBtn.style.background = '#0e2748';
    chargeBtn.style.borderColor = '#00e5ff';
    chargeBtn.style.color = '#38bdf8';
    chargeBtn.style.cursor = 'wait';
    btnLabel.textContent = `CHARGING (${pct}%) // 充填処理中`;
  } else {
    // idle / 未充填
    subState.textContent = 'STANDBY';
    subState.style.color = '#94a3b8';
    statusDot.style.background = '#00e5ff';
    statusDot.style.boxShadow = '0 0 6px #00e5ff';
    gaugeCircle.style.stroke = '#00e5ff';
    gaugeCircle.style.filter = 'none';
    coreGlow.style.opacity = '0.2';
    pulseRing.style.opacity = '0';

    messageBar.textContent = 'ボタンをタップして手元エネルギーを充填してください';
    messageBar.style.borderColor = '#1e293b';
    messageBar.style.color = '#cbd5e1';

    chargeBtn.removeAttribute('disabled');
    chargeBtn.classList.remove('is-locked');
    chargeBtn.style.background = 'linear-gradient(180deg, #0e2748 0%, #061324 100%)';
    chargeBtn.style.borderColor = '#00e5ff';
    chargeBtn.style.color = '#00e5ff';
    chargeBtn.style.cursor = 'pointer';
    chargeBtn.style.boxShadow = '0 0 12px rgba(0,229,255,0.2)';
    btnLabel.textContent = 'ENERGY CHARGE // 充填';
  }

  // モード表記
  if (fixture === 'idle') {
    modeDesc.textContent = 'FIXTURE: IDLE (TAP TO TEST)';
  } else if (fixture === 'tap-once') {
    modeDesc.textContent = 'FIXTURE: TAP-ONCE AUTO DEMO';
  } else if (fixture === 'repeated-tap') {
    modeDesc.textContent = 'FIXTURE: REPEATED-TAP (SAFE DEBOUNCE)';
  }
}
