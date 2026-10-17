/**
 * sites/effects-preview/dist/core.js
 * 共通プレビュー基盤コアコントローラー & ヘルパー
 *
 * モジュールrenderer契約:
 *   export const durationMs = ...;
 *   export const loopHoldMs = ...;
 *   export const fixtures = [...];
 *   export function render(host, { timeMs, fixture, seed, manual, onAction, reducedMotion })
 *
 * core契約:
 *   createEffectController(container, effect, options) -> controller
 *   controller.play({ mode: 'loop' | 'once' })
 *   controller.pause()
 *   controller.seek(timeMs)
 *   controller.reset(fixture, seed)
 *   controller.dispose()
 *   controller.getState()
 *   controller.ready()
 *
 * デバッグ用DOM属性 (host/container):
 *   data-time-ms
 *   data-playing
 *   data-mode
 *   data-render-count
 *   data-updates
 *   data-render-p95-ms
 *   data-render-last-ms
 */

/**
 * プレースホルダー用レンダラー (モジュール未実装時)
 * animation処理を行わず、未作成表示を静的に維持
 */
export function createPlaceholderRenderer(effect) {
  return {
    isPlaceholder: true,
    durationMs: effect.durationMs || 3000,
    loopHoldMs: effect.loopHoldMs != null ? effect.loopHoldMs : 1000,
    fixtures: (effect.fixtures && effect.fixtures.length > 0) ? effect.fixtures : ['default'],
    render(host, { timeMs, fixture, seed, manual, onAction, reducedMotion }) {
      const dur = effect.durationMs || 3000;
      const progress = Math.min(1, Math.max(0, dur > 0 ? timeMs / dur : 0));
      const pct = (progress * 100).toFixed(1);
      const isApproved = effect.approved && effect.approved.version;

      host.innerHTML = `
        <div class="card-placeholder" style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:12px;text-align:center;">
          <div class="placeholder-badge" style="margin-bottom:6px;font-size:0.75rem;padding:2px 8px;border-radius:4px;border:1px solid #334155;background:#0f172a;color:#38bdf8;">
            ${effect.effectId} : ${effect.artifactKind || 'BROWSER_PROTOTYPE'}
          </div>
          <div class="placeholder-text" style="font-weight:600;font-size:0.85rem;color:#94a3b8;margin-bottom:4px;">
            ${isApproved ? '【合格版レンダラー未登録】' : '【未作成】プレースホルダー'}
          </div>
          <div style="font-size:0.75rem;color:#64748b;font-family:monospace;">
            time: ${Math.round(timeMs)}ms / ${dur}ms (${pct}%)
          </div>
          <div style="font-size:0.7rem;color:#475569;margin-top:4px;">
            fixture: ${fixture || 'default'} | seed: ${seed || 1} ${reducedMotion ? '| reduced-motion' : ''}
          </div>
          <div style="font-size:0.68rem;color:#f59e0b;margin-top:6px;">
            ※ 本番演出実素材未検証 (NOT_TESTED)
          </div>
        </div>
      `;
    }
  };
}

/**
 * コアコントローラーの生成
 * @param {HTMLElement} container 描画先のDOMノード
 * @param {Object} effect manifestのエントリ
 * @param {Object} options { fixture, seed, reducedMotion, loopHoldMs, onUpdate, onEnded, onError, onAction, useApproved }
 */
export function createEffectController(container, effect, options = {}) {
  if(options.useApproved && effect.approved) effect={...effect,...effect.approved};
  let isPlaying = false;
  let mode = 'loop'; // 'loop' | 'once'
  let currentTimeMs = 0;
  let currentFixture = options.fixture || (effect.fixtures && effect.fixtures[0]) || 'default';
  let currentSeed = options.seed != null ? options.seed : 1;
  let reducedMotion = options.reducedMotion != null
    ? options.reducedMotion
    : (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false);

  let renderer = null;
  let durationMs = effect.durationMs || 3000;
  let loopHoldMs = options.loopHoldMs != null ? options.loopHoldMs : (effect.loopHoldMs != null ? effect.loopHoldMs : 1000);

  let lastTimestamp = 0;
  let rafId = null;
  let holdRemainingMs = 0;
  let isHolding = false;

  let renderCount = 0;
  let updatesCount = 0;
  let loopsCount = 0;
  const frameIntervals=[];

  // 計時・デバッグカウンター (render計時 p95)
  const renderDurations = [];
  const MAX_SAMPLES = 60;
  let renderP95Ms = 0;
  let lastRenderMs = 0;

  let isDisposed = false;
  let isReady = false;
  let manualOnce = false;
  let pendingPlayIntent = null; // { mode } if play() called before ready

  // DOM初期化
  container.setAttribute('data-effect-id', effect.effectId || '');
  container.setAttribute('data-time-ms', '0');
  container.setAttribute('data-playing', 'false');
  container.setAttribute('data-mode', mode);
  container.setAttribute('data-render-count', '0');
  container.setAttribute('data-updates', '0');
  container.setAttribute('data-loops', '0');
  container.setAttribute('data-frame-p95-ms', '0.00');
  container.setAttribute('data-render-p95-ms', '0.00');

  // モジュールロード
  const modulePath = options.useApproved && effect.approved
    ? effect.approved.module
    : effect.module;

  const loadPromise = (async () => {
    if (modulePath) {
      try {
        const mod = await import(modulePath);
        if (isDisposed) return;
        renderer = {
          isPlaceholder: false,
          durationMs: mod.durationMs != null ? mod.durationMs : durationMs,
          loopHoldMs: mod.loopHoldMs != null ? mod.loopHoldMs : loopHoldMs,
          fixtures: mod.fixtures || effect.fixtures || ['default'],
          dispose: typeof mod.dispose === 'function' ? mod.dispose : null,
          render: typeof mod.render === 'function' ? mod.render : null
        };
        if (renderer.durationMs != null) durationMs = renderer.durationMs;
        if (renderer.loopHoldMs != null) loopHoldMs = renderer.loopHoldMs;

        if (!renderer.render) {
          console.warn(`[core] Module ${modulePath} does not export render function, using placeholder`);
          renderer = createPlaceholderRenderer(effect);
        }
      } catch (err) {
        if (isDisposed) return;
        console.error(`[core] Failed to load module ${modulePath} for ${effect.effectId}:`, err);
        // Keep the caller's error/retry UI; a placeholder must not overwrite it.
        renderer = {isPlaceholder:true,isError:true,render:null};
        if (options.onError) options.onError(err);
        else container.textContent='演出素材を読み込めませんでした。単体作業ページで再試行してください。';
      }
    } else {
      renderer = createPlaceholderRenderer(effect);
    }

    if (isDisposed) return;
    isReady = true;
    if (reducedMotion) currentTimeMs = durationMs;

    // 初期静的描画
    triggerRender(false);

    // ready前にplayが呼ばれていた場合の処理 (disposedチェック済み)
    if (pendingPlayIntent && !isDisposed) {
      const intent = pendingPlayIntent;
      pendingPlayIntent = null;
      startPlayback(intent.mode);
    }
  })();

  function triggerRender(manual = false) {
    if (isDisposed || !renderer || !renderer.render) return;

    // document.hidden 時の描画スキップ保護
    if (typeof document !== 'undefined' && document.hidden && !manual) {
      return;
    }

    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    renderCount++;
    try {
      renderer.render(container, {
        timeMs: currentTimeMs,
        fixture: currentFixture,
        seed: currentSeed,
        manual,
        onAction: (actionName, payload) => {
          if (options.onAction) options.onAction(actionName, payload);
        },
        reducedMotion
      });
    } catch (e) {
      console.error(`[core] Render error in ${effect.effectId}:`, e);
      if (options.onError) options.onError(e);
    }
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    lastRenderMs = t1 - t0;
    renderDurations.push(lastRenderMs);
    if (renderDurations.length > MAX_SAMPLES) renderDurations.shift();

    // p95 計算
    const sorted = [...renderDurations].sort((a, b) => a - b);
    const p95Idx = Math.floor(sorted.length * 0.95);
    renderP95Ms = sorted[Math.min(p95Idx, sorted.length - 1)] || 0;

    container.setAttribute('data-time-ms', String(Math.round(currentTimeMs)));
    container.setAttribute('data-render-count', String(renderCount));
    container.setAttribute('data-render-last-ms', lastRenderMs.toFixed(2));
    container.setAttribute('data-render-p95-ms', renderP95Ms.toFixed(2));
  }

  function step(timestamp) {
    if (!isPlaying || isDisposed) return;

    // document.hidden 安全性: 非表示中は時計進行を一時中断
    if (typeof document !== 'undefined' && document.hidden) {
      controller.pause();
      return;
    }

    // プレースホルダーの場合はアニメーション処理を行わず停止 (未作成display)
    if (renderer && renderer.isPlaceholder) {
      isPlaying = false;
      container.setAttribute('data-playing', 'false');
      return;
    }

    if (!lastTimestamp) {
      lastTimestamp = timestamp;
    }
    const delta = timestamp - lastTimestamp;
    lastTimestamp = timestamp;
    if(delta>0) {
      frameIntervals.push(delta); if(frameIntervals.length>600)frameIntervals.shift();
      const sorted=[...frameIntervals].sort((a,b)=>a-b);
      container.dataset.frameP95Ms=sorted[Math.min(sorted.length-1,Math.floor(sorted.length*.95))].toFixed(2);
    }

    updatesCount++;
    container.setAttribute('data-updates', String(updatesCount));

    if (reducedMotion && !manualOnce) {
      // Reduced motion: 代表終点（単発完了位置）に固定しアニメーションを停止
      currentTimeMs = durationMs;
      triggerRender(false);
      if (options.onUpdate) {
        options.onUpdate(currentTimeMs, durationMs, { holding: false, done: true });
      }
      isPlaying = false;
      container.setAttribute('data-playing', 'false');
      if (options.onEnded) options.onEnded();
      return;
    }

    if (isHolding) {
      holdRemainingMs -= delta;
      if (holdRemainingMs <= 0) {
        isHolding = false;
        holdRemainingMs = 0;
        currentTimeMs = 0; // ループ開始へリセット
        loopsCount++;container.dataset.loops=String(loopsCount);
        triggerRender(false);
        if (options.onUpdate) {
          options.onUpdate(currentTimeMs, durationMs, { holding: false, done: false });
        }
      }
    } else {
      currentTimeMs += delta;
      if (currentTimeMs >= durationMs) {
        currentTimeMs = durationMs;
        triggerRender(false);

        if (mode === 'once') {
          // onceモード: 終点を確実に保持し、終了
          isPlaying = false;
          container.setAttribute('data-playing', 'false');
          if (options.onUpdate) {
            options.onUpdate(currentTimeMs, durationMs, { holding: false, done: true });
          }
          if (options.onEnded) {
            options.onEnded();
          }
          return;
        } else {
          // loopモード: 終点保持時間 (loopHoldMs) 待機
          if (loopHoldMs > 0) {
            isHolding = true;
            holdRemainingMs = loopHoldMs;
          } else {
            currentTimeMs = 0;
            loopsCount++;container.dataset.loops=String(loopsCount);
            triggerRender(false);
          }
          if (options.onUpdate) {
            options.onUpdate(currentTimeMs, durationMs, { holding: isHolding, done: false });
          }
        }
      } else {
        triggerRender(false);
        if (options.onUpdate) {
          options.onUpdate(currentTimeMs, durationMs, { holding: false, done: false });
        }
      }
    }

    rafId = requestAnimationFrame(step);
  }

  function startPlayback(playMode = 'loop') {
    if (isDisposed) return;
    mode = playMode;
    manualOnce = playMode === 'once';
    container.setAttribute('data-mode', mode);

    // プレースホルダーの場合はアニメーション再生を開始しない (未作成display)
    if (renderer && renderer.isPlaceholder) {
      isPlaying = false;
      container.setAttribute('data-playing', 'false');
      triggerRender(false);
      return;
    }

    if (reducedMotion && !manualOnce) {
      // Reduced motion: 終点を1回表示して停止
      currentTimeMs = durationMs;
      isPlaying = false;
      container.setAttribute('data-playing', 'false');
      triggerRender(false);
      if (options.onUpdate) options.onUpdate(currentTimeMs, durationMs, { holding: false, done: true });
      if (options.onEnded) options.onEnded();
      return;
    }

    if (isPlaying) return;
    isPlaying = true;
    lastTimestamp = 0;
    container.setAttribute('data-playing', 'true');
    rafId = requestAnimationFrame(step);
  }

  const controller = {
    play({ mode: playMode = 'loop' } = {}) {
      if (isDisposed) return;

      // モジュール未インポート完了時は ready まで再生クロックを開始しない
      if (!isReady) {
        pendingPlayIntent = { mode: playMode };
        container.setAttribute('data-mode', playMode);
        return;
      }

      startPlayback(playMode);
    },

    pause() {
      if (isDisposed && !isPlaying && !rafId) return;
      pendingPlayIntent = null;
      isPlaying = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      container.setAttribute('data-playing', 'false');
    },

    seek(timeMs) {
      if (isDisposed) return;
      this.pause();
      isHolding = false;
      holdRemainingMs = 0;
      currentTimeMs = Math.max(0, Math.min(timeMs, durationMs));
      triggerRender(true);
      if (options.onUpdate) {
        options.onUpdate(currentTimeMs, durationMs, { holding: false, done: currentTimeMs >= durationMs });
      }
    },

    reset(fixture, seed) {
      if (isDisposed) return;
      this.pause();
      isHolding = false;
      holdRemainingMs = 0;
      currentTimeMs = 0;
      if (fixture !== undefined) currentFixture = fixture;
      if (seed !== undefined) currentSeed = seed;
      triggerRender(true);
      if (options.onUpdate) {
        options.onUpdate(0, durationMs, { holding: false, done: false });
      }
    },

    setFixture(fixture) {
      if (isDisposed) return;
      currentFixture = fixture;
      // setFixtureは時刻をresetして表示
      this.reset(fixture, currentSeed);
    },

    setSeed(seed) {
      if (isDisposed) return;
      currentSeed = seed;
      // setSeedは時刻をresetして表示
      this.reset(currentFixture, seed);
    },

    setReducedMotion(enabled) {
      reducedMotion = Boolean(enabled);
      if (reducedMotion) {
        this.pause();
        currentTimeMs = durationMs;
        triggerRender(false);
        if (options.onUpdate) options.onUpdate(currentTimeMs, durationMs, {holding:false,done:true});
      }
    },

    dispose() {
      // disposeがisDisposed=true後pauseでRAF取消無効になるのを防ぐため、pauseを先に行う
      this.pause();
      isDisposed = true;
      pendingPlayIntent = null;
      if(renderer?.dispose) renderer.dispose(container);
      container.innerHTML = '';
      renderer = null;
    },

    getState() {
      return {
        isPlaying,
        currentTimeMs,
        durationMs,
        loopHoldMs,
        mode,
        fixture: currentFixture,
        seed: currentSeed,
        reducedMotion,
        isHolding,
        renderCount,
        updatesCount,
        renderP95Ms,
        lastRenderMs,
        isDisposed,
        isReady,
        isPlaceholder: Boolean(renderer && renderer.isPlaceholder)
      };
    },

    ready() {
      return loadPromise;
    }
  };

  return controller;
}

/**
 * 共有IntersectionObserver管理
 * ヒステリシス: min(カード面積, viewport面積) に対し >=25% で開始、<10% で停止
 */
export function createVisibilityManager({ onVisible, onHidden }) {
  const options = {
    root: null,
    rootMargin: '0px',
    threshold: [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.5, 0.75, 1.0]
  };

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      const el = entry.target;
      const intersectArea = entry.intersectionRect.width * entry.intersectionRect.height;
      const targetArea = entry.boundingClientRect.width * entry.boundingClientRect.height;
      const vpArea = window.innerWidth * window.innerHeight;
      const refArea = Math.min(targetArea, vpArea);
      const ratio = refArea > 0 ? (intersectArea / refArea) : 0;

      if (ratio >= 0.25) {
        onVisible(el);
      } else if (ratio < 0.10) {
        onHidden(el);
      }
    });
  }, options);

  return observer;
}
