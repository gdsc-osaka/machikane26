/**
 * sites/effects-preview/dist/app.js
 * 演出プレビュー研究装置 アプリケーションメインスクリプト
 * 共通基盤コア core.js と連携し、一覧表示・作業画面・合格表示・詳細モーダルを管理
 */

import { createEffectController, createVisibilityManager } from './core.js';

// グローバルアプリケーション状態
const state = {
  manifest: [],
  filtered: [],
  activeControllers: new Map(), // effectId -> controller
  globalPause: false,
  selectedEffect: null,
  activeAudioEffectId: null, // 音声を再生できるのは明示的に指定した1カードのみ
  modalController: null,
  prevModalController: null,
  isModalOpeningOrClosing: false, // race防止
  reducedMotion: window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false,
  currentRoute: parseRoute(window.location.pathname, window.location.hash)
};

// URLルーター解析
function parseRoute(pathname, hash) {
  const cleanPath = pathname.replace(/\/index\.html$/, '').replace(/\/$/, '') || '';
  const hashVal = (hash || '').replace('#', '').trim().toUpperCase();

  // /working/E##
  const workingMatch = cleanPath.match(/\/working\/(E\d{2})$/i);
  if (workingMatch) {
    return { type: 'working_detail', effectId: workingMatch[1].toUpperCase() };
  }
  // /effects/E##
  const effectMatch = cleanPath.match(/\/effects\/(E\d{2})$/i);
  if (effectMatch) {
    return { type: 'approved_detail', effectId: effectMatch[1].toUpperCase() };
  }
  // /working or body dataset
  if (cleanPath.endsWith('/working') || (typeof document !== 'undefined' && document.body && document.body.dataset.galleryMode === 'working')) {
    return { type: 'working_all' };
  }
  // hash routing fallback (e.g. #working, #E01)
  if (hashVal === 'WORKING') {
    return { type: 'working_all' };
  }
  if (hashVal.startsWith('E')) {
    return { type: 'modal', effectId: hashVal };
  }
  // ルートパス /
  return { type: 'approved_only' };
}

// DOM要素参照キャッシュ
const elements = {
  gallery: document.getElementById('gallery-container'),
  statTotal: document.getElementById('stat-total'),
  statVisible: document.getElementById('stat-visible'),
  statActive: document.getElementById('stat-active'),
  filterSearch: document.getElementById('filter-search'),
  filterPhase: document.getElementById('filter-phase'),
  filterOwner: document.getElementById('filter-owner'),
  filterKind: document.getElementById('filter-kind'),
  filterStatus: document.getElementById('filter-status'),
  btnGlobalPause: document.getElementById('btn-global-pause'),
  modal: document.getElementById('detail-modal'),
  modalClose: document.getElementById('btn-close-modal'),
  modalEffectId: document.getElementById('modal-effect-id'),
  modalEffectTitle: document.getElementById('modal-effect-title'),
  modalViewport: document.getElementById('modal-viewport'),
  modalMeaning: document.getElementById('modal-meaning'),
  modalCondition: document.getElementById('modal-condition'),
  modalOwnerKind: document.getElementById('modal-owner-kind'),
  modalPreviewStatus: document.getElementById('modal-preview-status'),
  modalTargetStatus: document.getElementById('modal-target-status'),
  modalDifferences: document.getElementById('modal-differences'),
  modalScoresJson: document.getElementById('modal-scores-json'),
  modalReviewEvidence: document.getElementById('modal-review-evidence'),
  modalTargetSlots: document.getElementById('modal-target-slots'),
  modalPrevViewport: document.getElementById('modal-prev-viewport'),
  ctrlPlay: document.getElementById('ctrl-play'),
  ctrlPause: document.getElementById('ctrl-pause'),
  ctrlOnce: document.getElementById('ctrl-once'),
  ctrlReset: document.getElementById('ctrl-reset'),
  ctrlLoop: document.getElementById('ctrl-loop'),
  ctrlSound: document.getElementById('ctrl-sound'),
  ctrlReducedMotion: document.getElementById('ctrl-reduced-motion'),
  ctrlFixture: document.getElementById('ctrl-fixture'),
  ctrlSeed: document.getElementById('ctrl-seed'),
  ctrlSeek: document.getElementById('ctrl-seek'),
  ctrlTimeDisplay: document.getElementById('ctrl-time-display'),
  bannerNotice: document.getElementById('banner-notice'),
  navTabs: document.querySelectorAll('.nav-tab-link')
};

let visibilityManager = null;

/**
 * カードDOMレンダリング
 */
function renderCard(effect, mode = 'working') {
  const card = document.createElement('article');
  card.className = 'effect-card';
  card.dataset.effectId = effect.effectId;

  const isApprovedMode = mode === 'approved';
  const displayStatus = isApprovedMode
    ? (effect.approved ? `合格版 v${effect.approved.version}` : '未合格')
    : `${effect.previewStatus} / ${effect.targetStatus}`;

  const ownerClass = `badge-owner-${(effect.owner || 'ar').toLowerCase().replace(/[^a-z]/g, '')}`;

  card.innerHTML = `
    <div class="card-viewport-wrapper" data-effect-id="${effect.effectId}">
      <div class="run-counter-badge">STOPPED</div>
      <div class="card-viewport" data-effect-id="${effect.effectId}"></div>
    </div>
    <div class="card-content">
      <div class="card-header-row">
        <div class="card-title-group">
          <span class="effect-id">${effect.effectId}</span>
          <h3 class="effect-title">${effect.title}</h3>
        </div>
        <div class="card-badges">
          <span class="badge ${ownerClass}">${effect.owner || 'AR'}</span>
          <span class="badge badge-kind">${effect.artifactKind || 'BROWSER_PROTOTYPE'}</span>
        </div>
      </div>
      <div class="card-meaning">${effect.meaning || '-'}</div>
      <div class="card-condition"><strong>条件:</strong> ${effect.condition || '-'}</div>
      <div class="card-footer-row">
        <span class="card-status-label">${displayStatus}</span>
        <div class="card-action-links">
          <a href="/working/${effect.effectId}/" class="btn-card-link btn-work-link" data-route="work">単体作業</a>
          ${effect.approved ? `<a href="/effects/${effect.effectId}/" class="btn-card-link btn-eff-link" data-route="eff">合格版</a>` : ''}
          ${elements.modal ? `<button class="btn-open-detail" data-effect-id="${effect.effectId}">詳細モーダル</button>` : `<a href="/working/${effect.effectId}/" class="btn-card-link">詳細画面</a>`}
        </div>
      </div>
    </div>
  `;

  // モーダルボタンイベント (elements.modal が存在する場合)
  const btnDetail = card.querySelector('.btn-open-detail');
  if (btnDetail) {
    btnDetail.addEventListener('click', (e) => {
      e.preventDefault();
      openDetailModal(effect.effectId);
    });
  }

  // IntersectionObserver監視登録
  const wrapper = card.querySelector('.card-viewport-wrapper');
  if (visibilityManager && wrapper) {
    visibilityManager.observe(wrapper);
  }

  return card;
}

/**
 * ギャラリー再描画
 */
function renderGallery() {
  // filter再描画時は旧コントローラーの破棄 & observerの接続解除
  if (visibilityManager) {
    state.activeControllers.forEach((ctrl) => ctrl.dispose());
    state.activeControllers.clear();
  }

  if (!elements.gallery) return;
  elements.gallery.innerHTML = '';

  const route = state.currentRoute;
  const isApprovedGallery = route.type === 'approved_only';

  // ルート別の案内表示
  if (isApprovedGallery) {
    const approvedList = state.filtered.filter(e => e.approved && e.approved.version);
    if (approvedList.length === 0) {
      elements.gallery.innerHTML = `
        <div class="notice-empty-approved">
          <h3>合格済み演出は現在 0 件です</h3>
          <p>Solによる審査・受理（PREVIEW_PASS）および昇格が行われるまで、完成一覧には掲載されません。</p>
          <div style="margin-top:16px;">
            <a href="/working/" class="btn-nav-primary">全42件の制作管理一覧（/working/）を開く</a>
          </div>
        </div>
      `;
      if (elements.statVisible) elements.statVisible.textContent = '0';
      updateActiveStats();
      return;
    }

    approvedList.forEach((effect) => {
      const card = renderCard(effect, 'approved');
      elements.gallery.appendChild(card);
    });
    if (elements.statVisible) elements.statVisible.textContent = String(approvedList.length);
    updateActiveStats();
    return;
  }

  // /working/ (全42件)
  state.filtered.forEach((effect) => {
    const card = renderCard(effect, 'working');
    elements.gallery.appendChild(card);
  });

  if (elements.statVisible) elements.statVisible.textContent = String(state.filtered.length);
  updateActiveStats();
}

/**
 * アクティブコントローラー統計更新
 */
function updateActiveStats() {
  let activeCount = 0;
  state.activeControllers.forEach((ctrl) => {
    if (ctrl.getState().isPlaying) activeCount++;
  });
  if (elements.statActive) {
    elements.statActive.textContent = String(activeCount);
  }
}

/**
 * フィルタリング
 */
function applyFilters() {
  const query = (elements.filterSearch ? elements.filterSearch.value : '').trim().toLowerCase();
  const phase = elements.filterPhase ? elements.filterPhase.value : '';
  const owner = elements.filterOwner ? elements.filterOwner.value : '';
  const kind = elements.filterKind ? elements.filterKind.value : '';
  const status = elements.filterStatus ? elements.filterStatus.value : '';

  state.filtered = state.manifest.filter((item) => {
    if (query) {
      const matchId = item.effectId.toLowerCase().includes(query);
      const matchTitle = (item.title || '').toLowerCase().includes(query);
      const matchMeaning = (item.meaning || '').toLowerCase().includes(query);
      const matchCond = (item.condition || '').toLowerCase().includes(query);
      if (!matchId && !matchTitle && !matchMeaning && !matchCond) return false;
    }
    if (phase && item.phase !== phase) return false;
    if (owner && !(item.owner || '').toUpperCase().split('/').includes(owner.toUpperCase())) return false;
    if (kind && item.artifactKind !== kind) return false;
    if (status && item.previewStatus !== status) return false;
    return true;
  });

  renderGallery();
}

/**
 * 詳細モーダルダイアログ制御
 */
let isModalLoop = true;
let isModalSound = false;

async function openDetailModal(effectId) {
  if (!elements.modal) {
    // modal DOMが無い環境なら単体ページへ遷移
    window.location.href = `/working/${effectId}/`;
    return;
  }

  if (state.isModalOpeningOrClosing) return;
  state.isModalOpeningOrClosing = true;

  const effect = state.manifest.find(e => e.effectId === effectId);
  if (!effect) {
    state.isModalOpeningOrClosing = false;
    return;
  }

  state.selectedEffect = effect;

  // ギャラリー側を全停止 (behind resume 防止)
  state.activeControllers.forEach(ctrl => ctrl.pause());
  updateActiveStats();

  // モーダルヘッダー・メタ情報
  if (elements.modalEffectId) elements.modalEffectId.textContent = effect.effectId;
  if (elements.modalEffectTitle) elements.modalEffectTitle.textContent = effect.title;
  if (elements.modalMeaning) elements.modalMeaning.textContent = effect.meaning || '-';
  if (elements.modalCondition) elements.modalCondition.textContent = effect.condition || '-';
  if (elements.modalOwnerKind) elements.modalOwnerKind.textContent = `${effect.owner || 'AR'} / ${effect.artifactKind || 'BROWSER_PROTOTYPE'}`;
  if (elements.modalPreviewStatus) elements.modalPreviewStatus.textContent = effect.previewStatus || 'NOT_STARTED';
  if (elements.modalTargetStatus) elements.modalTargetStatus.textContent = effect.targetStatus || 'NOT_TESTED';
  if (elements.modalDifferences) elements.modalDifferences.textContent = effect.knownDifferences || '特記事項なし (NOT_TESTED)';

  // 評価JSON・採点・証拠
  if (elements.modalScoresJson) {
    elements.modalScoresJson.textContent = JSON.stringify(effect.scores || { status: 'NOT_TESTED' }, null, 2);
  }
  if (elements.modalReviewEvidence) {
    elements.modalReviewEvidence.textContent = effect.reviewRef || 'レビュー証拠なし (NOT_TESTED)';
  }
  if (elements.modalTargetSlots) {
    elements.modalTargetSlots.textContent = `実装参照: ${effect.implementationRef || '未実装 (NOT_TESTED)'}`;
  }

  // 音声ボタン: 登録音声hook/アセットのみ有効化、未登録はdisabled明記
  const hasAudioHook = Boolean(effect.audioHook || (effect.media && effect.media.some(m => m.type === 'audio')));
  if (elements.ctrlSound) {
    if (!hasAudioHook) {
      elements.ctrlSound.disabled = true;
      elements.ctrlSound.textContent = '音: 未登録 (disabled)';
      elements.ctrlSound.classList.add('btn-disabled');
      elements.ctrlSound.classList.remove('active');
    } else {
      elements.ctrlSound.disabled = false;
      elements.ctrlSound.textContent = `音: ${isModalSound ? 'ON' : 'OFF'}`;
      elements.ctrlSound.classList.remove('btn-disabled');
      elements.ctrlSound.classList.toggle('active', isModalSound);
    }
  }

  // fixtureセレクト構築
  if (elements.ctrlFixture) {
    elements.ctrlFixture.innerHTML = '';
    const fixes = (effect.fixtures && effect.fixtures.length > 0) ? effect.fixtures : ['default'];
    fixes.forEach((f) => {
      const opt = document.createElement('option');
      opt.value = f;
      opt.textContent = `Fixture: ${f}`;
      elements.ctrlFixture.appendChild(opt);
    });
  }

  const durationMs = effect.durationMs || 3000;
  if (elements.ctrlSeek) {
    elements.ctrlSeek.max = String(durationMs);
    elements.ctrlSeek.value = '0';
  }
  updateTimeDisplay(0, durationMs);

  // メインモーダルコントローラーマウント
  if (state.modalController) {
    state.modalController.dispose();
    state.modalController = null;
  }
  if (state.prevModalController) {
    state.prevModalController.dispose();
    state.prevModalController = null;
  }

  const isApprovedMode = state.currentRoute.type === 'approved_only';

  state.modalController = createEffectController(elements.modalViewport, effect, {
    useApproved: isApprovedMode,
    fixture: elements.ctrlFixture ? elements.ctrlFixture.value : 'default',
    seed: elements.ctrlSeed ? parseInt(elements.ctrlSeed.value, 10) || 1 : 1,
    reducedMotion: state.reducedMotion,
    onUpdate: (current, dur) => {
      if (elements.ctrlSeek) elements.ctrlSeek.value = String(Math.round(current));
      updateTimeDisplay(current, dur);
      // 前版同期seek
      if (state.prevModalController) {
        state.prevModalController.seek(current);
      }
    },
    onEnded: () => {
      if (!isModalLoop && elements.ctrlPlay) {
        elements.ctrlPlay.classList.remove('active');
      }
    }
  });

  // 前版モジュール (previousModule) が存在する場合は比較枠でマウント
  if (effect.previousModule && elements.modalPrevViewport) {
    const prevEffect = {
      ...effect,
      module: effect.previousModule
    };
    state.prevModalController = createEffectController(elements.modalPrevViewport, prevEffect, {
      fixture: elements.ctrlFixture ? elements.ctrlFixture.value : 'default',
      seed: elements.ctrlSeed ? parseInt(elements.ctrlSeed.value, 10) || 1 : 1,
      reducedMotion: state.reducedMotion
    });
  } else if (elements.modalPrevViewport) {
    elements.modalPrevViewport.innerHTML = '<div style="color:#64748b;font-size:0.8rem;text-align:center;padding:20px;">比較対象の前版モジュールはありません</div>';
  }

  elements.modal.classList.remove('hidden');
  elements.modal.setAttribute('aria-hidden', 'false');

  // URL Hash
  if (window.location.hash !== `#${effect.effectId}`) {
    window.location.hash = effect.effectId;
  }

  // 初期再生 (ready 後)
  await state.modalController.ready();
  if (elements.modal && !elements.modal.classList.contains('hidden')) {
    state.modalController.play({ mode: isModalLoop ? 'loop' : 'once' });
    if (elements.ctrlPlay) elements.ctrlPlay.classList.add('active');
  }

  state.isModalOpeningOrClosing = false;
}

function closeDetailModal() {
  if (!elements.modal || elements.modal.classList.contains('hidden')) return;

  state.isModalOpeningOrClosing = true;

  if (state.modalController) {
    state.modalController.dispose();
    state.modalController = null;
  }
  if (state.prevModalController) {
    state.prevModalController.dispose();
    state.prevModalController = null;
  }
  elements.modal.classList.add('hidden');
  elements.modal.setAttribute('aria-hidden', 'true');
  state.selectedEffect = null;

  // Hashクリア (hashchange による二重オープンを防ぐ)
  if (window.location.hash) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  // 可視カード再開 (behind resume 防止を解除し、可視カードのみ再開)
  if (!state.globalPause) {
    triggerVisibleCardResumption();
  }

  state.isModalOpeningOrClosing = false;
}

function updateTimeDisplay(current, duration) {
  if (!elements.ctrlTimeDisplay) return;
  const cSec = (current / 1000).toFixed(2);
  const dSec = (duration / 1000).toFixed(2);
  elements.ctrlTimeDisplay.textContent = `${cSec} / ${dSec}s`;
}

/**
 * 可視カードの再開処理
 */
function triggerVisibleCardResumption() {
  // モーダル表示中やタブ非表示中は一切再開しない (behind resume 防止)
  if (elements.modal && !elements.modal.classList.contains('hidden')) return;
  if (document.hidden || state.globalPause) return;

  const wrappers = document.querySelectorAll('.card-viewport-wrapper');
  wrappers.forEach((wrapper) => {
    const effectId = wrapper.dataset.effectId;
    const ctrl = state.activeControllers.get(effectId);
    const rect = wrapper.getBoundingClientRect();
    const vpArea = window.innerWidth * window.innerHeight;
    const targetArea = rect.width * rect.height;
    const refArea = Math.min(targetArea, vpArea);
    const intersectArea = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0)) *
                          Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
    const ratio = refArea > 0 ? (intersectArea / refArea) : 0;

    if (ratio >= 0.25 && ctrl && !state.globalPause && !state.reducedMotion) {
      // プレースホルダーでなければ RUNNING
      const st = ctrl.getState();
      if (!st.isPlaceholder) {
        ctrl.play({ mode: 'loop' });
        const badge = wrapper.querySelector('.run-counter-badge');
        if (badge) badge.textContent = 'RUNNING';
      } else {
        const badge = wrapper.querySelector('.run-counter-badge');
        if (badge) badge.textContent = 'STOPPED';
      }
    }
  });
  updateActiveStats();
}

/**
 * イベントリスナー設定
 */
function setupEventListeners() {
  // フィルター入力
  if (elements.filterSearch) elements.filterSearch.addEventListener('input', applyFilters);
  if (elements.filterPhase) elements.filterPhase.addEventListener('change', applyFilters);
  if (elements.filterOwner) elements.filterOwner.addEventListener('change', applyFilters);
  if (elements.filterKind) elements.filterKind.addEventListener('change', applyFilters);
  if (elements.filterStatus) elements.filterStatus.addEventListener('change', applyFilters);

  // 全体停止/再開
  if (elements.btnGlobalPause) {
    elements.btnGlobalPause.addEventListener('click', () => {
      state.globalPause = !state.globalPause;
      if (state.globalPause) {
        elements.btnGlobalPause.textContent = '全体再開';
        elements.btnGlobalPause.classList.add('active');
        state.activeControllers.forEach(ctrl => ctrl.pause());
        if (state.modalController) state.modalController.pause();
      } else {
        elements.btnGlobalPause.textContent = '全体停止';
        elements.btnGlobalPause.classList.remove('active');
        triggerVisibleCardResumption();
      }
      updateActiveStats();
    });
  }

  // モーダルクローズ
  if (elements.modalClose) elements.modalClose.addEventListener('click', closeDetailModal);
  if (elements.modal) {
    elements.modal.addEventListener('click', (e) => {
      if (e.target === elements.modal) closeDetailModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && elements.modal && !elements.modal.classList.contains('hidden')) {
      closeDetailModal();
    }
  });

  // モーダル再生制御
  if (elements.ctrlPlay) {
    elements.ctrlPlay.addEventListener('click', () => {
      if (state.modalController) {
        state.modalController.play({ mode: isModalLoop ? 'loop' : 'once' });
        elements.ctrlPlay.classList.add('active');
      }
    });
  }
  if (elements.ctrlPause) {
    elements.ctrlPause.addEventListener('click', () => {
      if (state.modalController) {
        state.modalController.pause();
        if (elements.ctrlPlay) elements.ctrlPlay.classList.remove('active');
      }
    });
  }
  if (elements.ctrlOnce) {
    elements.ctrlOnce.addEventListener('click', () => {
      if (state.modalController) {
        state.modalController.reset();
        state.modalController.play({ mode: 'once' });
        if (elements.ctrlPlay) elements.ctrlPlay.classList.add('active');
      }
    });
  }
  if (elements.ctrlReset) {
    elements.ctrlReset.addEventListener('click', () => {
      if (state.modalController) {
        const fix = elements.ctrlFixture ? elements.ctrlFixture.value : 'default';
        const seed = elements.ctrlSeed ? parseInt(elements.ctrlSeed.value, 10) || 1 : 1;
        state.modalController.reset(fix, seed);
        if (state.prevModalController) state.prevModalController.reset(fix, seed);
        if (elements.ctrlPlay) elements.ctrlPlay.classList.remove('active');
      }
    });
  }
  if (elements.ctrlLoop) {
    elements.ctrlLoop.addEventListener('click', () => {
      isModalLoop = !isModalLoop;
      elements.ctrlLoop.textContent = `ループ: ${isModalLoop ? 'ON' : 'OFF'}`;
      elements.ctrlLoop.classList.toggle('active', isModalLoop);
    });
  }
  if (elements.ctrlSound) {
    elements.ctrlSound.addEventListener('click', () => {
      if (elements.ctrlSound.disabled) return;
      isModalSound = !isModalSound;
      elements.ctrlSound.textContent = `音: ${isModalSound ? 'ON' : 'OFF'}`;
      elements.ctrlSound.classList.toggle('active', isModalSound);
      state.activeAudioEffectId = isModalSound && state.selectedEffect ? state.selectedEffect.effectId : null;
    });
  }
  if (elements.ctrlReducedMotion) {
    elements.ctrlReducedMotion.addEventListener('click', () => {
      state.reducedMotion = !state.reducedMotion;
      elements.ctrlReducedMotion.textContent = `Reduced Motion: ${state.reducedMotion ? 'ON' : 'OFF'}`;
      elements.ctrlReducedMotion.classList.toggle('active', state.reducedMotion);
      if (state.modalController) {
        state.modalController.setReducedMotion(state.reducedMotion);
      }
      if (state.prevModalController) {
        state.prevModalController.setReducedMotion(state.reducedMotion);
      }
    });
  }

  // スライダーシーク
  if (elements.ctrlSeek) {
    elements.ctrlSeek.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      if (state.modalController) {
        state.modalController.pause();
        state.modalController.seek(val);
        if (state.prevModalController) state.prevModalController.seek(val);
        if (elements.ctrlPlay) elements.ctrlPlay.classList.remove('active');
      }
    });
  }

  // 代表時刻ボタン (0%, 25%, 50%, 75%, 100%)
  const timeBtns = document.querySelectorAll('.btn-time-step');
  timeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const ratio = parseFloat(btn.dataset.ratio || '0');
      if (state.modalController) {
        const dur = state.modalController.getState().durationMs;
        const targetTime = dur * ratio;
        state.modalController.pause();
        state.modalController.seek(targetTime);
        if (state.prevModalController) state.prevModalController.seek(targetTime);
        if (elements.ctrlSeek) elements.ctrlSeek.value = String(Math.round(targetTime));
        updateTimeDisplay(targetTime, dur);
        if (elements.ctrlPlay) elements.ctrlPlay.classList.remove('active');
      }
    });
  });

  // fixture / seed 変更
  if (elements.ctrlFixture) {
    elements.ctrlFixture.addEventListener('change', () => {
      const fix = elements.ctrlFixture.value;
      if (state.modalController) {
        state.modalController.setFixture(fix);
      }
      if (state.prevModalController) {
        state.prevModalController.setFixture(fix);
      }
      if (elements.ctrlPlay) elements.ctrlPlay.classList.remove('active');
    });
  }
  if (elements.ctrlSeed) {
    elements.ctrlSeed.addEventListener('change', () => {
      const seed = parseInt(elements.ctrlSeed.value, 10) || 1;
      if (state.modalController) {
        state.modalController.setSeed(seed);
      }
      if (state.prevModalController) {
        state.prevModalController.setSeed(seed);
      }
      if (elements.ctrlPlay) elements.ctrlPlay.classList.remove('active');
    });
  }

  // タブ非表示 (Page Visibility API) で全停止 & 帰還時リセット
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      state.activeControllers.forEach(ctrl => ctrl.pause());
      if (state.modalController) state.modalController.pause();
      if (state.prevModalController) state.prevModalController.pause();
      updateActiveStats();
    } else {
      // 帰還時: 全てを初期リセットしてから可視カードのみ再開
      state.activeControllers.forEach(ctrl => ctrl.reset());
      if (state.modalController) state.modalController.reset();
      if (state.prevModalController) state.prevModalController.reset();
      if (!state.globalPause && elements.modal && elements.modal.classList.contains('hidden')) {
        triggerVisibleCardResumption();
      }
    }
  });

  // URL Hash変更ハンドラ (戻る/進む・二重オープン防止)
  window.addEventListener('hashchange', () => {
    if (state.isModalOpeningOrClosing) return;
    const hash = window.location.hash.replace('#', '').trim().toUpperCase();
    if (hash && hash.startsWith('E')) {
      if (!state.selectedEffect || state.selectedEffect.effectId !== hash) {
        openDetailModal(hash);
      }
    } else {
      if (elements.modal && !elements.modal.classList.contains('hidden')) {
        closeDetailModal();
      }
    }
  });
}

/**
 * IntersectionObserver設定
 */
function setupVisibility() {
  const isApprovedGallery = state.currentRoute.type === 'approved_only';

  visibilityManager = createVisibilityManager({
    onVisible: (wrapper) => {
      if (state.globalPause || (elements.modal && !elements.modal.classList.contains('hidden')) || document.hidden) {
        return;
      }
      const effectId = wrapper.dataset.effectId;
      const effect = state.manifest.find(e => e.effectId === effectId);
      if (!effect) return;

      const viewportEl = wrapper.querySelector('.card-viewport');
      const badge = wrapper.querySelector('.run-counter-badge');

      let controller = state.activeControllers.get(effectId);
      if (!controller) {
        controller = createEffectController(viewportEl, effect, {
          useApproved: isApprovedGallery,
          reducedMotion: state.reducedMotion,
          onError: () => {
            renderCardRetry(wrapper, effect);
          }
        });
        state.activeControllers.set(effectId, controller);
      }

      // 未作成/placeholder の場合は再生開始しない & RUNNING 表示禁止
      const st = controller.getState();
      if (!st.isPlaceholder && !state.globalPause && !state.reducedMotion) {
        controller.play({ mode: 'loop' });
        if (badge) badge.textContent = 'RUNNING';
      } else {
        controller.pause();
        if (badge) badge.textContent = 'STOPPED';
      }
      updateActiveStats();
    },
    onHidden: (wrapper) => {
      const effectId = wrapper.dataset.effectId;
      const controller = state.activeControllers.get(effectId);
      const badge = wrapper.querySelector('.run-counter-badge');
      if (controller) {
        // offscreen return reset: 画面外に出たら pause & reset して時計巻き戻し
        controller.reset();
      }
      if (badge) badge.textContent = 'STOPPED';
      updateActiveStats();
    }
  });
}

/**
 * カード単位のエラー再試行 UI
 */
function renderCardRetry(wrapper, effect) {
  const vp = wrapper.querySelector('.card-viewport');
  if (!vp) return;
  vp.innerHTML = `
    <div style="padding:10px;text-align:center;color:#ef4444;font-size:0.75rem;">
      <div>モジュール読込エラー</div>
      <button class="btn-card-retry" style="margin-top:6px;padding:3px 8px;font-size:0.7rem;background:#3b82f6;color:#fff;border:none;border-radius:3px;cursor:pointer;">再試行</button>
    </div>
  `;
  const btn = vp.querySelector('.btn-card-retry');
  if (btn) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.activeControllers.delete(effect.effectId);
      vp.innerHTML = '';
      if (visibilityManager) visibilityManager.observe(wrapper);
    });
  }
}

/**
 * アプリケーション初期化
 */
async function init() {
  setupVisibility();
  setupEventListeners();

  try {
    const res = await fetch('/manifest.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.manifest = await res.json();
    state.filtered = [...state.manifest];
    if (elements.statTotal) elements.statTotal.textContent = String(state.manifest.length);

    renderGallery();

    // 初期ルーティング処理
    const hash = window.location.hash.replace('#', '').trim().toUpperCase();
    if (hash && hash.startsWith('E')) {
      openDetailModal(hash);
    }
  } catch (err) {
    console.error('Failed to load /manifest.json:', err);
    if (elements.gallery) {
      elements.gallery.innerHTML = `
        <div class="card-error-container" style="padding:24px;color:#ef4444;background:#1e1b4b;border:1px solid #dc2626;border-radius:8px;margin:20px 0;">
          <h3>manifest.json の読み込みに失敗しました</h3>
          <p>${err.message}</p>
          <button id="btn-error-retry" style="margin-top:12px;padding:6px 16px;background:#3b82f6;color:#fff;border:none;border-radius:4px;cursor:pointer;">再試行</button>
        </div>
      `;
      const btnRetry = document.getElementById('btn-error-retry');
      if (btnRetry) btnRetry.addEventListener('click', () => init());
    }
  }
}

// 起動
init();
