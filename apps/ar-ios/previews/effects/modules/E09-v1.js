/**
 * E09-v1.js
 * 床・Filter認識UI (SwiftUI HUD認識状態のWeb高精度模型)
 *
 * 演出目的:
 *   床・Filter・適用・混色の確認表示で操作結果を理解させるUI。
 *   SCAN判定は無く、game進行/通信には触らない。
 *   研究装置HUDの世界観に統一された視覚情報伝達。
 *
 * 設計仕様:
 *   - viewport: 4/3 aspect-ratio (390px, 768px, 1365px レスポンシブ対応)
 *   - durationMs: 6000, loopHoldMs: 2000
 *   - fixtures: ['unrecognized', 'recognized', 'applied', 'tracking-lost', 'wrong-operation']
 *   - 色依存の排除: BLUE / RED / PURPLE は文字ラベル、多角形輪郭（円/四角/六角）、
 *     ハッチングパターン、およびカラーバッジを併用しアクセシビリティを確保。
 *   - 時間進行 (recognized/applied):
 *       0〜1.0s: 未認識・探索中
 *       1.0s〜: カード認識完了 (CARD_BLUE)、適用ガイド表示
 *       3.0s〜 (applied): 混色/適用完了 (PURPLE)、床下同調完了
 *   - tracking-lost: 「実追跡の代わりfixture」と明示し、復帰手順（端末を床マーカーに向けてください）を指示。
 *   - wrong-operation: 誤操作の原因（不正カードまたは枠外）と次にとるべき具体的操作を提示。
 *   - onAction('apply', {}): recognized状態でのみ発火し、局所タイムライン起動。
 *   - 状態保持: DOMの毎フレーム全再生成を避け、初回初期化＋差分更新で滑らかな挙動を実現。
 *   - deterministic: RAFや内部タイマーを使用せず親からのtimeMsのみで決定論的に描画。
 */

export const durationMs = 6000;
export const loopHoldMs = 2000;
export const fixtures = ['unrecognized', 'recognized', 'applied', 'tracking-lost', 'wrong-operation'];

export function render(host, { timeMs = 0, fixture = 'unrecognized', seed = 1, manual = false, onAction, reducedMotion = false }) {
  let root = host.querySelector('.e09-stage');

  if (!root) {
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
      ">
        <!-- 背景グリッド & レティクル装飾 -->
        <svg class="e09-bg-grid" style="position:absolute;inset:0;width:100%;height:100%;opacity:0.25;pointer-events:none;" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="e09-grid-pat" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#38bdf8" stroke-width="0.75" stroke-dasharray="2,4"/>
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#e09-grid-pat)"/>
          <!-- コーナーガイド -->
          <path d="M 16 36 L 16 16 L 36 16" fill="none" stroke="#38bdf8" stroke-width="2"/>
          <path d="M calc(100% - 16px) 36 L calc(100% - 16px) 16 L calc(100% - 36px) 16" fill="none" stroke="#38bdf8" stroke-width="2"/>
          <path d="M 16 calc(100% - 36px) L 16 calc(100% - 16px) L 36 calc(100% - 16px)" fill="none" stroke="#38bdf8" stroke-width="2"/>
          <path d="M calc(100% - 16px) calc(100% - 36px) L calc(100% - 16px) calc(100% - 16px) L calc(100% - 36px) calc(100% - 16px)" fill="none" stroke="#38bdf8" stroke-width="2"/>
        </svg>

        <!-- 上部研究装置ステータスバー (Machikane HUD準拠) -->
        <header style="
          position: absolute;
          top: 10px;
          left: 12px;
          right: 12px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          background: rgba(10, 20, 35, 0.82);
          border: 1px solid rgba(56, 189, 248, 0.35);
          border-radius: 6px;
          padding: 6px 12px;
          backdrop-filter: blur(4px);
          font-size: clamp(10px, 2.2vw, 13px);
          font-family: monospace;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
          z-index: 10;
        ">
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#00e5ff;box-shadow:0 0 6px #00e5ff;"></span>
            <span style="font-weight:700;letter-spacing:1px;color:#f8fafc;">MACHIKANE OPTICAL HUD</span>
            <span style="color:#64748b;">|</span>
            <span style="color:#94a3b8;font-size:0.85em;">DEV-STATE: OBS-09</span>
          </div>
          <div style="display:flex;align-items:center;gap:12px;">
            <span class="e09-time-readout" style="color:#38bdf8;font-weight:600;">0.00s</span>
            <span class="e09-fixture-badge" style="
              background: #0f172a;
              border: 1px solid #334155;
              padding: 2px 8px;
              border-radius: 4px;
              font-size: 0.85em;
              color: #cbd5e1;
            ">fixture</span>
          </div>
        </header>

        <!-- 中央: 観測ターゲットフレーム & カード状態表示 -->
        <main class="e09-center-view" style="
          position: absolute;
          inset: 48px 12px 64px 12px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          box-sizing: border-box;
          z-index: 5;
        ">
          <!-- スキャン照準ボックス (SVG) -->
          <div style="position:relative;width:min(260px, 58%);aspect-ratio:1;margin-bottom:12px;">
            <svg class="e09-target-svg" viewBox="0 0 200 200" style="width:100%;height:100%;display:block;filter:drop-shadow(0 0 8px rgba(0,229,255,0.2));" xmlns="http://www.w3.org/2000/svg">
              <!-- 外枠ターゲットブラケット -->
              <rect x="20" y="20" width="160" height="160" rx="8" fill="rgba(8, 18, 30, 0.45)" stroke="#1e3a5f" stroke-width="1.5" stroke-dasharray="10, 6"/>
              
              <!-- アニメーション走査線 (deterministic timeMs) -->
              <line class="e09-scanline" x1="24" y1="20" x2="176" y2="20" stroke="#38bdf8" stroke-width="1.5" opacity="0.6"/>

              <!-- 状態別シンボル描画グループ -->
              <g class="e09-symbol-group"></g>
            </svg>

            <!-- 中央ラベル / アイコンHUD -->
            <div class="e09-target-overlay" style="
              position: absolute;
              inset: 0;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              pointer-events: none;
              text-align: center;
            "></div>
          </div>

          <!-- メイン状態メッセージバナー -->
          <div class="e09-status-card" style="
            background: rgba(10, 22, 40, 0.88);
            border: 1px solid rgba(56, 189, 248, 0.4);
            border-radius: 8px;
            padding: 8px 16px;
            max-width: 90%;
            text-align: center;
            box-shadow: 0 4px 16px rgba(0,0,0,0.5);
            transition: border-color 0.2s, background 0.2s;
          ">
            <div class="e09-status-title" style="font-size:clamp(12px, 2.8vw, 15px);font-weight:700;letter-spacing:0.5px;color:#f1f5f9;">
              STATUS INITIALIZING
            </div>
            <div class="e09-status-instruction" style="font-size:clamp(10px, 2.2vw, 12px);color:#94a3b8;margin-top:4px;">
              指示ガイダンス
            </div>
          </div>
        </main>

        <!-- 下部: フィルター・操作トレイ ＆ 「適用」アクションボタン -->
        <footer style="
          position: absolute;
          bottom: 10px;
          left: 12px;
          right: 12px;
          background: rgba(10, 20, 35, 0.88);
          border: 1px solid rgba(56, 189, 248, 0.35);
          border-radius: 6px;
          padding: 8px 14px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
          backdrop-filter: blur(4px);
          z-index: 10;
        ">
          <!-- 認識フィルター状態バッジ群 (形・文字・色の3重複合) -->
          <div class="e09-filter-badges" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <div class="e09-badge-slot e09-slot-floor" style="display:flex;align-items:center;gap:4px;padding:3px 8px;border-radius:4px;background:#0f172a;border:1px solid #334155;font-size:clamp(9px, 2vw, 11px);font-family:monospace;">
              <span class="e09-shape-icon" style="display:inline-block;width:8px;height:8px;border:1.5px solid #94a3b8;background:transparent;"></span>
              <span class="e09-slot-text" style="color:#94a3b8;">FLOOR: PENDING</span>
            </div>
            <div class="e09-badge-slot e09-slot-filter" style="display:flex;align-items:center;gap:4px;padding:3px 8px;border-radius:4px;background:#0f172a;border:1px solid #334155;font-size:clamp(9px, 2vw, 11px);font-family:monospace;">
              <span class="e09-shape-icon-filter" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#475569;"></span>
              <span class="e09-slot-filter-text" style="color:#94a3b8;">FILTER: NONE</span>
            </div>
          </div>

          <!-- 「適用」ボタン (recognized時のみ有効) -->
          <div style="display:flex;align-items:center;gap:8px;">
            <button class="e09-apply-btn" style="
              background: #0284c7;
              color: #ffffff;
              border: 1px solid #38bdf8;
              border-radius: 4px;
              padding: 6px 14px;
              font-size: clamp(10px, 2.2vw, 12px);
              font-weight: 700;
              font-family: monospace;
              letter-spacing: 0.5px;
              cursor: pointer;
              transition: all 0.15s ease;
              box-shadow: 0 0 10px rgba(56, 189, 248, 0.3);
            ">
              適用 [APPLY]
            </button>
          </div>
        </footer>
      </div>
    `;

    root = host.querySelector('.e09-stage');

    // 操作ハンドラ登録 (最新のクロージャ参照を保持)
    const btn = root.querySelector('.e09-apply-btn');
    btn.addEventListener('click', () => {
      const st = root._stateSnapshot;
      if (!st) return;
      // recognized状態でのみ有効
      if (st.fixture === 'recognized' && (st.timeMs >= 1000 || st.manual)) {
        if (root._onActionHandler) {
          root._onActionHandler('apply', {
            effectId: 'E09',
            filter: 'BLUE',
            triggerTimeMs: st.timeMs,
            targetPortal: 'FLOOR_A1'
          });
        }
        // 局所フィードバック
        btn.textContent = '適用中...';
        btn.style.background = '#0369a1';
        setTimeout(() => {
          if (btn) btn.textContent = '適用済 [DONE]';
        }, 300);
      }
    });
  }

  // 最新状態スナップショット保存
  root._stateSnapshot = { timeMs, fixture, seed, manual };
  root._onActionHandler = onAction;

  // DOM要素キャッシュ
  const timeReadout = root.querySelector('.e09-time-readout');
  const fixtureBadge = root.querySelector('.e09-fixture-badge');
  const scanline = root.querySelector('.e09-scanline');
  const symbolGroup = root.querySelector('.e09-symbol-group');
  const statusCard = root.querySelector('.e09-status-card');
  const statusTitle = root.querySelector('.e09-status-title');
  const statusInstruction = root.querySelector('.e09-status-instruction');
  const slotFloor = root.querySelector('.e09-slot-floor');
  const slotFilter = root.querySelector('.e09-slot-filter');
  const applyBtn = root.querySelector('.e09-apply-btn');

  // 時間表示更新
  timeReadout.textContent = `${(timeMs / 1000).toFixed(2)}s`;
  fixtureBadge.textContent = fixture;

  // 走査線のdeterministic上下走査 (2.0s周期)
  if (!reducedMotion) {
    const scanPeriod = 2000;
    const norm = (timeMs % scanPeriod) / scanPeriod;
    const yPos = 24 + 152 * (norm < 0.5 ? norm * 2 : (1 - norm) * 2);
    scanline.setAttribute('y1', yPos.toFixed(1));
    scanline.setAttribute('y2', yPos.toFixed(1));
    scanline.style.display = 'block';
  } else {
    scanline.style.display = 'none';
  }

  // -------------------------------------------------------------
  // Fixture・時間進行に応じた状態分岐レンダリング
  // -------------------------------------------------------------

  if (fixture === 'unrecognized') {
    // 1. 未認識 (unrecognized)
    // 床未認識、カード未提示。探索中ガイダンス
    statusCard.style.borderColor = 'rgba(56, 189, 248, 0.3)';
    statusCard.style.background = 'rgba(10, 22, 40, 0.88)';
    statusTitle.textContent = '観測対象を探索中 [SCANNING]';
    statusTitle.style.color = '#38bdf8';
    statusInstruction.textContent = '床の観測マーカーまたはフィルターカードをカメラの枠内に収めてください';

    // SVGシンボル: 探索用点線円
    symbolGroup.innerHTML = `
      <circle cx="100" cy="100" r="48" fill="none" stroke="#38bdf8" stroke-width="1.5" stroke-dasharray="4,6" opacity="0.6"/>
      <path d="M 90 100 L 110 100 M 100 90 L 100 110" stroke="#38bdf8" stroke-width="1.5" opacity="0.8"/>
    `;

    // 下部トレイ状態
    slotFloor.style.borderColor = '#334155';
    slotFloor.querySelector('.e09-slot-text').textContent = 'FLOOR: SEARCHING';
    slotFloor.querySelector('.e09-slot-text').style.color = '#64748b';
    slotFilter.style.borderColor = '#334155';
    slotFilter.querySelector('.e09-slot-filter-text').textContent = 'FILTER: NONE';
    slotFilter.querySelector('.e09-slot-filter-text').style.color = '#64748b';
    slotFilter.querySelector('.e09-shape-icon-filter').style.background = '#475569';

    // ボタン無効化
    applyBtn.style.opacity = '0.35';
    applyBtn.style.pointerEvents = 'none';
    applyBtn.style.background = '#1e293b';
    applyBtn.style.borderColor = '#334155';
    applyBtn.style.boxShadow = 'none';
    applyBtn.textContent = '適用 [未認識]';
  }

  else if (fixture === 'recognized') {
    // 2. カード認識 (recognized)
    // 0〜1.0s: 認識処理中 → 1.0s以降: 認識完了 (BLUEカード確定、適用指示)
    const isReady = timeMs >= 1000 || manual;

    if (!isReady) {
      // 0〜1.0s 認識遷移中
      const p = Math.min(1, timeMs / 1000);
      statusCard.style.borderColor = '#0284c7';
      statusTitle.textContent = `カード認識処理中... [${Math.round(p * 100)}%]`;
      statusTitle.style.color = '#38bdf8';
      statusInstruction.textContent = '光学シグネチャを照合しています。端末を静止させてください';

      symbolGroup.innerHTML = `
        <circle cx="100" cy="100" r="40" fill="none" stroke="#0284c7" stroke-width="2" stroke-dasharray="${(p * 250).toFixed(1)}, 300"/>
        <text x="100" y="105" text-anchor="middle" fill="#38bdf8" font-size="12" font-family="monospace" font-weight="bold">IDENTIFYING</text>
      `;

      applyBtn.style.opacity = '0.4';
      applyBtn.style.pointerEvents = 'none';
      applyBtn.textContent = '照合中...';
    } else {
      // 1.0s〜 認識完了: BLUE Filter 提示
      // 色に頼らない設計: 「BLUE」「青」「円形アイコン」「二重実線」で明示
      statusCard.style.borderColor = '#38bdf8';
      statusCard.style.background = 'rgba(12, 34, 64, 0.92)';
      statusTitle.innerHTML = `<span style="color:#60a5fa;display:inline-flex;align-items:center;gap:6px;"><svg width="12" height="12" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#3b82f6" stroke="#93c5fd" stroke-width="1.5"/></svg>BLUE FILTER 認識完了 [READY]</span>`;
      statusInstruction.textContent = '光学青色フィルターを検出しました。「適用」を押して地下物質へ同調してください';

      symbolGroup.innerHTML = `
        <!-- 青フィルターシンボル (円形二重輪郭 + ハッチング) -->
        <circle cx="100" cy="100" r="50" fill="rgba(37, 99, 235, 0.2)" stroke="#3b82f6" stroke-width="2.5"/>
        <circle cx="100" cy="100" r="42" fill="none" stroke="#60a5fa" stroke-width="1.5" stroke-dasharray="6,3"/>
        <text x="100" y="96" text-anchor="middle" fill="#ffffff" font-size="15" font-family="monospace" font-weight="900" letter-spacing="1">BLUE</text>
        <text x="100" y="114" text-anchor="middle" fill="#93c5fd" font-size="10" font-family="monospace">450nm OPTICAL</text>
      `;

      // 下部トレイ
      slotFloor.style.borderColor = '#0284c7';
      slotFloor.querySelector('.e09-slot-text').textContent = 'FLOOR: LOCKED (A1)';
      slotFloor.querySelector('.e09-slot-text').style.color = '#38bdf8';
      slotFilter.style.borderColor = '#3b82f6';
      slotFilter.querySelector('.e09-slot-filter-text').textContent = 'FILTER: BLUE (認識済)';
      slotFilter.querySelector('.e09-slot-filter-text').style.color = '#60a5fa';
      slotFilter.querySelector('.e09-shape-icon-filter').style.background = '#3b82f6';
      slotFilter.querySelector('.e09-shape-icon-filter').style.boxShadow = '0 0 6px #3b82f6';

      // 適用ボタン有効化
      applyBtn.style.opacity = '1';
      applyBtn.style.pointerEvents = 'auto';
      applyBtn.style.background = '#0284c7';
      applyBtn.style.borderColor = '#38bdf8';
      applyBtn.style.boxShadow = '0 0 12px rgba(56, 189, 248, 0.6)';
      applyBtn.textContent = '適用 [APPLY]';
    }
  }

  else if (fixture === 'applied') {
    // 3. 適用済み / 混色状態 (applied)
    // 0〜3.0s: BLUE適用状態 → 3.0s以降: 混色(PURPLE)完了状態の遷移
    const isPurpleMixed = timeMs >= 3000;

    if (!isPurpleMixed) {
      // 0〜3.0s: BLUE適用中
      statusCard.style.borderColor = '#2563eb';
      statusCard.style.background = 'rgba(15, 30, 55, 0.92)';
      statusTitle.innerHTML = `<span style="color:#60a5fa;">BLUE FILTER 適用中 [ACTIVE]</span>`;
      statusInstruction.textContent = '青色波長同調中。さらにREDフィルターを提示すると混色（PURPLE）が可能です';

      symbolGroup.innerHTML = `
        <circle cx="100" cy="100" r="52" fill="rgba(37, 99, 235, 0.3)" stroke="#3b82f6" stroke-width="2.5"/>
        <text x="100" y="96" text-anchor="middle" fill="#ffffff" font-size="14" font-family="monospace" font-weight="800">APPLIED: BLUE</text>
        <text x="100" y="114" text-anchor="middle" fill="#93c5fd" font-size="10" font-family="monospace">地下結晶 3層模様同調中</text>
      `;

      slotFilter.style.borderColor = '#2563eb';
      slotFilter.querySelector('.e09-slot-filter-text').textContent = 'FILTER: BLUE (適用中)';
      slotFilter.querySelector('.e09-slot-filter-text').style.color = '#60a5fa';
      slotFilter.querySelector('.e09-shape-icon-filter').style.background = '#2563eb';
    } else {
      // 3.0s〜: PURPLE混色完了
      // 色に頼らない設計: 「PURPLE」「六角形シンボル」「二重輪郭」「混色完了ラベル」
      statusCard.style.borderColor = '#a855f7';
      statusCard.style.background = 'rgba(35, 15, 55, 0.92)';
      statusTitle.innerHTML = `<span style="color:#c084fc;display:inline-flex;align-items:center;gap:6px;"><svg width="12" height="12" viewBox="0 0 10 10"><polygon points="5,1 9,3 9,7 5,9 1,7 1,3" fill="#a855f7" stroke="#e9d5ff" stroke-width="1.5"/></svg>PURPLE 混色同調完了 [MIXED]</span>`;
      statusInstruction.textContent = 'BLUE＋REDの波長合成に成功。未知物質の深層レイヤーが活性化しました';

      symbolGroup.innerHTML = `
        <!-- 六角形混色シンボル -->
        <polygon points="100,45 145,72 145,128 100,155 55,128 55,72" fill="rgba(168, 85, 247, 0.25)" stroke="#c084fc" stroke-width="2.5"/>
        <polygon points="100,53 138,76 138,124 100,147 62,124 62,76" fill="none" stroke="#e9d5ff" stroke-width="1.5" stroke-dasharray="5,4"/>
        <text x="100" y="95" text-anchor="middle" fill="#ffffff" font-size="14" font-family="monospace" font-weight="900" letter-spacing="1">PURPLE</text>
        <text x="100" y="112" text-anchor="middle" fill="#e9d5ff" font-size="10" font-family="monospace">BLUE + RED SYNTHESIS</text>
      `;

      slotFilter.style.borderColor = '#a855f7';
      slotFilter.querySelector('.e09-slot-filter-text').textContent = 'FILTER: PURPLE (混色完了)';
      slotFilter.querySelector('.e09-slot-filter-text').style.color = '#c084fc';
      slotFilter.querySelector('.e09-shape-icon-filter').style.background = '#a855f7';
      slotFilter.querySelector('.e09-shape-icon-filter').style.boxShadow = '0 0 8px #a855f7';
    }

    applyBtn.style.opacity = '0.5';
    applyBtn.style.pointerEvents = 'none';
    applyBtn.style.background = '#334155';
    applyBtn.style.borderColor = '#475569';
    applyBtn.style.boxShadow = 'none';
    applyBtn.textContent = '適用済 [ACTIVE]';
  }

  else if (fixture === 'tracking-lost') {
    // 4. トラッキング喪失 (tracking-lost)
    // 実追跡の代わりfixtureと明記、復帰手順を提示
    statusCard.style.borderColor = '#f59e0b';
    statusCard.style.background = 'rgba(40, 25, 8, 0.92)';
    statusTitle.innerHTML = `<span style="color:#fbbf24;display:inline-flex;align-items:center;gap:6px;">⚠️ トラッキング中断 [TRACKING LOST]</span>`;
    statusInstruction.innerHTML = `<strong>【実追跡代行fixture】</strong> 端末を床のマーカー（80cm走査域内）へ向けて静止させてください`;

    symbolGroup.innerHTML = `
      <rect x="50" y="50" width="100" height="100" rx="6" fill="rgba(245, 158, 11, 0.15)" stroke="#f59e0b" stroke-width="2" stroke-dasharray="8,6"/>
      <path d="M 70 70 L 130 130 M 130 70 L 70 130" stroke="#f59e0b" stroke-width="2" stroke-linecap="round"/>
      <text x="100" y="165" text-anchor="middle" fill="#fbbf24" font-size="11" font-family="monospace" font-weight="bold">TARGET OUT OF FRAME</text>
    `;

    slotFloor.style.borderColor = '#f59e0b';
    slotFloor.querySelector('.e09-slot-text').textContent = 'FLOOR: LOST';
    slotFloor.querySelector('.e09-slot-text').style.color = '#fbbf24';

    applyBtn.style.opacity = '0.35';
    applyBtn.style.pointerEvents = 'none';
    applyBtn.style.background = '#1e293b';
    applyBtn.textContent = '復帰待機中...';
  }

  else if (fixture === 'wrong-operation') {
    // 5. 誤操作・条件不一致 (wrong-operation)
    // 誤操作の理由と次の具体的対処を提示
    statusCard.style.borderColor = '#ef4444';
    statusCard.style.background = 'rgba(45, 12, 12, 0.92)';
    statusTitle.innerHTML = `<span style="color:#f87171;display:inline-flex;align-items:center;gap:6px;">✕ 認識エラー [INVALID OPERATION]</span>`;
    statusInstruction.innerHTML = `未登録カード、または距離が近すぎます。<strong style="color:#fca5a5;">指定カードを枠内に収め、30cm以上離してください</strong>`;

    symbolGroup.innerHTML = `
      <circle cx="100" cy="100" r="48" fill="rgba(239, 68, 68, 0.18)" stroke="#ef4444" stroke-width="2"/>
      <line x1="75" y1="75" x2="125" y2="125" stroke="#ef4444" stroke-width="3" stroke-linecap="round"/>
      <line x1="125" y1="75" x2="75" y2="125" stroke="#ef4444" stroke-width="3" stroke-linecap="round"/>
      <text x="100" y="162" text-anchor="middle" fill="#f87171" font-size="10" font-family="monospace">RESETTING SENSOR...</text>
    `;

    slotFilter.style.borderColor = '#ef4444';
    slotFilter.querySelector('.e09-slot-filter-text').textContent = 'FILTER: REJECTED';
    slotFilter.querySelector('.e09-slot-filter-text').style.color = '#f87171';

    applyBtn.style.opacity = '0.35';
    applyBtn.style.pointerEvents = 'none';
    applyBtn.style.background = '#1e293b';
    applyBtn.textContent = '再提示待ち';
  }
}
