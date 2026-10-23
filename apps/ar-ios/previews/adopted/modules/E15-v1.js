// dist/modules/E15-v1.js
// E15: 星模様の共鳴・応答観測 (Browser prototype - Round 2)
// 既存createSubstanceによる実3352三角形mesh・17星16辺幾何構造および正規A/B偽装fixtureを再利用
// 全フェーズ(0-10s、共鳴・安定含む)で正規3層(A/B/星+dummy)を同条件(wipeA=0, wipeB=0, standby=1)で0.15低発光維持し正解単離を防止
// 4s以降の局所共鳴は局所実グラフ(71683->68702->66657->68002の4節点3辺)へのみ重畳、max合成で正解線プロファイルの肥大を防止
// 干渉解除(0-3s): 強化残留収差(メッシュ面応答＋quietRadius境界バンド、muted cyan 最大0.62)が中心から外へ静まり3sで完全消失
// 局所共鳴(4-7s): 4000msから連続立ち上がり(初動120msランプイン、初期トレイル0.28)、通過辺トレイル保持、6850-7000msで0.28->0.68収束
// 2D Canvas overlay全廃、自律RAF/timer禁止、WeakMap完全独立

import {
  pattern,
  stars,
  sourceCamera,
  createSubstance,
  projectStars,
  pulseGraph
} from '/modules/E15-surface.js';

export const fixtures = [
  'timeline',
  'removing',
  'awaiting-result',
  'resonance',
  'stable'
];

export const durationMs = 10000;
export const loopHoldMs = 2000;

const mountInstances = new WeakMap();

// 非clipおよび下部共鳴UIとの非干渉を優先したフレーミング
const FRAMING = {
  scale: 2.25,
  center: [0.5, 0.49]
};

const BG_COLOR = '#030712';

/**
 * hostに対するDOM構造とレンダラーの初期化（同期・1回のみ）
 * 2D Canvas overlayおよび下部2字幕枠は全廃
 */
function ensureMounted(hostRoot) {
  let instance = mountInstances.get(hostRoot);
  if (instance) return instance;

  hostRoot.style.position = 'relative';
  hostRoot.style.background = BG_COLOR;
  hostRoot.style.overflow = 'hidden';

  // 3D Substanceシーンコンテナ
  const scene = document.createElement('div');
  scene.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(100%,640px);aspect-ratio:4/3;';
  hostRoot.append(scene);

  let substance = null;
  try {
    substance = createSubstance(scene);
  } catch (err) {
    scene.remove();
    throw err;
  }

  // 上部HUDコンテナ（日本語のみ・英語装飾バーなし・下部UI非干渉・外部スタイル継承保護）
  const hud = document.createElement('div');
  hud.className = 'e15-hud';
  hud.style.position = 'absolute';
  hud.style.top = '0';
  hud.style.left = '0';
  hud.style.right = '0';
  hud.style.pointerEvents = 'none';
  hud.style.boxSizing = 'border-box';
  hud.style.padding = 'clamp(10px, 2.5vw, 18px)';
  hud.style.display = 'flex';
  hud.style.justifyContent = 'space-between';
  hud.style.alignItems = 'center';
  hud.style.fontFamily = 'monospace, sans-serif';
  hud.style.lineHeight = '1.2';
  hud.style.letterSpacing = 'normal';
  hud.style.textAlign = 'left';
  hud.style.userSelect = 'none';

  const badgePhase = document.createElement('div');
  badgePhase.className = 'e15-badge-phase';
  badgePhase.style.fontSize = 'clamp(10px, 2vw, 12px)';
  badgePhase.style.letterSpacing = '0.06em';
  badgePhase.style.padding = '4px 8px';
  badgePhase.style.background = 'rgba(6, 14, 28, 0.85)';
  badgePhase.style.border = '1px solid rgba(56, 189, 248, 0.35)';
  badgePhase.style.borderRadius = '3px';
  badgePhase.style.color = '#93c5fd';
  badgePhase.textContent = '信号観測';

  const badgeProtocol = document.createElement('div');
  badgeProtocol.className = 'e15-badge-protocol';
  badgeProtocol.style.fontSize = 'clamp(10px, 2vw, 12px)';
  badgeProtocol.style.letterSpacing = '0.08em';
  badgeProtocol.style.padding = '4px 8px';
  badgeProtocol.style.background = 'rgba(15, 23, 42, 0.85)';
  badgeProtocol.style.border = '1px solid rgba(148, 163, 184, 0.35)';
  badgeProtocol.style.borderRadius = '3px';
  badgeProtocol.style.color = '#94a3b8';
  badgeProtocol.textContent = '残留干渉';

  hud.appendChild(badgePhase);
  hud.appendChild(badgeProtocol);
  hostRoot.appendChild(hud);

  instance = {
    substance,
    scene,
    hud,
    badgePhase,
    badgeProtocol,
    lastStage: null,
    disposed: false
  };

  mountInstances.set(hostRoot, instance);
  return instance;
}

/**
 * 親時間駆動のメインレンダラー (自律RAF/timerなし、時間決定的)
 */
export function render(hostRoot, state = {}) {
  const {
    timeMs = 0,
    fixture = 'timeline',
    seed = 1,
    manual = false,
    onAction = null,
    reducedMotion = false
  } = state;

  const inst = ensureMounted(hostRoot);
  if (!inst || inst.disposed || !inst.substance) return;

  // 時間とfixtureのマッピング (時間決定的・クランプ・独立fixture対応)
  const rawTime = Number(timeMs);
  const safeTime = Number.isFinite(rawTime) ? rawTime : 0;
  const clampedTime = Math.max(0, Math.min(durationMs, safeTime));
  const norm = durationMs > 0 ? clampedTime / durationMs : 0;

  let effectiveTime = clampedTime;
  if (fixture === 'removing') {
    effectiveTime = norm * 2999;
  } else if (fixture === 'awaiting-result' || fixture === 'awaiting') {
    effectiveTime = 3000 + norm * 999;
  } else if (fixture === 'resonance') {
    effectiveTime = 4000 + norm * 2999;
  } else if (fixture === 'stable') {
    effectiveTime = 10000;
  }

  hostRoot.dataset.timeMs = String(clampedTime);
  hostRoot.dataset.effectiveTime = String(effectiveTime);
  hostRoot.dataset.fixture = fixture;
  hostRoot.dataset.reducedMotion = String(reducedMotion);

  // ステージ判定 (0-3s, 3-4s, 4-7s, 7-10s)
  let stage = 'removing';
  let stageT = 0.0;
  if (effectiveTime < 3000) {
    stage = 'removing';
    stageT = effectiveTime / 3000;
  } else if (effectiveTime < 4000) {
    stage = 'awaiting-result';
    stageT = (effectiveTime - 3000) / 1000;
  } else if (effectiveTime < 7000) {
    stage = 'resonance';
    stageT = (effectiveTime - 4000) / 3000;
  } else {
    stage = 'stable';
    stageT = Math.min(1.0, (effectiveTime - 7000) / 3000);
  }

  // 描画パラメータ初期値
  // 全フェーズで正規3層背景(wipeA=0, wipeB=0, standby=1, 0.15低発光)を維持
  let uStage = 0.0;
  let uWipeA = 0.0;
  let uWipeB = 0.0;
  let uStarStandby = 1.0;
  let uAberration = 0.0;
  let uPulseDistance = -1.0;
  let uPulseStrength = 0.0;
  let uPulseWidth = 0.016;
  let uTrailDistance = -1.0;
  let uTrailStrength = 0.0;
  let uLocalEmission = 0.0;
  const TINT = [0.38, 0.72, 0.98];
  let tint = TINT;

  const maxGraphDist = pulseGraph.maxDistance; // 0.138610053m (71683 -> 68702 -> 66657 -> 68002)

  if (reducedMotion) {
    // Reduced Motion: 安定終点（静定状態）を表示。自律pulseなし、10/20sec同画素
    uStage = 3.0;
    uWipeA = 0.0;
    uWipeB = 0.0;
    uStarStandby = 1.0;
    uAberration = 0.0;
    uPulseDistance = -1.0;
    uPulseStrength = 0.0;
    uPulseWidth = 0.016;
    uTrailDistance = maxGraphDist;
    uTrailStrength = 0.68;
    uLocalEmission = 0.68;
    tint = TINT;

    inst.badgePhase.textContent = '信号観測';
    inst.badgeProtocol.textContent = '応答安定';
    inst.badgeProtocol.style.color = '#93c5fd';
    inst.badgeProtocol.style.borderColor = 'rgba(147, 197, 253, 0.45)';
    inst.badgeProtocol.style.background = 'rgba(15, 23, 42, 0.85)';
  } else {
    if (stage === 'removing') {
      // 0〜3s: 干渉解除中
      // 背景3層(A/B/星+dummy)は同条件(uWipeA=0, uWipeB=0, uStarStandby=1)で0.15維持
      // 残留収差のみ中心から外側へ0-3sで静まる (3sで完全消失)
      uStage = 0.0;
      uWipeA = 0.0;
      uWipeB = 0.0;
      uStarStandby = 1.0;
      uAberration = 1.0 - stageT;
      uPulseDistance = -1.0;
      uPulseStrength = 0.0;
      uTrailDistance = -1.0;
      uTrailStrength = 0.0;
      uLocalEmission = 0.0;
      tint = TINT;

      inst.badgePhase.textContent = '信号観測';
      inst.badgeProtocol.textContent = '残留干渉';
      inst.badgeProtocol.style.color = '#94a3b8';
      inst.badgeProtocol.style.borderColor = 'rgba(148, 163, 184, 0.35)';
      inst.badgeProtocol.style.background = 'rgba(15, 23, 42, 0.85)';
    } else if (stage === 'awaiting-result') {
      // 3〜4s: 応答待機 (INTERFERENCE_REMOVAL_PRESENTED、解禁待ち)
      // 背景3層0.15維持、残留収差完全消失
      uStage = 1.0;
      uWipeA = 0.0;
      uWipeB = 0.0;
      uStarStandby = 1.0;
      uAberration = 0.0;
      uPulseDistance = -1.0;
      uPulseStrength = 0.0;
      uTrailDistance = -1.0;
      uTrailStrength = 0.0;
      uLocalEmission = 0.0;
      tint = TINT;

      inst.badgePhase.textContent = '信号観測';
      inst.badgeProtocol.textContent = '応答待ち';
      inst.badgeProtocol.style.color = '#e2e8f0';
      inst.badgeProtocol.style.borderColor = 'rgba(226, 232, 240, 0.45)';
      inst.badgeProtocol.style.background = 'rgba(30, 41, 59, 0.85)';
    } else if (stage === 'resonance') {
      // 4〜7s: 局所実グラフ共鳴往復 (4000msで0から連続立ち上がり)
      // 背景3層は0.15維持、局所実グラフのみトレイル＋パルスで重畳
      uStage = 2.0;
      uWipeA = 0.0;
      uWipeB = 0.0;
      uStarStandby = 1.0;
      uAberration = 0.0;
      tint = TINT;

      const resTimeMs = effectiveTime - 4000;

      if (resTimeMs < 1350) {
        // 往路 (forward): 0〜1350ms (71683 -> 68702 -> 66657 -> 68002)
        const t = resTimeMs / 1350;
        uPulseDistance = t * maxGraphDist;
        uTrailDistance = uPulseDistance;
        uPulseWidth = 0.016;

        // 初動120msで0から滑らかにランプイン
        if (resTimeMs < 120) {
          const ramp = resTimeMs / 120;
          const sRamp = ramp * ramp * (3.0 - 2.0 * ramp);
          uPulseStrength = 1.5 * sRamp;
          uTrailStrength = 0.28 * sRamp;
        } else {
          uPulseStrength = 1.5;
          uTrailStrength = 0.28;
        }
      } else if (resTimeMs < 1500) {
        // 約150msの間 (最遠端68002での滞留): 1350〜1500ms
        uPulseDistance = maxGraphDist;
        uTrailDistance = maxGraphDist;
        uPulseStrength = 1.1;
        uTrailStrength = 0.28;
        uPulseWidth = 0.020;
      } else if (resTimeMs < 2850) {
        // 復路echo (return echo toward 71683): 1500〜2850ms
        // 折り返し後は局所実グラフ全体(全3実辺4実節点)をトレイル保持
        const t = (resTimeMs - 1500) / 1350;
        uPulseDistance = maxGraphDist * (1.0 - t);
        uTrailDistance = maxGraphDist;
        uPulseStrength = 1.25;
        uTrailStrength = 0.28;
        uPulseWidth = 0.016;
      } else {
        // 収束・安定移行: 2850〜3000ms (150ms, 6850..7000ms)
        // トレイル強度0.28から0.68へ滑らかに収束、パルスは0へ滑らかに収束
        const convT = Math.min(1.0, Math.max(0.0, (resTimeMs - 2850) / 150));
        const sConv = convT * convT * (3.0 - 2.0 * convT);
        uPulseDistance = 0.0;
        uPulseStrength = 1.25 * (1.0 - sConv);
        uPulseWidth = 0.018;
        uTrailDistance = maxGraphDist;
        uTrailStrength = 0.28 + (0.68 - 0.28) * sConv;
      }

      inst.badgePhase.textContent = '信号観測';
      inst.badgeProtocol.textContent = '局所共鳴';
      inst.badgeProtocol.style.color = '#38bdf8';
      inst.badgeProtocol.style.borderColor = 'rgba(56, 189, 248, 0.55)';
      inst.badgeProtocol.style.background = 'rgba(8, 47, 73, 0.85)';
    } else {
      // 7〜10s: 安定終点 (静かな局所発光0.68保持、自律pulseなし、10/20sec同画素)
      uStage = 3.0;
      uWipeA = 0.0;
      uWipeB = 0.0;
      uStarStandby = 1.0;
      uAberration = 0.0;
      uPulseDistance = -1.0;
      uPulseStrength = 0.0;
      uPulseWidth = 0.016;
      uTrailDistance = maxGraphDist;
      uTrailStrength = 0.68;
      uLocalEmission = 0.68;
      tint = TINT;

      inst.badgePhase.textContent = '信号観測';
      inst.badgeProtocol.textContent = '応答安定';
      inst.badgeProtocol.style.color = '#93c5fd';
      inst.badgeProtocol.style.borderColor = 'rgba(147, 197, 253, 0.45)';
      inst.badgeProtocol.style.background = 'rgba(15, 23, 42, 0.85)';
    }
  }

  // 状態変更通知 (onActionがある場合、安全に通知。任意反応をゲートにしない)
  if (onAction && inst.lastStage !== stage) {
    inst.lastStage = stage;
    try {
      // Local visual stage only; no protocol or progression callback.
    } catch (e) {
      // 外部通知エラーでレンダラーを止めない
    }
  }

  // 3D Substance描画（実3352tri上の独立Filter発光層のみ、2D overlay全廃）
  inst.substance.draw({
    framing: FRAMING,
    tint,
    uWipeA,
    uWipeB,
    uStarStandby,
    uAberration,
    uPulseDistance,
    uPulseStrength,
    uPulseWidth,
    uTrailDistance,
    uTrailStrength,
    uLocalEmission,
    uStage
  });
}

/**
 * リソース破棄
 */
export function dispose(hostRoot) {
  const inst = mountInstances.get(hostRoot);
  if (!inst) return;

  inst.disposed = true;
  if (inst.substance && typeof inst.substance.dispose === 'function') {
    inst.substance.dispose();
  }

  if (inst.hud && inst.hud.parentNode) {
    inst.hud.parentNode.removeChild(inst.hud);
  }

  inst.scene.remove();
  mountInstances.delete(hostRoot);
}
