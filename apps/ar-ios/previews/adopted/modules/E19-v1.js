// dist/modules/E19-v1.js
// E19: 観測レティクル・照準HUD (SwiftUI HUD / RealityKit 観測装置 Browser模型)
//
// 演出目的:
//   実mesh物質を主役に、観測レティクル、現在の方位(AZ)・仰角(EL)・距離(DIST)、
//   適用Filter、信号状態、およびSCAN押下判定結果を明瞭に伝える研究装置HUD。
//   現在値のみを表示し正解値を常時教えない。45度・1.1mは制作確認用fixture。
//   ホールド自動成功は行わず、SCANボタン押下時のみ正誤を確定。
//   gallery標準4:3 stage (332x249, 390x292.5) において上下HUDとscene/reticleが重ならないよう、
//   測定したsafe area中間へsceneとreticleを同一中心で配置する。
//
// 契約:
//   export const fixtures = ['timeline', 'ready', 'correct', 'wrong', 'tracking-lost', 'stale'];
//   export const durationMs = 6000;
//   export const loopHoldMs = 2000;
//   export function render(host, { timeMs, fixture, seed, manual, onAction, reducedMotion });
//   export function dispose(host);

import { createE19Surface } from '/modules/E19-surface.js';

export const fixtures = [
  'timeline',
  'ready',
  'correct',
  'wrong',
  'tracking-lost',
  'stale'
];

export const durationMs = 6000;
export const loopHoldMs = 2000;

// hostごとの独立インスタンス管理
const mountInstances = new WeakMap();

const BG_COLOR = '#030712';

// Filter canonical SVG icons matching E04 / E07 specifications
const FILTER_SVGS = {
  BLUE: `<svg width="12" height="12" viewBox="0 0 16 16" style="display:inline-block;vertical-align:middle;flex-shrink:0;"><path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="currentColor"/></svg>`,
  RED: `<svg width="12" height="12" viewBox="0 0 16 16" style="display:inline-block;vertical-align:middle;flex-shrink:0;"><path d="M4.7 2.3 11.3 2.3 14.5 8 11.3 13.7 4.7 13.7 1.5 8Z" fill="currentColor"/></svg>`,
  PURPLE: `<svg width="12" height="12" viewBox="0 0 16 16" style="display:inline-block;vertical-align:middle;flex-shrink:0;"><path d="M4.7 2.3 11.3 2.3 14.5 8 11.3 13.7 4.7 13.7 1.5 8Z" fill="currentColor"/></svg>`,
  NONE: `<svg width="12" height="12" viewBox="0 0 16 16" style="display:inline-block;vertical-align:middle;flex-shrink:0;"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2.5 2"/></svg>`
};

/**
 * hostRootに対する初期マウント
 */
function ensureMounted(hostRoot) {
  let inst = mountInstances.get(hostRoot);
  if (inst) return inst;

  hostRoot.style.position = 'relative';
  hostRoot.style.background = BG_COLOR;
  hostRoot.style.overflow = 'hidden';
  hostRoot.style.userSelect = 'none';

  // 1. 物質サーフェス用コンテナ (背面)
  const surfaceHost = document.createElement('div');
  surfaceHost.className = 'e19-surface-host';
  surfaceHost.style.cssText = 'position:absolute;pointer-events:none;z-index:1;aspect-ratio:4/3;overflow:hidden;';
  hostRoot.appendChild(surfaceHost);

  let surface = null;
  try {
    surface = createE19Surface(surfaceHost);
  } catch (err) {
    surfaceHost.remove();
    throw err;
  }

  // 2. 中央静的レティクル (外周分割弧1本 + 4短tickのみ、sceneと同位置・同サイズで配置)
  const reticleContainer = document.createElement('div');
  reticleContainer.className = 'e19-center-reticle';
  reticleContainer.style.cssText = 'position:absolute;pointer-events:none;z-index:2;display:flex;align-items:center;justify-content:center;';
  reticleContainer.innerHTML = `
    <svg class="e19-reticle-svg" viewBox="-160 -120 320 240" style="
      width: 100%;
      height: 100%;
      overflow: visible;
    ">
      <!-- 外周分割弧1本 (鉱石シルエット外側 正規化半径約0.49の外周楕円 rx=157 ry=118) -->
      <ellipse class="e19-ring-outer" cx="0" cy="0" rx="157" ry="118" fill="none" stroke="#38bdf8" stroke-width="1.2" stroke-dasharray="16 16" stroke-opacity="0.65"/>

      <!-- 4方位の短い外周tick (上y=-124..-118, 下118..124, 左x=-165..-157, 右157..165) -->
      <line class="e19-tick-t" x1="0" y1="-124" x2="0" y2="-118" stroke="#38bdf8" stroke-width="1.5" stroke-opacity="0.8"/>
      <line class="e19-tick-b" x1="0" y1="118" x2="0" y2="124" stroke="#38bdf8" stroke-width="1.5" stroke-opacity="0.8"/>
      <line class="e19-tick-l" x1="-165" y1="0" x2="-157" y2="0" stroke="#38bdf8" stroke-width="1.5" stroke-opacity="0.8"/>
      <line class="e19-tick-r" x1="157" y1="0" x2="165" y2="0" stroke="#38bdf8" stroke-width="1.5" stroke-opacity="0.8"/>
    </svg>
  `;
  hostRoot.appendChild(reticleContainer);

  // 3. HUDコンテナ (最前面)
  const hud = document.createElement('div');
  hud.className = 'e19-hud';
  hud.style.cssText = `
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 3;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 6px 8px;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'SF Pro Display', monospace, sans-serif;
    color: #e2e8f0;
    container-type: inline-size;
  `;

  // HTML構造: 4:3 stageでも上下被りを防ぐタイトなパディング、テキスト最小12px保証
  hud.innerHTML = `
    <!-- 上部ヘッダー (Filter / 信号状態 1行) -->
    <header class="e19-top-bar" style="
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      width: 100%;
      box-sizing: border-box;
    ">
      <!-- フィルターバッジ (正規SVG形 + 文字) -->
      <div class="e19-filter-badge" style="
        background: rgba(15, 23, 42, 0.88);
        border: 1px solid #38bdf8;
        color: #38bdf8;
        padding: 2px 7px;
        border-radius: 4px;
        font-size: 12px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        white-space: nowrap;
        line-height: 1.2;
      ">
        <span class="e19-filter-icon">${FILTER_SVGS.BLUE}</span>
        <span class="e19-filter-text">FILTER: BLUE</span>
      </div>

      <!-- 信号状態バッジ (正常 / 更新遅延 / 追跡中断) -->
      <div class="e19-signal-badge" style="
        background: rgba(15, 23, 42, 0.88);
        border: 1px solid #38bdf8;
        color: #7dd3fc;
        padding: 2px 7px;
        border-radius: 4px;
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.03em;
        white-space: nowrap;
        line-height: 1.2;
      ">信号状態: 正常</div>
    </header>

    <!-- 下部コンパクトトレイ (現在AZ/EL/DISTと短状態・SCAN操作) -->
    <footer class="e19-bottom-tray" style="
      display: flex;
      flex-direction: column;
      gap: 4px;
      z-index: 5;
      width: 100%;
      box-sizing: border-box;
    ">
      <!-- 観測現在値パネル (現在値責務維持、セパレータ省略で332幅に1行収容) -->
      <div class="e19-coords-bar" style="
        background: rgba(15, 23, 42, 0.88);
        border: 1px solid #334155;
        border-radius: 4px;
        padding: 3px 6px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 4px;
        font-family: monospace;
        font-size: 12px;
        color: #94a3b8;
        line-height: 1.2;
      ">
        <span class="e19-val-coords">AZ+45.0° EL+45.0° DIST1.10m</span>
        <span class="e19-fixture-note" style="color:#64748b; font-size:12px;">[比較設定]</span>
      </div>

      <!-- 短状態 & SCAN操作ボタン (折り返し許可で全文可読) -->
      <div class="e19-action-bar" style="
        background: rgba(15, 23, 42, 0.92);
        border: 1px solid #334155;
        border-radius: 4px;
        padding: 3px 6px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        min-height: 28px;
      ">
        <!-- 短状態/対処表示 (topとの重複なし、最小12px) -->
        <div class="e19-status-block" style="
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 4px;
          font-size: 12px;
          font-weight: 600;
          color: #f1f5f9;
          line-height: 1.25;
        ">
          <span class="e19-status-state">観測待機</span>
          <span style="color:#475569;">/</span>
          <span class="e19-status-sub" style="color:#94a3b8; font-weight:400;">SCANで観測</span>
        </div>

        <!-- SCAN操作ボタン (ポインター有効) -->
        <div style="pointer-events: auto; flex-shrink: 0;">
          <button class="e19-scan-btn" style="
            background: #0284c7;
            color: #ffffff;
            border: 1px solid #38bdf8;
            border-radius: 4px;
            padding: 3px 10px;
            font-size: 12px;
            font-weight: 700;
            font-family: monospace;
            letter-spacing: 0.05em;
            cursor: pointer;
            outline: none;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            user-select: none;
            line-height: 1.2;
            transition: background 0.15s ease, border-color 0.15s ease;
          ">
            <span class="e19-scan-btn-label">SCAN</span>
          </button>
        </div>
      </div>
    </footer>
  `;

  hostRoot.appendChild(hud);

  const scanBtn = hud.querySelector('.e19-scan-btn');

  inst = {
    surfaceHost,
    surface,
    reticleContainer,
    hud,
    scanBtn,
    latestOnAction: null,
    manualScanned: false,
    lastFixture: null,
    lastTime: 0,
    disposed: false,
    clickListener: null
  };

  const handleClick = (e) => {
    e.stopPropagation();
    if (inst.disposed || scanBtn.disabled) return;

    inst.manualScanned = true;

    if (typeof inst.latestOnAction === 'function') {
      inst.latestOnAction('scan', {
        action: 'scan',
        fixture: inst.currentFixture || 'ready',
        azimuthDeg: inst.currentAz,
        elevationDeg: inst.currentEl,
        distanceM: inst.currentDist,
        filter: inst.currentFilter,
        isCorrect: inst.currentIsCorrect
      });
    }

    if (inst.latestRender) {
      render(hostRoot, inst.latestRender);
    }
  };

  scanBtn.addEventListener('click', handleClick);
  inst.clickListener = handleClick;

  mountInstances.set(hostRoot, inst);
  return inst;
}

/**
 * メインレンダー関数
 */
export function render(host, {
  timeMs = 0,
  fixture = 'timeline',
  seed = 1,
  manual = false,
  onAction,
  reducedMotion = false
} = {}) {
  const inst = ensureMounted(host);
  if (inst.disposed) return;

  // 最新 onAction 参照を保持
  inst.latestOnAction = onAction;

  // タイムラインの巻き戻し (rewind) を検出した場合は確定状態をリセット
  if (inst.lastTime !== undefined && timeMs < inst.lastTime) {
    inst.manualScanned = false;
  }
  inst.lastTime = timeMs;

  // fixture が切り替わったら manualScanned をリセット
  if (inst.lastFixture !== fixture) {
    inst.manualScanned = false;
    inst.lastFixture = fixture;
  }

  // 要素参照取得
  const { surfaceHost, reticleContainer, hud, scanBtn, surface } = inst;

  const topBar = hud.querySelector('.e19-top-bar');
  const bottomTray = hud.querySelector('.e19-bottom-tray');
  const filterBadge = hud.querySelector('.e19-filter-badge');
  const filterIcon = hud.querySelector('.e19-filter-icon');
  const filterText = hud.querySelector('.e19-filter-text');
  const signalBadge = hud.querySelector('.e19-signal-badge');
  const valCoords = hud.querySelector('.e19-val-coords');
  const actionBar = hud.querySelector('.e19-action-bar');
  const statusState = hud.querySelector('.e19-status-state');
  const statusSub = hud.querySelector('.e19-status-sub');
  const scanBtnLabel = hud.querySelector('.e19-scan-btn-label');

  const ringOuter = reticleContainer.querySelector('.e19-ring-outer');
  const ticks = reticleContainer.querySelectorAll('.e19-tick-t, .e19-tick-b, .e19-tick-l, .e19-tick-r');

  // -------------------------------------------------------------
  // Safe Area Layout 計算 (4:3 stage 332x249 / 390x292.5 に適合)
  // -------------------------------------------------------------
  // 親render時にDOM寸法を再計測し、上下HUDの間の領域にsceneとreticleを同一中心で配置
  const hostW = host.clientWidth || host.getBoundingClientRect().width || 332;
  const hostH = host.clientHeight || host.getBoundingClientRect().height || 249;

  const topH = topBar.offsetHeight || 26;
  const bottomH = bottomTray.offsetHeight || 56;

  const safeTop = topH + 6;
  const safeBottom = hostH - bottomH - 6;
  const availableH = Math.max(1, safeBottom - safeTop);

  // 4:3 のアスペクト比で利用可能領域に収まる寸法を算出 (全fixture同条件、正答時zoomなし)
  const sceneW = Math.max(1, Math.min(hostW - 12, 640, availableH * (4 / 3) * 0.95));
  const sceneH = sceneW * (3 / 4);

  const left = (hostW - sceneW) / 2;
  const top = safeTop + (availableH - sceneH) / 2;

  surfaceHost.style.left = `${left}px`;
  surfaceHost.style.top = `${top}px`;
  surfaceHost.style.width = `${sceneW}px`;
  surfaceHost.style.height = `${sceneH}px`;

  reticleContainer.style.left = `${left}px`;
  reticleContainer.style.top = `${top}px`;
  reticleContainer.style.width = `${sceneW}px`;
  reticleContainer.style.height = `${sceneH}px`;

  // -------------------------------------------------------------
  // 各 fixture 固有の観測状態計算 (状態重複を完全排除)
  // -------------------------------------------------------------
  let filter = 'BLUE';
  let az = 45.0;
  let el = 45.0;
  let dist = 1.10;
  let signalState = '正常'; // '正常' | '更新遅延' | '追跡中断'
  let isLocked = false;
  let isWrong = false;
  let isLost = false;
  let isStale = false;

  let stateStr = '観測待機';
  let subStr = 'SCANで観測';
  let btnDisabled = false;
  let btnText = 'SCAN';
  let btnBg = '#0284c7';
  let btnBorder = '#38bdf8';

  if (fixture === 'timeline') {
    // 全timeline (manual false含む) は時間だけで自動成功0。SCAN押下でのみ成功。
    filter = 'BLUE';
    const t = Math.max(0, Math.min(timeMs, durationMs));

    if (t < 1800) {
      // 0〜1800ms: 照準収束中
      const p = t / 1800;
      az = +(42.5 + 2.5 * p + Math.sin(t * 0.005) * 0.4).toFixed(1);
      el = +(47.2 - 2.2 * p + Math.cos(t * 0.005) * 0.3).toFixed(1);
      dist = +(1.18 - 0.08 * p).toFixed(2);
      signalState = '正常';
      stateStr = '観測待機';
      subStr = '照準調整中';
      btnDisabled = false;
      btnText = 'SCAN';
    } else {
      // 1800ms以降: 照準収束済み
      az = 45.0;
      el = 45.0;
      dist = 1.10;
      signalState = '正常';
      stateStr = '観測待機';
      subStr = 'SCANで観測';
      btnDisabled = false;
      btnText = 'SCAN';
    }

    // 時間だけでは決して成功しない。SCANボタンが押下された場合のみ成功
    if (inst.manualScanned) {
      isLocked = true;
      stateStr = '観測適合';
      subStr = '35%完了';
      btnDisabled = true;
      btnText = '完了';
      btnBg = '#065f46';
      btnBorder = '#10b981';
    }
  } else if (fixture === 'ready') {
    // ready: 照準合致・SCAN未押下 (ボタン有効)
    filter = 'BLUE';
    az = 45.0;
    el = 45.0;
    dist = 1.10;
    signalState = '正常';

    if (inst.manualScanned) {
      isLocked = true;
      stateStr = '観測適合';
      subStr = '35%完了';
      btnDisabled = true;
      btnText = '完了';
      btnBg = '#065f46';
      btnBorder = '#10b981';
    } else {
      stateStr = '観測待機';
      subStr = 'SCANで観測';
      btnDisabled = false;
      btnText = 'SCAN';
    }
  } else if (fixture === 'correct') {
    // correct: 正解条件でSCAN押下確定済みの比較状態 (ボタン無効)
    filter = 'BLUE';
    isLocked = true;
    az = 45.0;
    el = 45.0;
    dist = 1.10;
    signalState = '正常';
    stateStr = '観測適合';
    subStr = '35%完了';
    btnDisabled = true;
    btnText = '完了';
    btnBg = '#065f46';
    btnBorder = '#10b981';
  } else if (fixture === 'wrong') {
    // wrong: 誤条件でSCAN押下済み (ボタン有効で再試行可能)
    filter = 'NONE';
    isWrong = true;
    az = 33.8;
    el = 58.2;
    dist = 1.45;
    signalState = '正常';
    stateStr = '条件不一致';
    subStr = '再調整';
    btnDisabled = false;
    btnText = '再試行';
    btnBg = '#7f1d1d';
    btnBorder = '#ef4444';
  } else if (fixture === 'tracking-lost') {
    // tracking-lost: topが「追跡中断」を担い、bottomは重複せず対処
    filter = 'NONE';
    isLost = true;
    az = NaN;
    el = NaN;
    dist = NaN;
    signalState = '追跡中断';
    stateStr = '再認識待機';
    subStr = 'マーカー静止';
    btnDisabled = true;
    btnText = '待機';
    btnBg = '#1e293b';
    btnBorder = '#64748b';
  } else if (fixture === 'stale') {
    // stale: topが「更新遅延」を担い、bottomは重複せず対処
    filter = 'BLUE';
    isStale = true;
    az = 44.2;
    el = 45.8;
    dist = 1.12;
    signalState = '更新遅延';
    stateStr = '更新待機';
    subStr = '端末静止';
    btnDisabled = true;
    btnText = '待機';
    btnBg = '#451a03';
    btnBorder = '#eab308';
  }

  // Reduced motion: timelineでのアニメーション収束を即座に静止値へ (ただし押下前成功はなし)
  if (reducedMotion && fixture === 'timeline') {
    az = 45.0;
    el = 45.0;
    dist = 1.10;
    if (inst.manualScanned) {
      isLocked = true;
      stateStr = '観測適合';
      subStr = '35%完了';
      btnDisabled = true;
      btnText = '完了';
      btnBg = '#065f46';
      btnBorder = '#10b981';
    } else {
      stateStr = '観測待機';
      subStr = 'SCANで観測';
      btnDisabled = false;
      btnText = 'SCAN';
    }
  }

  // インスタンスに現在値を保存 (onAction発火用)
  inst.currentFixture = fixture;
  inst.currentAz = az;
  inst.currentEl = el;
  inst.currentDist = dist;
  inst.currentFilter = filter;
  inst.currentIsCorrect = !isWrong && !isLost && !isStale;
  inst.latestRender = { timeMs, fixture, seed, manual, onAction, reducedMotion };

  // -------------------------------------------------------------
  // HUD UI の更新 (最小フォントサイズ12px保証)
  // -------------------------------------------------------------

  // 1. フィルター表示 (正規E04/E07仕様: BLUE菱形SVG / RED六角SVG / PURPLE六角SVG / NONE破線丸SVG)
  if (filter === 'BLUE') {
    filterBadge.style.borderColor = '#00e0ff';
    filterBadge.style.color = '#38bdf8';
    filterIcon.innerHTML = FILTER_SVGS.BLUE;
    filterText.textContent = 'FILTER: BLUE';
  } else if (filter === 'RED') {
    filterBadge.style.borderColor = '#ef4444';
    filterBadge.style.color = '#f87171';
    filterIcon.innerHTML = FILTER_SVGS.RED;
    filterText.textContent = 'FILTER: RED';
  } else if (filter === 'PURPLE') {
    filterBadge.style.borderColor = '#a855f7';
    filterBadge.style.color = '#c084fc';
    filterIcon.innerHTML = FILTER_SVGS.PURPLE;
    filterText.textContent = 'FILTER: PURPLE';
  } else {
    filterBadge.style.borderColor = '#64748b';
    filterBadge.style.color = '#94a3b8';
    filterIcon.innerHTML = FILTER_SVGS.NONE;
    filterText.textContent = 'FILTER: NONE';
  }

  // 2. 信号状態表示 (正常 / 更新遅延 / 追跡中断)
  if (signalState === '追跡中断') {
    signalBadge.style.borderColor = '#ef4444';
    signalBadge.style.color = '#f87171';
    signalBadge.textContent = '信号状態: 追跡中断';
  } else if (signalState === '更新遅延') {
    signalBadge.style.borderColor = '#eab308';
    signalBadge.style.color = '#facc15';
    signalBadge.textContent = '信号状態: 更新遅延';
  } else {
    signalBadge.style.borderColor = '#38bdf8';
    signalBadge.style.color = '#7dd3fc';
    signalBadge.textContent = '信号状態: 正常';
  }

  // 3. 現在値インジケーター (セパレータ省略で332幅1行収容)
  if (isLost) {
    valCoords.textContent = 'AZ--- EL--- DIST---';
  } else {
    valCoords.textContent = `AZ${az >= 0 ? '+' : ''}${az.toFixed(1)}° EL${el >= 0 ? '+' : ''}${el.toFixed(1)}° DIST${dist.toFixed(2)}m`;
  }

  // 4. 状態テキストと外観スタイル
  statusState.textContent = stateStr;
  statusSub.textContent = subStr;

  if (isLocked) {
    actionBar.style.borderColor = '#10b981';
    actionBar.style.background = 'rgba(6, 44, 30, 0.92)';
    statusState.style.color = '#6ee7b7';
  } else if (isWrong) {
    actionBar.style.borderColor = '#ef4444';
    actionBar.style.background = 'rgba(45, 12, 12, 0.92)';
    statusState.style.color = '#fca5a5';
  } else if (isLost) {
    actionBar.style.borderColor = '#64748b';
    actionBar.style.background = 'rgba(30, 41, 59, 0.92)';
    statusState.style.color = '#cbd5e1';
  } else if (isStale) {
    actionBar.style.borderColor = '#eab308';
    actionBar.style.background = 'rgba(45, 30, 8, 0.92)';
    statusState.style.color = '#fef08a';
  } else {
    actionBar.style.borderColor = '#334155';
    actionBar.style.background = 'rgba(15, 23, 42, 0.92)';
    statusState.style.color = '#f1f5f9';
  }

  // 5. SCANボタン
  scanBtn.disabled = btnDisabled;
  scanBtn.style.background = btnBg;
  scanBtn.style.borderColor = btnBorder;
  scanBtn.style.opacity = btnDisabled ? '0.5' : '1.0';
  scanBtn.style.cursor = btnDisabled ? 'not-allowed' : 'pointer';
  scanBtnLabel.textContent = btnText;

  // 6. SVG レティクルの色と線種 (外周分割弧1本 + 4短tickのみ、常時回転なし)
  let reticleColor = '#38bdf8';
  let outerDash = '16 16';

  if (isLocked) {
    reticleColor = '#10b981';
    outerDash = 'none';
  } else if (isWrong) {
    reticleColor = '#ef4444';
    outerDash = '6 6';
  } else if (isLost) {
    reticleColor = '#64748b';
    outerDash = '2 8';
  } else if (isStale) {
    reticleColor = '#eab308';
    outerDash = '8 8';
  }

  ringOuter.setAttribute('stroke', reticleColor);
  ringOuter.setAttribute('stroke-dasharray', outerDash);
  ticks.forEach(t => t.setAttribute('stroke', reticleColor));

  // 7. 背面物質サーフェスの描画更新 (実3D observerカメラ + E06/E07正規3層MAX合成、単一メッシュ)
  if (surface && typeof surface.draw === 'function') {
    surface.draw({
      filter,
      azimuthDeg: Number.isNaN(az) ? 45.0 : az,
      elevationDeg: Number.isNaN(el) ? 45.0 : el,
      distanceM: Number.isNaN(dist) ? 1.10 : dist,
      isLocked,
      reducedMotion
    });
  }
}

/**
 * リソース破棄
 */
export function dispose(hostRoot) {
  const inst = mountInstances.get(hostRoot);
  if (!inst) return;

  inst.disposed = true;

  // ボタンイベントリスナーの解放
  if (inst.scanBtn && inst.clickListener) {
    inst.scanBtn.removeEventListener('click', inst.clickListener);
  }

  // 物質サーフェスのGPU破棄
  if (inst.surface && typeof inst.surface.dispose === 'function') {
    inst.surface.dispose();
  }

  // DOM要素の削除
  if (inst.hud && inst.hud.parentNode) {
    inst.hud.parentNode.removeChild(inst.hud);
  }
  if (inst.reticleContainer && inst.reticleContainer.parentNode) {
    inst.reticleContainer.parentNode.removeChild(inst.reticleContainer);
  }
  if (inst.surfaceHost && inst.surfaceHost.parentNode) {
    inst.surfaceHost.parentNode.removeChild(inst.surfaceHost);
  }

  hostRoot.dataset.gpuResources = '0';
  mountInstances.delete(hostRoot);
}
