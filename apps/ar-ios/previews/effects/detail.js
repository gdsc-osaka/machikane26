/**
 * sites/effects-preview/dist/detail.js
 * 単体作業画面 (/working/E##/) および 合格版固定画面 (/effects/E##/) 共通コントローラー
 *
 * 責務:
 *   - /manifest.json から最新の演出データを取得
 *   - mode: 'working' または 'approved' に応じたUI構築・コントロールバインド
 *   - approved では module/fixture/duration/review/version を approved 専用データから固定使用
 *   - viewport 4/3 アスペクト比対応、最大幅制御
 *   - numeric固定時刻表示 & rangeスライダー同期
 *   - fixture / seed 変更時の pause & reset
 *   - 前版比較 (previousModule) の同時刻・fixture/seed 同期
 *   - Reduced Motion (代表終点保持 / manual once 許可)
 *   - 音声hook未登録時の disabled 明示
 *   - reviewRef 評価JSON (scoreReasons / 画像links / targetassetrefs / media) 表示
 *   - document.hidden および IO < 10% での停止、復帰時自動loop (ユーザーpause尊重)
 *   - onAction: 明示操作のみ once を起動し payload を記録 (ネットワーク操作なし)
 */

import { createEffectController, createVisibilityManager } from './core.js';

export async function initDetailPage() {
  const root = document.querySelector('[data-page-mode]');
  if (!root) return;

  const pageMode = root.dataset.pageMode; // 'working' | 'approved'
  const effectId = root.dataset.effectId;
  if (!effectId) return;

  // 要素取得
  const viewportEl = document.getElementById('detail-viewport');
  const prevViewportEl = document.getElementById('prev-viewport');
  const btnPlay = document.getElementById('ctrl-play');
  const btnPause = document.getElementById('ctrl-pause');
  const btnOnce = document.getElementById('ctrl-once');
  const btnReset = document.getElementById('ctrl-reset');
  const btnLoop = document.getElementById('ctrl-loop');
  const btnSound = document.getElementById('ctrl-sound');
  const btnReducedMotion = document.getElementById('ctrl-reduced-motion');
  const selectFixture = document.getElementById('ctrl-fixture');
  const inputSeed = document.getElementById('ctrl-seed');
  const seekSlider = document.getElementById('ctrl-seek');
  const timeDisplay = document.getElementById('ctrl-time-display');
  const timeNumericInput = document.getElementById('ctrl-time-numeric');
  const btnTimeSteps = document.querySelectorAll('.btn-time-step');
  const actionLogBox = document.getElementById('action-log');
  const reviewContentBox = document.getElementById('review-content-box');

  // manifest 取得
  let manifest = [];
  try {
    const res = await fetch('/manifest.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    manifest = await res.json();
  } catch (err) {
    console.error('[detail] Failed to load manifest:', err);
    if (viewportEl) {
      viewportEl.innerHTML = `<div class="card-error-container" style="padding:20px;color:#ef4444;text-align:center;">
        manifest.json の読み込みに失敗しました (${err.message})
      </div>`;
    }
    return;
  }

  const rawEffect = manifest.find(e => e.effectId === effectId);
  if (!rawEffect) {
    if (viewportEl) {
      viewportEl.innerHTML = `<div class="card-error-container" style="padding:20px;color:#ef4444;text-align:center;">
        演出ID ${effectId} が見つかりません
      </div>`;
    }
    return;
  }

  const isApprovedMode = pageMode === 'approved';

  // approved モードの場合、approved オブジェクトから固定値を構築
  let effect = { ...rawEffect };
  if (isApprovedMode) {
    if (!rawEffect.approved || !rawEffect.approved.version) {
      // 未合格状態の案内
      if (viewportEl) {
        viewportEl.innerHTML = `
          <div class="notice-empty-approved" style="padding:30px;text-align:center;">
            <h3>${effectId} は現在未合格です</h3>
            <p>Solによる審査・受理（PREVIEW_PASS）が完了するまで、合格版は固定表示されません。</p>
            <div style="margin-top:16px;">
              <a href="/working/${effectId}/" class="btn-nav-primary">作業中ページ（/working/${effectId}/）を開く</a>
            </div>
          </div>
        `;
      }
      return;
    }

    // approved 専用定義を固定使用
    effect = {
      ...rawEffect,
      version: rawEffect.approved.version,
      module: rawEffect.approved.module || rawEffect.module,
      fixtures: rawEffect.approved.fixtures || rawEffect.fixtures || ['default'],
      durationMs: rawEffect.approved.durationMs != null ? rawEffect.approved.durationMs : rawEffect.durationMs,
      loopHoldMs: rawEffect.approved.loopHoldMs != null ? rawEffect.approved.loopHoldMs : rawEffect.loopHoldMs,
      scores: rawEffect.approved.scores || rawEffect.scores,
      reviewRef: rawEffect.approved.reviewRef || rawEffect.reviewRef,
      knownDifferences: rawEffect.approved.knownDifferences || rawEffect.knownDifferences
    };
  }

  // 状態変数
  let isLoop = true;
  let userPaused = false;
  let isSoundActive = false;
  let visibleMain = false;
  let visiblePrevious = false;
  let wasHidden = false;
  let isReducedMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;
  const durationMs = effect.durationMs || 3000;

  // reviewRef 詳細取得・レンダリング (scoreReasons / 画像links / targetassetrefs / media)
  await renderReviewSection(effect, reviewContentBox);

  // 音声hook判定: manifest に audioHook または media に音声が存在するか
  const hasAudioHook = Boolean(effect.audioHook || (effect.media && effect.media.some(m => m.type === 'audio')));
  if (btnSound) {
    if (!hasAudioHook) {
      btnSound.disabled = true;
      btnSound.textContent = '音: 未登録 (disabled)';
      btnSound.title = 'この演出には登録された音声hook/アセットがありません';
      btnSound.classList.add('btn-disabled');
    } else {
      btnSound.disabled = false;
      btnSound.textContent = '音: OFF';
    }
  }

  // Reduced Motion 初期UI
  if (btnReducedMotion) {
    btnReducedMotion.textContent = `Reduced Motion: ${isReducedMotion ? 'ON' : 'OFF'}`;
    btnReducedMotion.classList.toggle('active', isReducedMotion);
  }

  // Fixture セレクト設定
  if (selectFixture) {
    selectFixture.innerHTML = '';
    const fixes = (effect.fixtures && effect.fixtures.length > 0) ? effect.fixtures : ['default'];
    fixes.forEach(f => {
      const opt = document.createElement('option');
      opt.value = f;
      opt.textContent = `Fixture: ${f}`;
      selectFixture.appendChild(opt);
    });
  }

  // スライダー & 数値入力の初期範囲設定
  if (seekSlider) {
    seekSlider.min = '0';
    seekSlider.max = String(durationMs);
    seekSlider.value = '0';
  }
  if (timeNumericInput) {
    timeNumericInput.min = '0';
    timeNumericInput.max = (durationMs / 1000).toFixed(2);
    timeNumericInput.step = '0.01';
    timeNumericInput.value = '0.00';
  }
  updateTimeUI(0, durationMs);

  function updateTimeUI(currentMs, durMs) {
    const curSec = (currentMs / 1000).toFixed(2);
    const durSec = (durMs / 1000).toFixed(2);
    if (timeDisplay) {
      timeDisplay.textContent = `${curSec} / ${durSec}s`;
    }
    if (timeNumericInput && document.activeElement !== timeNumericInput) {
      timeNumericInput.value = curSec;
    }
    if (seekSlider && document.activeElement !== seekSlider) {
      seekSlider.value = String(Math.round(currentMs));
    }
  }

  // action ログ記録ヘルパー (明示操作のみ記録、ネットワークなし)
  function logAction(actionName, payload) {
    if (!actionLogBox) return;
    const item = document.createElement('div');
    item.className = 'action-log-entry';
    item.style.fontSize = '0.75rem';
    item.style.fontFamily = 'monospace';
    item.style.color = '#38bdf8';
    item.style.marginTop = '2px';
    const payloadStr = payload ? ` ${JSON.stringify(payload)}` : '';
    item.textContent = `[${new Date().toLocaleTimeString()}] onAction: "${actionName}"${payloadStr}`;
    actionLogBox.prepend(item);
  }

  // 前版モジュール (previousModule) コントローラー
  let prevCtrl = null;
  if (!isApprovedMode && effect.previousModule && prevViewportEl) {
    prevCtrl = createEffectController(prevViewportEl, { ...effect, module: effect.previousModule }, {
      fixture: selectFixture ? selectFixture.value : 'default',
      seed: inputSeed ? parseInt(inputSeed.value, 10) || 1 : 1,
      reducedMotion: isReducedMotion
    });
  } else if (prevViewportEl) {
    prevViewportEl.innerHTML = '<div style="color:#64748b;font-size:0.8rem;text-align:center;padding:20px;">前版モジュール未登録</div>';
  }

  // メインコントローラー生成
  const ctrl = createEffectController(viewportEl, effect, {
    fixture: selectFixture ? selectFixture.value : 'default',
    seed: inputSeed ? parseInt(inputSeed.value, 10) || 1 : 1,
    reducedMotion: isReducedMotion,
    useApproved: isApprovedMode,
    onUpdate: (currentMs, durMs, { done }) => {
      updateTimeUI(currentMs, durMs);
      if (prevCtrl && visiblePrevious) {
        prevCtrl.seek(currentMs);
      }
      if (done && !isLoop) {
        if (btnPlay) btnPlay.classList.remove('active');
      }
    },
    onAction: (actionName, payload) => {
      logAction(actionName, payload);
      userPaused = false;
      ctrl.reset();
      ctrl.play({mode:'once'});
    },
    onEnded: () => {
      userPaused = true;
      if (!isLoop && btnPlay) {
        btnPlay.classList.remove('active');
      }
    }
  });

  // UI コントロールバインド
  if (btnPlay) {
    btnPlay.addEventListener('click', () => {
      userPaused = false;
      ctrl.play({ mode: isLoop ? 'loop' : 'once' });
      btnPlay.classList.add('active');
    });
  }

  if (btnPause) {
    btnPause.addEventListener('click', () => {
      userPaused = true;
      ctrl.pause();
      if (btnPlay) btnPlay.classList.remove('active');
    });
  }

  if (btnOnce) {
    btnOnce.addEventListener('click', () => {
      userPaused = false;
      ctrl.reset();
      ctrl.play({ mode: 'once' });
      if (btnPlay) btnPlay.classList.add('active');
      // 前版も同期 once
      if (prevCtrl) prevCtrl.reset();
    });
  }

  if (btnReset) {
    btnReset.addEventListener('click', () => {
      userPaused = true;
      const fix = selectFixture ? selectFixture.value : 'default';
      const seed = inputSeed ? parseInt(inputSeed.value, 10) || 1 : 1;
      ctrl.reset(fix, seed);
      if (prevCtrl) prevCtrl.reset(fix, seed);
      if (btnPlay) btnPlay.classList.remove('active');
    });
  }

  if (btnLoop) {
    btnLoop.addEventListener('click', () => {
      isLoop = !isLoop;
      btnLoop.textContent = `ループ: ${isLoop ? 'ON' : 'OFF'}`;
      btnLoop.classList.toggle('active', isLoop);
    });
  }

  if (btnSound && hasAudioHook) {
    btnSound.addEventListener('click', () => {
      isSoundActive = !isSoundActive;
      btnSound.textContent = `音: ${isSoundActive ? 'ON' : 'OFF'}`;
      btnSound.classList.toggle('active', isSoundActive);
    });
  }

  if (btnReducedMotion) {
    btnReducedMotion.addEventListener('click', () => {
      isReducedMotion = !isReducedMotion;
      btnReducedMotion.textContent = `Reduced Motion: ${isReducedMotion ? 'ON' : 'OFF'}`;
      btnReducedMotion.classList.toggle('active', isReducedMotion);
      ctrl.setReducedMotion(isReducedMotion);
      if (prevCtrl) prevCtrl.setReducedMotion(isReducedMotion);
      if (isReducedMotion && btnPlay) {
        btnPlay.classList.remove('active');
      }
    });
  }

  // Fixture 変更: pause & reset して再描画
  if (selectFixture) {
    selectFixture.addEventListener('change', () => {
      userPaused = true;
      const fix = selectFixture.value;
      ctrl.pause();
      ctrl.setFixture(fix);
      if (prevCtrl) {
        prevCtrl.pause();
        prevCtrl.setFixture(fix);
      }
      if (btnPlay) btnPlay.classList.remove('active');
    });
  }

  // Seed 変更: pause & reset して再描画
  if (inputSeed) {
    inputSeed.addEventListener('change', () => {
      userPaused = true;
      const seed = parseInt(inputSeed.value, 10) || 1;
      ctrl.pause();
      ctrl.setSeed(seed);
      if (prevCtrl) {
        prevCtrl.pause();
        prevCtrl.setSeed(seed);
      }
      if (btnPlay) btnPlay.classList.remove('active');
    });
  }

  // スライダーシーク (range と numeric 同期)
  if (seekSlider) {
    seekSlider.addEventListener('input', (e) => {
      userPaused = true;
      const val = parseFloat(e.target.value);
      ctrl.pause();
      ctrl.seek(val);
      if (prevCtrl) prevCtrl.seek(val);
      updateTimeUI(val, durationMs);
      if (btnPlay) btnPlay.classList.remove('active');
    });
  }

  // numeric固定時刻入力 (秒単位)
  if (timeNumericInput) {
    timeNumericInput.addEventListener('input', (e) => {
      userPaused = true;
      let sec = parseFloat(e.target.value);
      if (isNaN(sec)) sec = 0;
      const ms = Math.max(0, Math.min(sec * 1000, durationMs));
      ctrl.pause();
      ctrl.seek(ms);
      if (prevCtrl) prevCtrl.seek(ms);
      updateTimeUI(ms, durationMs);
      if (btnPlay) btnPlay.classList.remove('active');
    });
  }

  // 代表時刻ボタン群 (0%, 25%, 50%, 75%, 100%)
  btnTimeSteps.forEach(btn => {
    btn.addEventListener('click', () => {
      userPaused = true;
      const ratio = parseFloat(btn.dataset.ratio || '0');
      const targetMs = durationMs * ratio;
      ctrl.pause();
      ctrl.seek(targetMs);
      if (prevCtrl) prevCtrl.seek(targetMs);
      updateTimeUI(targetMs, durationMs);
      if (btnPlay) btnPlay.classList.remove('active');
    });
  });

  // 画面外 (IntersectionObserver < 10%) で不要更新停止 & 前版ビューポート監視
  const vpWrapper = viewportEl.closest('.card-viewport-wrapper') || viewportEl;
  const visibilityMgr = createVisibilityManager({
    onVisible: () => {
      visibleMain = true;
      // 可視復帰時: ユーザーpauseでなければリセットして自動loop再開
      if (!userPaused && !isReducedMotion && !document.hidden) {
        if(wasHidden) ctrl.reset();
        wasHidden = false;
        ctrl.play({ mode: isLoop ? 'loop' : 'once' });
        if (btnPlay) btnPlay.classList.add('active');
      }
    },
    onHidden: () => {
      visibleMain = false;
      wasHidden = true;
      ctrl.pause();
      if (prevCtrl) prevCtrl.pause();
      if (btnPlay) btnPlay.classList.remove('active');
    }
  });
  visibilityMgr.observe(vpWrapper);

  // 前版比較枠の画面外更新停止
  if (prevViewportEl) {
    const prevWrapper = prevViewportEl.closest('.card-viewport-wrapper') || prevViewportEl;
    const prevVisMgr = createVisibilityManager({
      onVisible: () => { visiblePrevious=true; if(prevCtrl)prevCtrl.seek(ctrl.getState().currentTimeMs); },
      onHidden: () => {
        visiblePrevious=false;
        if (prevCtrl) prevCtrl.pause();
      }
    });
    prevVisMgr.observe(prevWrapper);
  }

  // document.hidden (タブ切り替え) 連動
  document.addEventListener('visibilitychange', () => {
    document.body.dataset.visibilityEvents=String(Number(document.body.dataset.visibilityEvents||0)+1);
    if (document.hidden) {
      ctrl.pause();
      if (prevCtrl) prevCtrl.pause();
      document.body.dataset.lastHiddenState=JSON.stringify(ctrl.getState());
    } else {
      // visible 復帰: リセットして自動loop再開 (ユーザーpauseは尊重)
      if (visibleMain && !userPaused && !isReducedMotion) {
        ctrl.reset();
        if (prevCtrl) prevCtrl.reset();
        ctrl.play({ mode: isLoop ? 'loop' : 'once' });
        if (btnPlay) btnPlay.classList.add('active');
      }
    }
  });

  // 初期再生
  await ctrl.ready();
  if (visibleMain && !userPaused && !isReducedMotion && effect.module) {
    ctrl.play({ mode: 'loop' });
    if (btnPlay) btnPlay.classList.add('active');
  }
}

/**
 * 評価記録・レビュー証拠・画像リンク・素材スロット表示レンダラー
 */
async function renderReviewSection(effect, container) {
  if (!container) return;

  let review=null;
  if(effect.reviewRef){
    try {const res=await fetch(effect.reviewRef);if(!res.ok)throw Error('HTTP '+res.status);review=await res.json();}
    catch(error){review={status:'NOT_TESTED',error:String(error)};}
  }
  const scores = review ? {status:review.previewStatus,mandatory:review.mandatory,scores:review.scores,scoreReasons:review.scoreReasons,individualCriteria:review.individualCriteria,unmet:review.unmet} : effect.scores || { status: 'NOT_TESTED' };
  const reviewRef = effect.reviewRef || '';
  const mediaList = [...(effect.media || []),...(review?.evidence || []).map(e=>({type:'image',url:e.url,title:e.label+' / '+e.timeMs+'ms'}))];
  const targetSlots = effect.implementationRef || '未実装 (NOT_TESTED)';
  const differences = effect.knownDifferences || '特記事項なし';

  let mediaHtml = '';
  if (mediaList.length > 0) {
    mediaHtml = `
      <div class="review-media-gallery" style="margin-top:10px;display:flex;flex-wrap:wrap;gap:10px;">
        ${mediaList.map(m => `
          <div class="media-thumb-card" style="border:1px solid #1f3154;border-radius:4px;overflow:hidden;background:#050811;max-width:200px;">
            <a href="${m.url || '#'}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;">
              ${m.type === 'image' || m.url.match(/\.(png|jpe?g|webp|gif)$/i) ? `
                <img src="${m.url}" alt="${m.title || 'エビデンス画像'}" style="width:100%;height:120px;object-fit:cover;display:block;" />
              ` : `
                <div style="height:80px;display:flex;align-items:center;justify-content:center;color:#38bdf8;font-size:0.8rem;padding:8px;">${m.type || 'FILE'}: ${m.title || '資料'}</div>
              `}
              <div style="padding:6px;font-size:0.75rem;color:#94a3b8;border-top:1px solid #1f3154;">${m.title || '画像リンク'}</div>
            </a>
          </div>
        `).join('')}
      </div>
    `;
  }

  let reviewRefHtml = `<span style="color:#64748b;">未登録 (NOT_TESTED)</span>`;
  if (reviewRef) {
    if (reviewRef.startsWith('http://') || reviewRef.startsWith('https://') || reviewRef.endsWith('.md') || reviewRef.endsWith('.json')) {
      reviewRefHtml = `<a href="${reviewRef}" target="_blank" rel="noopener" style="color:#38bdf8;text-decoration:underline;">${reviewRef}</a>`;
    } else {
      reviewRefHtml = `<code style="color:#38bdf8;">${reviewRef}</code>`;
    }
  }

  container.innerHTML = `
    <div class="review-box" style="padding:14px;background:#0d1527;border:1px solid #1f3154;border-radius:8px;">
      <div style="margin-bottom:10px;">
        <h4 style="font-size:0.9rem;color:#e6f1ff;margin-bottom:4px;">採点評価 (Scores / Reasons):</h4>
        <pre class="scores-json-view" style="max-height:160px;overflow-y:auto;background:#050811;border:1px solid #1f3154;padding:8px;border-radius:4px;font-family:monospace;font-size:0.75rem;color:#00e5ff;">${JSON.stringify(scores, null, 2)}</pre>
      </div>

      <div style="margin-bottom:8px;">
        <strong style="font-size:0.8rem;color:#94a3b8;">審査エビデンス参照:</strong> ${reviewRefHtml}
      </div>

      <div style="margin-bottom:8px;">
        <strong style="font-size:0.8rem;color:#94a3b8;">本番実装スロット (targetassetrefs):</strong>
        <div style="color:#e2e8f0;font-size:0.8rem;margin-top:2px;font-family:monospace;background:#080d1a;padding:4px 8px;border-radius:4px;border:1px solid #1f3154;">${targetSlots}</div>
      </div>

      <div style="margin-bottom:8px;">
        <strong style="font-size:0.8rem;color:#94a3b8;">既知の差異 / 制作前提:</strong>
        <div style="color:#cbd5e1;font-size:0.8rem;margin-top:2px;">${differences}</div>
      </div>

      ${mediaHtml ? `
        <div style="margin-top:10px;">
          <strong style="font-size:0.8rem;color:#94a3b8;">エビデンス画像 / メディア:</strong>
          ${mediaHtml}
        </div>
      ` : ''}
    </div>
  `;
}

// ページロード時自動初期化
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDetailPage);
  } else {
    initDetailPage();
  }
}
