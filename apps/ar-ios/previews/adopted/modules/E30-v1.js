// dist/modules/E30-v1.js
// E30 Staff救済コマンド同期 Browser模型
// 契約: render(host, {timeMs, fixture, seed, manual, onAction, reducedMotion}), durationMs, loopHoldMs, fixtures, dispose

import { drawSurface, disposeSurface, CENTAURUS_STARS, CENTAURUS_EDGES } from './E30-surface.js';

export const durationMs = 5000;
export const loopHoldMs = 2000;
export const fixtures = [
  'timeline',
  'staff-step1',
  'staff-step2',
  'staff-step3',
  'duplicate-after-progress',
  'disconnected',
  'reconnect-no-replay',
  'next-session-reset'
];

// hostごとの独立したインスタンス管理 (WeakMap)
const instances = new WeakMap();

/**
 * プロトコル同期状態の純粋判定ロジック (外部テスト・検証用export)
 * @param {object} currentState
 * @param {object} action
 * @returns {object} newState
 */
export function resolveSyncState(currentState, action = {}) {
  const state = {
    sessionId: currentState?.sessionId || 'sess-2026-A',
    teamId: currentState?.teamId || 'team-01',
    connected: currentState?.connected ?? true,
    step: currentState?.step ?? 0,
    progress: currentState?.progress ?? 0,
    appliedRequestIds: [...(currentState?.appliedRequestIds || [])],
    coordinates: currentState?.coordinates || null,
    statusText: currentState?.statusText || 'STANDBY',
    error: currentState?.error || null,
    lastAction: action?.type || null
  };

  if (!action || !action.type) return state;

  switch (action.type) {
    case 'FINAL_PUZZLE_STEP_SET': {
      // 1. 未接続Staff要求は INVALID_STATE
      if (!state.connected) {
        state.error = 'INVALID_STATE';
        state.statusText = 'COMMAND REJECTED: INVALID_STATE (OFFLINE)';
        return state;
      }

      state.error = null;
      const reqId = action.overrideRequestId; const targetStep = action.step; if(typeof reqId!=='string'||!reqId||!Number.isInteger(targetStep)||targetStep<1||targetStep>3){state.error='INVALID_INPUT';return state;}

      // 2. overrideRequestId を session/team 別に一度だけ適用
      // 通常進行後の同ID重複で巻戻し/再演出しない
      if (state.appliedRequestIds.includes(reqId)) {
        state.statusText = 'DUPLICATE OVERRIDE IGNORED · PROGRESS PRESERVED';
        // 巻き戻しは行わない（現在のstep・progressを維持）
        return state;
      }

      // 新規 requestId の適用
      state.appliedRequestIds.push(reqId);


      // 現在の進捗よりも古いStepが来ても巻き戻さない
      if (targetStep < state.step) {
        state.statusText = `LOWER STEP ${targetStep} IGNORED · MAINTAINED STEP ${state.step}`;
        return state;
      }

      state.step = targetStep;
      if (targetStep === 1) {
        state.progress = 35;
        state.statusText = 'STAFF OVERRIDE: STEP 1 (35%) APPLIED';
      } else if (targetStep === 2) {
        state.progress = 65;
        state.statusText = 'STAFF OVERRIDE: STEP 2 (65%) APPLIED';
      } else if (targetStep === 3) {
        state.progress = 100;
        // payloadに座標無し、端末保持済みのローカルRA12h DEC+35°を表示
        state.coordinates = 'RA 12h 00m 00s / DEC +35° 00\' 00"';
        state.statusText = 'STAFF OVERRIDE: STEP 3 (100%) COMPLETED';
      }
      return state;
    }

    case 'LOCAL_STEP_COMPLETED': {
 state.step=Math.min(3,state.step+1); state.progress=[0,35,65,100][state.step]; state.statusText='LOCAL SCAN ACCEPTED'; return state;
 }
 case 'RESULT_ACCEPTED': {
      // 正常完了 RESULT accepted 後と Staff3 後に同じ星座/ローカル座標の結果
      state.step = 3;
      state.progress = 100;
      state.coordinates = 'RA 12h 00m 00s / DEC +35° 00\' 00"';
      state.statusText = 'RESULT ACCEPTED: CONSTELLATION & LOCAL COORD LOCKED';
      state.error = null;
      return state;
    }

    case 'DISCONNECT': {
      state.connected = false;
      state.statusText = 'NETWORK CONNECTION SEVERED';
      return state;
    }

    case 'RECONNECT': {
      state.connected = true;
      state.error = null;
      // 過去の指示は STATE_SYNC 再配信なし (reconnect-no-replay)
      state.statusText = 'RECONNECTED: NO REPLAY BROADCAST · READY FOR NEW REQUEST';
      return state;
    }

    case 'NEXT_SESSION': {
      // 次 session で適用済ID/進捗を reset
      const nextSessionId = action.sessionId || (state.sessionId === 'sess-2026-A' ? 'sess-2026-B' : 'sess-2026-A');
      return {
        sessionId: nextSessionId,
        teamId: state.teamId,
        connected: true,
        step: 0,
        progress: 0,
        appliedRequestIds: [],
        coordinates: null,
        statusText: `NEXT SESSION (${nextSessionId}): REGISTERS RESET`,
        error: null,
        lastAction: 'NEXT_SESSION'
      };
    }

    default:
      return state;
  }
}

/**
 * Fixtureごとの初期・確定状態を構築
 */
export function buildFixtureState(fixture, timeMs = 0, reducedMotion = false) {
  let baseState = {
    sessionId: 'sess-2026-A',
    teamId: 'team-01',
    connected: true,
    step: 0,
    progress: 0,
    appliedRequestIds: [],
    coordinates: null,
    statusText: 'STANDBY',
    error: null
  };

  switch (fixture) {
    case 'staff-step1':
      return resolveSyncState(baseState, {
        type: 'FINAL_PUZZLE_STEP_SET',
        step: 1,
        overrideRequestId: 'req-step-1'
      });

    case 'staff-step2':
      baseState = resolveSyncState(baseState, {
        type: 'FINAL_PUZZLE_STEP_SET',
        step: 1,
        overrideRequestId: 'req-step-1'
      });
      return resolveSyncState(baseState, {
        type: 'FINAL_PUZZLE_STEP_SET',
        step: 2,
        overrideRequestId: 'req-step-2'
      });

    case 'staff-step3':
      return resolveSyncState(baseState, {
        type: 'FINAL_PUZZLE_STEP_SET',
        step: 3,
        overrideRequestId: 'req-step-3'
      });

    case 'duplicate-after-progress': {
      // 通常進行でStep 2に到達した後に、同一ID(Step 1)が再送された状態
      let st = resolveSyncState(baseState, {
        type: 'FINAL_PUZZLE_STEP_SET',
        step: 1,
        overrideRequestId: 'req-dup-01'
      });
      st = resolveSyncState(st, { type: 'LOCAL_STEP_COMPLETED' });
      // 同一ID重複送信
      return resolveSyncState(st, {
        type: 'FINAL_PUZZLE_STEP_SET',
        step: 1,
        overrideRequestId: 'req-dup-01'
      });
    }

    case 'disconnected': {
      // 未接続状態でStaff要求が到着 -> INVALID_STATE
      let st = resolveSyncState(baseState, { type: 'DISCONNECT' });
      return resolveSyncState(st, {
        type: 'FINAL_PUZZLE_STEP_SET',
        step: 1,
        overrideRequestId: 'req-offline-01'
      });
    }

    case 'reconnect-no-replay': {
      // 切断後、再接続。過去指示は再配信されず、現在の進行状態を維持
      let st = resolveSyncState(baseState, {
        type: 'FINAL_PUZZLE_STEP_SET',
        step: 2,
        overrideRequestId: 'req-step-2'
      });
      st = resolveSyncState(st, { type: 'DISCONNECT' });
      return resolveSyncState(st, { type: 'RECONNECT' });
    }

    case 'next-session-reset': {
      // セッションAでStep 3完了後、新セッションBへ移行してリセット
      let st = resolveSyncState(baseState, {
        type: 'FINAL_PUZZLE_STEP_SET',
        step: 3,
        overrideRequestId: 'req-step-3'
      });
      return resolveSyncState(st, { type: 'NEXT_SESSION', sessionId: 'sess-2026-B' });
    }

    case 'timeline':
    default: {
      // timeline: 0〜5000ms の時間経過によるシミュレーション
      // reducedMotion の場合は durationMs (終点: 5000ms) で評価
      const effectiveTime = reducedMotion ? durationMs : Number(timeMs) || 0;
      const t = Math.max(0, Math.min(durationMs, effectiveTime));
      if (t < 1200) {
        return baseState;
      } else if (t < 2600) {
        return resolveSyncState(baseState, {
          type: 'FINAL_PUZZLE_STEP_SET',
          step: 1,
          overrideRequestId: 'req-timeline-1'
        });
      } else if (t < 4000) {
        let st = resolveSyncState(baseState, {
          type: 'FINAL_PUZZLE_STEP_SET',
          step: 1,
          overrideRequestId: 'req-timeline-1'
        });
        return resolveSyncState(st, {
          type: 'FINAL_PUZZLE_STEP_SET',
          step: 2,
          overrideRequestId: 'req-timeline-2'
        });
      } else {
        let st = resolveSyncState(baseState, {
          type: 'FINAL_PUZZLE_STEP_SET', step: 1, overrideRequestId: 'req-timeline-1'
        });
        st = resolveSyncState(st, {
          type: 'FINAL_PUZZLE_STEP_SET', step: 2, overrideRequestId: 'req-timeline-2'
        });
        return resolveSyncState(st, {
          type: 'FINAL_PUZZLE_STEP_SET', step: 3, overrideRequestId: 'req-timeline-3'
        });
      }
    }
  }
}

/**
 * Fixtureおよび描画条件に応じた遷移開始時刻 (settle) を取得
 */
export function getFixtureTransitionStartMs(fixture, timeMs = 0, reducedMotion = false) {
  switch (fixture) {
    case 'staff-step1':
    case 'staff-step2':
    case 'staff-step3':
      return 0;
    case 'duplicate-after-progress':
    case 'disconnected':
    case 'reconnect-no-replay':
    case 'next-session-reset':
      return null;
    case 'timeline':
    default: {
      const t = reducedMotion ? durationMs : Math.max(0, Math.min(durationMs, Number(timeMs) || 0));
      if (t < 1200) return 0;
      if (t < 2600) return 1200;
      if (t < 4000) return 2600;
      return 4000;
    }
  }
}

/**
 * E30 メイン描画契約関数
 */
export function render(host, {
  timeMs = 0,
  fixture = 'timeline',
  seed = 1,
  manual = false,
  onAction = null,
  reducedMotion = false
} = {}) {
  if (!host) return;

  let inst = instances.get(host);
  if (!inst) {
    // コンテナDOM構築 (332x249 host にフィット、min-height 380px 撤廃)
    const root = document.createElement('div');
    root.style.cssText = `
      position: relative;
      width: 100%;
      height: 100%;
      background: #020306;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      user-select: none;
      box-sizing: border-box;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace;
    `;

    // 演出Canvasコンテナ (min-height 0 でホストに合わせて柔軟に縮小)
    const canvasWrap = document.createElement('div');
    canvasWrap.style.cssText = 'position: relative; width: 100%; flex: 1 1 0; min-height: 0; overflow: hidden;';

    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%; display: block;';
    canvasWrap.appendChild(canvas);

    // レビュー用操作コントロールバー (コンパクトな折り返しバー、クリッピング防止)
    const toolbar = document.createElement('div');
    toolbar.style.cssText = `
      flex: 0 0 auto;
      background: rgba(10, 18, 30, 0.95);
      border-top: 1px solid #1c3d5a;
      padding: 3px 6px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 3px;
      z-index: 10;
      box-sizing: border-box;
    `;

    // ローカル比較ラベル
    const label = document.createElement('span');
    label.textContent = 'ローカル比較（実Staff APIではない）';
    label.style.cssText = `
      font: 600 12px monospace;
      color: #68a0c8;
      white-space: nowrap;
      padding-right: 2px;
      user-select: none;
    `;
    toolbar.appendChild(label);

    root.appendChild(canvasWrap);
    root.appendChild(toolbar);
    host.replaceChildren(root);

    inst = {
      root,
      canvasWrap,
      canvas,
      toolbar,
      state: null,
      lastFixture: null,
      lastReducedMotion: null,
      transitionStartMs: null,
      timeMs: 0,
      reducedMotion: false,
      seed: 1,
      onAction: null,
      buttons: [],
      clickHandler: null
    };

    // レビュー用ボタン群の生成
    const actionDefs = [
      { label: 'Step 1 (35%)', action: { type: 'FINAL_PUZZLE_STEP_SET', step: 1, overrideRequestId: 'req-btn-1' } },
      { label: 'Step 2 (65%)', action: { type: 'FINAL_PUZZLE_STEP_SET', step: 2, overrideRequestId: 'req-btn-2' } },
      { label: 'Step 3 (100%)', action: { type: 'FINAL_PUZZLE_STEP_SET', step: 3, overrideRequestId: 'req-btn-3' } },
      { label: '重複Step1送信', action: { type: 'FINAL_PUZZLE_STEP_SET', step: 1, overrideRequestId: 'req-btn-1' } },
      { label: '切断 (Offline)', action: { type: 'DISCONNECT' } },
      { label: '再接続 (Reconnect)', action: { type: 'RECONNECT' } },
      { label: '次Session (Reset)', action: { type: 'NEXT_SESSION' } },
      { label: '正常解(RESULT)', action: { type: 'RESULT_ACCEPTED' } }
    ];

    inst.clickHandler = (e) => {
      const btn = e.target.closest('button[data-action-index]');
      if (!btn) return;
      const idx = Number(btn.dataset.actionIndex);
      const def = actionDefs[idx];
      if (!def) return;

      const prevProgress = inst.state ? inst.state.progress : 0;
      // 状態の更新 (純粋な判定ロジック)
      const newState = resolveSyncState(inst.state, def.action);
      inst.state = newState;

      // Manual accepted progress change track render time as transitionStartMs; rejected/duplicate/reconnect do not restart settle.
      if (!newState.error && newState.progress > prevProgress) {
        inst.transitionStartMs = inst.timeMs;
      }

      // onAction コールバック呼び出し
      if (typeof inst.onAction === 'function') {
        try {
          inst.onAction({ action: def.action, newState: inst.state, fixture: inst.lastFixture });
        } catch (err) {
          console.warn('[E30-v1] onAction callback error:', err);
        }
      }

      // 再描画 (pure resolved state にメタデータを追加せず第3引数で渡す)
      drawSurface(inst.canvas, inst.state, {
        fixture: inst.lastFixture,
        timeMs: inst.timeMs,
        reducedMotion: inst.reducedMotion,
        transitionStartMs: inst.transitionStartMs,
        seed: inst.seed
      });
      updateHostDataset(host, inst.state, inst.timeMs, inst.lastFixture, inst.reducedMotion);
    };

    toolbar.addEventListener('click', inst.clickHandler);

    actionDefs.forEach((def, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.actionIndex = String(i);
      btn.textContent = def.label;
      btn.style.cssText = `
        background: #11283d;
        color: #b5e2f7;
        border: 1px solid #28577c;
        border-radius: 3px;
        padding: 2px 6px;
        font: 500 12px monospace;
        line-height: 1.2;
        cursor: pointer;
        box-sizing: border-box;
        white-space: nowrap;
        transition: background 0.15s, border-color 0.15s;
      `;
      btn.onmouseenter = () => { btn.style.background = '#1a3c5a'; btn.style.borderColor = '#00f0ff'; };
      btn.onmouseleave = () => { btn.style.background = '#11283d'; btn.style.borderColor = '#28577c'; };
      toolbar.appendChild(btn);
      inst.buttons.push(btn);
    });

    instances.set(host, inst);
  }

  inst.onAction = onAction;
  inst.timeMs = Number(timeMs) || 0;
  inst.reducedMotion = reducedMotion;
  inst.seed = seed != null ? seed : 1;
  inst.toolbar.style.display = manual ? 'flex' : 'none';

  // キャンバス寸法の更新 (DPR対応)
  const rect = inst.canvasWrap.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.max(1, Math.floor(rect.width * dpr));
  const targetH = Math.max(1, Math.floor(rect.height * dpr));

  if (inst.canvas.width !== targetW || inst.canvas.height !== targetH) {
    inst.canvas.width = targetW;
    inst.canvas.height = targetH;
  }

  // fixture変更または初期化時
  if (inst.lastFixture !== fixture || inst.lastReducedMotion !== reducedMotion || !inst.state) {
    inst.state = buildFixtureState(fixture, timeMs, reducedMotion);
    inst.lastFixture = fixture;
    inst.lastReducedMotion = reducedMotion;
    inst.transitionStartMs = getFixtureTransitionStartMs(fixture, timeMs, reducedMotion);
  } else if (fixture === 'timeline') {
    // timeline の場合は timeMs に応じて同期
    inst.state = buildFixtureState('timeline', timeMs, reducedMotion);
    inst.transitionStartMs = getFixtureTransitionStartMs('timeline', timeMs, reducedMotion);
  }

  // 描画実行 (タイマー・RAFなし、完全呼び出し駆動、pure state にメタデータ追加なし)
  drawSurface(inst.canvas, inst.state, {
    fixture: inst.lastFixture,
    timeMs: inst.timeMs,
    reducedMotion: inst.reducedMotion,
    transitionStartMs: inst.transitionStartMs,
    seed: inst.seed
  });

  // host.dataset への状態公開 (テスト・インスペクション用)
  updateHostDataset(host, inst.state, inst.timeMs, inst.lastFixture, inst.reducedMotion);
}

function updateHostDataset(host, state, timeMs, fixture, reducedMotion) {
  if (!host || !state) return;
  host.dataset.previewVersion = 'E30-v1-rescue-sync-20261018';
  host.dataset.fixture = String(fixture);
  host.dataset.timeMs = String(timeMs);
  host.dataset.step = String(state.step);
  host.dataset.progress = String(state.progress);
  host.dataset.connected = String(state.connected);
  host.dataset.sessionId = String(state.sessionId);
  host.dataset.coordinates = String(state.coordinates || '');
  host.dataset.status = String(state.statusText || '');
  host.dataset.error = String(state.error || '');
  host.dataset.overrideCount = String(state.appliedRequestIds.length);
  host.dataset.reducedMotion = String(reducedMotion);
  host.dataset.starsCount = String(CENTAURUS_STARS.length);
  host.dataset.edgesCount = String(16);
}

/**
 * リソース完全解放契約関数
 */
export function dispose(host) {
  if (!host) return;
  const inst = instances.get(host);
  if (!inst) return;

  if (inst.clickHandler) {
    inst.toolbar.removeEventListener('click', inst.clickHandler);
  }

  // Surface 解放呼び出し
  if (typeof disposeSurface === 'function') {
    try {
      disposeSurface(inst.canvas);
    } catch (err) {
      console.warn('[E30-v1] disposeSurface error:', err);
    }
  }

  // キャンバスのコンテキスト解放
  inst.canvas.width = 0;
  inst.canvas.height = 0;

  // DOMクリア
  inst.root.remove();
  host.replaceChildren();

  instances.delete(host);
}


