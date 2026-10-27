// dist/modules/E39-surface.js
// E39: 惑星点滅の白色化・鎮静 (Proxima b 停止波到達・異常信号消失・白色安定光)
//
// 厳格な準拠仕様:
// 1. ランダム星図・独自ダミー球・ダミーmeshの完全排除。
// 2. 実17星16辺および Proxima Centauri / Proxima b は centaurus.json (J2000 SIMBAD/Stellarium) を厳格に再利用。
// 3. 背景meshは既存 Draft07 3,352三角形 (black-bismuth-v1) のみ利用。
// 4. 赤い全画面点滅を禁止。到達前の異常は惑星局所のパルスと信号線として品位高く表現。
// 5. 青白い停止波が到達後、滑らかに赤から白へ移行し、異常信号波を完全消滅。
// 6. 終点は白い安定光と静かな軌道・余韻を保持（終点+10s後も残留パルス皆無）。
// 7. 自律RAF/timer完全排除。入力timeMsのみで決定論的に同期描画。
// 8. 390px幅スマホからデスクトップまで日本語可読性を確保。

import { loadBlackBismuthModel } from '/modules/black-bismuth.js';

// --- J2000 Centaurus 17 HIP Stars & Coordinates (from centaurus.json) ---
export const CENTAURUS_STARS = [
  { id: 56480, name: "* A Cen", ra: 173.6902, dec: -54.2641, xy: [0.113217, -0.030862], vMag: 4.607 },
  { id: 56561, name: "* lam Cen", ra: 173.9453, dec: -63.0198, xy: [0.112087, -0.090000], vMag: 3.14 },
  { id: 59196, name: "* del Cen", ra: 182.0896, dec: -50.7224, xy: [0.075998, -0.006940], vMag: 2.52 },
  { id: 60823, name: "* sig Cen", ra: 187.0099, dec: -50.2306, xy: [0.054195, -0.003619], vMag: 3.91 },
  { id: 61932, name: "* gam Cen", ra: 190.3793, dec: -48.9599, xy: [0.039265, 0.004965], vMag: 2.17 },
  { id: 65109, name: "* iot Cen", ra: 200.1492, dec: -36.7123, xy: [-0.004028, 0.087688], vMag: 2.73 },
  { id: 65936, name: "* d Cen", ra: 202.7611, dec: -39.4073, xy: [-0.015601, 0.069485], vMag: 3.88 },
  { id: 66657, name: "* eps Cen", ra: 204.9719, dec: -53.4664, xy: [-0.025398, -0.025474], vMag: 2.30 },
  { id: 67464, name: "* nu. Cen", ra: 207.3762, dec: -41.6877, xy: [-0.036052, 0.054083], vMag: 3.386 },
  { id: 67472, name: "* mu. Cen", ra: 207.4041, dec: -42.4737, xy: [-0.036175, 0.048774], vMag: 3.43 },
  { id: 68002, name: "* zet Cen", ra: 208.8849, dec: -47.2884, xy: [-0.042737, 0.016254], vMag: 2.55 },
  { id: 68282, name: "* ups01 Cen", ra: 209.6698, dec: -44.8036, xy: [-0.046215, 0.033037], vMag: 3.87 },
  { id: 68702, name: "* bet Cen", properName: "HADAR", ra: 210.9559, dec: -60.3730, xy: [-0.051914, -0.072123], vMag: 0.58 },
  { id: 68933, name: "* tet Cen", properName: "MENKENT", ra: 211.6706, dec: -36.36995, xy: [-0.055081, 0.090000], vMag: 2.05 },
  { id: 71352, name: "* eta Cen", ra: 218.8768, dec: -42.1578, xy: [-0.087013, 0.050907], vMag: 2.31 },
  { id: 71683, name: "* alf Cen A", properName: "RIGIL KENTAURUS", ra: 219.9021, dec: -60.8340, xy: [-0.091556, -0.075236], vMag: 0.01 },
  { id: 73334, name: "* kap Cen", ra: 224.7904, dec: -42.1042, xy: [-0.113217, 0.051269], vMag: 3.11 }
];

// --- 16 Edges across 4 Polylines (centaurus.json) ---
export const CENTAURUS_EDGES = [
  [71683, 68702, 66657, 68002, 68282, 67472, 67464, 65936, 65109], // 8 edges
  [67464, 68933],                                                     // 1 edge
  [67472, 71352, 73334],                                              // 2 edges
  [68002, 61932, 60823, 59196, 56480, 56561]                         // 5 edges
];

// --- Proxima Centauri (HIP 70890) ---
export const PROXIMA_CENTAURI = {
  id: 70890,
  name: "Proxima Centauri",
  catalog: "HIP 70890 / alf Cen C",
  ra: 217.4289,
  dec: -62.6795,
  xy: [-0.0805973, -0.0877012]
};

// --- Math & Easing Helpers ---
function clamp(val, min = 0, max = 1) {
  return Math.max(min, Math.min(max, val));
}

function easeOutCubic(t) {
  t = clamp(t);
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t) {
  t = clamp(t);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// Cached 3352tri mesh data
let cachedMeshPositions = null;
let meshLoadInitiated = false;

async function ensureMeshLoaded() {
  if (cachedMeshPositions || meshLoadInitiated) return;
  meshLoadInitiated = true;
  try {
    const mesh = await loadBlackBismuthModel();
    if (mesh && mesh.positions) {
      cachedMeshPositions = mesh.positions;
    }
  } catch (err) {
    // mesh取得失敗時もフォールバックで星図・HUD・波描画を継続
    console.warn('[E39-surface] Mesh load deferred or offline fallback:', err);
  }
}

// 描画メイン関数
export function drawE39Surface(ctx, {
  width,
  height,
  dpr = 1,
  timeMs = 0,
  fixture = 'timeline-standard',
  seed = 1,
  reducedMotion = false
}) {
  ensureMeshLoaded();

  const totalDuration = 10000; // 制作用基準タイムライン 10.0s
  let effectiveTimeMs = Number(timeMs) || 0;

  // Reduced Motion は安定終点に固定
  if (reducedMotion) {
    effectiveTimeMs = totalDuration;
  } else if (fixture === 'before-arrival') {
    // 到達前の赤異常パルス状態
    effectiveTimeMs = 1500;
  } else if (fixture === 'wave-arrival-mid') {
    // 到達・干渉中間状態
    effectiveTimeMs = 4200;
  } else if (fixture === 'final-stabilized') {
    // 終点安定状態
    effectiveTimeMs = 9000;
  } else if (fixture === 'late-rejoin') {
    // 途中時刻シーク復元検証（同一タイムライン時刻での決定的整合）
    effectiveTimeMs = Math.max(0, Math.min(totalDuration, effectiveTimeMs));
  } else {
    // timeline-standard, duplicate-event 等
    effectiveTimeMs = Math.max(0, Math.min(totalDuration, effectiveTimeMs));
  }

  // --- 画面初期化 (深宇宙の静かな暗闇) ---
  ctx.save();
  ctx.fillStyle = '#030509';
  ctx.fillRect(0, 0, width, height);

  // 画面中心とスケール計算
  const minDim = Math.min(width, height);
  const cx = width * 0.54;
  const cy = height * 0.50;
  const chartScale = minDim * 3.4;

  // --- 1. 背景: 既存 Draft07 3,352三角形メッシュの稜線 (微小・静寂) ---
  if (cachedMeshPositions && cachedMeshPositions.length > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.04)';
    ctx.lineWidth = 0.5 * dpr;
    // 基準視点 (45°見下ろし) 近似投影で結晶シルエットを描画
    const cos45 = 0.7071068;
    const sin45 = 0.7071068;
    const meshScale = minDim * 1.6;
    ctx.beginPath();
    const pos = cachedMeshPositions;
    // サンプリングして描画負荷を抑制
    for (let i = 0; i < pos.length; i += 18) {
      const x1 = pos[i];
      const y1 = pos[i + 1];
      const z1 = pos[i + 2];
      const px1 = cx + (x1 * 0.8) * meshScale;
      const py1 = cy + (y1 * cos45 - z1 * sin45 + 0.15) * meshScale;

      const x2 = pos[i + 3];
      const y2 = pos[i + 4];
      const z2 = pos[i + 5];
      const px2 = cx + (x2 * 0.8) * meshScale;
      const py2 = cy + (y2 * cos45 - z2 * sin45 + 0.15) * meshScale;

      ctx.moveTo(px1, py1);
      ctx.lineTo(px2, py2);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 星のXY投影マッピングヘルパー
  const starPosMap = new Map();
  CENTAURUS_STARS.forEach(s => {
    // centaurus.json の planar xy 座標 [xy[0], xy[1]]
    const sx = cx + s.xy[0] * chartScale;
    const sy = cy - s.xy[1] * chartScale; // Y反転
    starPosMap.set(s.id, { x: sx, y: sy, name: s.name, mag: s.vMag, properName: s.properName });
  });

  const proximaBase = {
    x: cx + PROXIMA_CENTAURI.xy[0] * chartScale,
    y: cy - PROXIMA_CENTAURI.xy[1] * chartScale
  };

  // --- 2. ケンタウルス座 16辺 (結線) の描画 ---
  ctx.save();
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.22)';
  ctx.lineWidth = 1.0 * dpr;
  CENTAURUS_EDGES.forEach(chain => {
    ctx.beginPath();
    for (let i = 0; i < chain.length; i++) {
      const pt = starPosMap.get(chain[i]);
      if (!pt) continue;
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
  });
  ctx.restore();

  // --- 3. ケンタウルス座 17星の描画 ---
  ctx.save();
  CENTAURUS_STARS.forEach(s => {
    const pt = starPosMap.get(s.id);
    if (!pt) return;
    const isBright = s.vMag < 2.0;
    const r = (isBright ? 3.0 : 1.8) * dpr;

    // ヘイロー
    const halo = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, r * 3);
    halo.addColorStop(0, 'rgba(0, 240, 255, 0.45)');
    halo.addColorStop(1, 'rgba(0, 240, 255, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r * 3, 0, Math.PI * 2);
    ctx.fill();

    // コア
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();

    // 固有名表示（明るい星のみ、390pxでもすっきり表示）
    if (s.properName && width >= 360) {
      ctx.font = `${8 * dpr}px monospace`;
      ctx.fillStyle = 'rgba(200, 230, 255, 0.5)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.properName, pt.x + 8 * dpr, pt.y);
    }
  });
  ctx.restore();

  // --- 4. Proxima Centauri (母星) の描画 ---
  ctx.save();
  const motherR = 2.4 * dpr;
  const motherHalo = ctx.createRadialGradient(proximaBase.x, proximaBase.y, 0, proximaBase.x, proximaBase.y, motherR * 5);
  motherHalo.addColorStop(0, 'rgba(255, 120, 100, 0.6)');
  motherHalo.addColorStop(1, 'rgba(255, 60, 60, 0)');
  ctx.fillStyle = motherHalo;
  ctx.beginPath();
  ctx.arc(proximaBase.x, proximaBase.y, motherR * 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffdede';
  ctx.beginPath();
  ctx.arc(proximaBase.x, proximaBase.y, motherR, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `${9 * dpr}px monospace`;
  ctx.fillStyle = 'rgba(255, 180, 180, 0.7)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText("Proxima Cen", proximaBase.x + 10 * dpr, proximaBase.y - 6 * dpr);
  ctx.restore();

  // --- 5. Proxima b の軌道計算 ---
  const rx = Math.min(70 * dpr, width * 0.16);
  const ry = rx * 0.48;
  const tilt = -0.4; // rad
  const targetAngle = -0.9; // rad (E27/E28 でロックされた惑星bの確定位置)

  // 軌道上の座標
  const orbX = rx * Math.cos(targetAngle);
  const orbY = ry * Math.sin(targetAngle);
  const planetPos = {
    x: proximaBase.x + orbX * Math.cos(tilt) - orbY * Math.sin(tilt),
    y: proximaBase.y + orbX * Math.sin(tilt) + orbY * Math.cos(tilt)
  };

  // 軌道楕円の描画 (静かな破線)
  ctx.save();
  ctx.setLineDash([2 * dpr, 4 * dpr]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.lineWidth = 1 * dpr;
  ctx.beginPath();
  ctx.ellipse(proximaBase.x, proximaBase.y, rx, ry, tilt, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // =========================================================================
  // --- 6. E39 タイムライン進行と演出状態の判定 ---
  // =========================================================================
  // Phase 1: 0ms 〜 3000ms  : 停止波到達前 (局所赤色異常パルス・不規則信号線)
  // Phase 2: 3000ms 〜 5500ms: 青白い停止波の到来・包摂・干渉
  // Phase 3: 5500ms 〜 8000ms: 赤から白への滑らかな移行・異常信号消失
  // Phase 4: 8000ms 〜 10000ms: 白い安定光・静かな軌道・余韻保持 (残留パルス皆無)

  const t = effectiveTimeMs;

  // 赤色異常信号の強度 (0.0 〜 1.0)
  let anomalousRedIntensity = 0;
  // 停止波（青白）の進行度 (0.0 〜 1.0)
  let stopWaveProgress = 0;
  // 白色安定光の定着度 (0.0 〜 1.0)
  let stabilizedWhiteFactor = 0;
  // ステータスメッセージ
  let statusText = "";
  let statusSubText = "";

  if (t < 3000) {
    // 到達前
    anomalousRedIntensity = 1.0;
    stopWaveProgress = 0;
    stabilizedWhiteFactor = 0;
    statusText = "停止波到達前 // 局所異常信号を受信中";
    statusSubText = "ANOMALY PULSE ACTIVE";
  } else if (t < 5500) {
    // 到達・干渉
    const p = (t - 3000) / 2500;
    stopWaveProgress = easeOutCubic(p);
    anomalousRedIntensity = Math.max(0, 1.0 - p * 0.85);
    stabilizedWhiteFactor = clamp((p - 0.3) / 0.7);
    statusText = "停止波到達 // 位相干渉・異常信号抑制中";
    statusSubText = "STOP WAVE COUPLING · DECAYING CARRIER";
  } else if (t < 8000) {
    // 赤から白へ移行・異常消失
    const p = (t - 5500) / 2500;
    stopWaveProgress = 1.0;
    anomalousRedIntensity = Math.max(0, 0.15 * (1.0 - p * 1.5));
    stabilizedWhiteFactor = 1.0;
    statusText = "異常信号消失 // 惑星共振の白色化・鎮静";
    statusSubText = "SIGNAL DISSIPATED · EQUILIBRIUM RESTORED";
  } else {
    // 終点安定
    anomalousRedIntensity = 0;
    stopWaveProgress = 1.0;
    stabilizedWhiteFactor = 1.0;
    statusText = "システム安定化完了 // 正常状態保持";
    statusSubText = "SYSTEM STABILIZED · ALL TELEMETRY NOMINAL";
  }

  // --- 7. 青白い停止波の描画 (3000ms 〜 7000ms に伝播) ---
  if (t >= 0 && t < 8000 && !reducedMotion) {
    ctx.save();
    // 地球・観測基点（画面左下方向）から Proxima b へ向かう波束
    const waveProgress = t / 3000;
    const startX = width * 0.1;
    const startY = height * 0.9;
    const waveDist = Math.hypot(planetPos.x - startX, planetPos.y - startY);
    const waveAngle = Math.atan2(planetPos.y - startY, planetPos.x - startX);

    // 同心円状のショックフロント波
    for (let ring = 0; ring < 3; ring++) {
      const ringOffset = ring * 35 * dpr;
      const currentRadius = waveProgress * waveDist - ringOffset;
      if (currentRadius > 0 && currentRadius < waveDist + 120 * dpr) {
        ctx.save();
        ctx.translate(startX, startY);
        ctx.rotate(waveAngle);
        ctx.beginPath();
        // 円弧
        ctx.arc(0, 0, currentRadius, -0.45, 0.45);
        const waveAlpha = (1 - clamp((currentRadius - waveDist) / (120 * dpr))) * (1 - ring * 0.28);
        ctx.strokeStyle = `rgba(180, 240, 255, ${Math.max(0, waveAlpha * 0.65)})`;
        ctx.lineWidth = (4 - ring) * dpr;
        ctx.shadowColor = '#00f0ff';
        ctx.shadowBlur = 10 * dpr;
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // --- 8. 惑星 Proxima b 本体の描画 (赤色異常パルス → 白色安定光) ---
  ctx.save();

  // パルス周期計算 (到達前は約700ms周期で脈動、到達後は波の干渉で減衰、8000ms以降はゼロ)
  let pulse = 0;
  if (anomalousRedIntensity > 0 && !reducedMotion) {
    // 全画面点滅は行わず、惑星周囲の局所脈動のみ
    pulse = Math.sin((t % 700) / 700 * Math.PI * 2) * 0.5 + 0.5;
  }

  // 赤色成分と白色成分のブレンド
  const redFactor = anomalousRedIntensity * (0.65 + 0.35 * pulse);
  const whiteFactor = stabilizedWhiteFactor;

  // 惑星半径
  const planetBaseR = 4.5 * dpr;

  // (A) 赤い局所異常パルス・スパイク (赤色残留時のみ)
  if (redFactor > 0.02) {
    // 局所赤い異常ヘイロー
    const redHaloR = (planetBaseR * 4 + 10 * dpr * pulse) * redFactor;
    const redHalo = ctx.createRadialGradient(planetPos.x, planetPos.y, 0, planetPos.x, planetPos.y, redHaloR);
    redHalo.addColorStop(0, `rgba(255, 42, 75, ${0.75 * redFactor})`);
    redHalo.addColorStop(0.5, `rgba(255, 30, 60, ${0.35 * redFactor})`);
    redHalo.addColorStop(1, 'rgba(255, 0, 0, 0)');
    ctx.fillStyle = redHalo;
    ctx.beginPath();
    ctx.arc(planetPos.x, planetPos.y, redHaloR, 0, Math.PI * 2);
    ctx.fill();

    // 異常信号線 (細いスパイク・干渉スリップ)
    if (!reducedMotion) {
      ctx.save();
      ctx.strokeStyle = `rgba(255, 80, 100, ${0.6 * redFactor})`;
      ctx.lineWidth = 1 * dpr;
      const spikeCount = 4;
      for (let s = 0; s < spikeCount; s++) {
        const spikeAngle = (seed + s * 1.57 + t * 0.003) % (Math.PI * 2);
        const spikeLen = (12 + 10 * Math.sin(t * 0.01 + s)) * dpr * redFactor;
        ctx.beginPath();
        ctx.moveTo(planetPos.x, planetPos.y);
        ctx.lineTo(planetPos.x + Math.cos(spikeAngle) * spikeLen, planetPos.y + Math.sin(spikeAngle) * spikeLen);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // (B) 白い安定光ヘイロー (白色化進行時)
  if (whiteFactor > 0.01) {
    const whiteHaloR = planetBaseR * (3.5 + 1.5 * whiteFactor);
    const whiteHalo = ctx.createRadialGradient(planetPos.x, planetPos.y, 0, planetPos.x, planetPos.y, whiteHaloR);
    whiteHalo.addColorStop(0, `rgba(255, 255, 255, ${0.9 * whiteFactor})`);
    whiteHalo.addColorStop(0.3, `rgba(210, 245, 255, ${0.65 * whiteFactor})`);
    whiteHalo.addColorStop(0.7, `rgba(160, 220, 255, ${0.25 * whiteFactor})`);
    whiteHalo.addColorStop(1, 'rgba(160, 220, 255, 0)');
    ctx.fillStyle = whiteHalo;
    ctx.beginPath();
    ctx.arc(planetPos.x, planetPos.y, whiteHaloR, 0, Math.PI * 2);
    ctx.fill();

    // 安定光の静かな照準リング (余韻・精密感)
    ctx.save();
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.4 * whiteFactor})`;
    ctx.lineWidth = 0.8 * dpr;
    ctx.beginPath();
    ctx.arc(planetPos.x, planetPos.y, (planetBaseR + 6 * dpr), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // (C) 惑星コア実体球
  // 色の補間: 赤 (#ff2a4b) -> 白 (#ffffff)
  const coreR = Math.round(255);
  const coreG = Math.round(42 + (255 - 42) * whiteFactor);
  const coreB = Math.round(75 + (255 - 75) * whiteFactor);
  ctx.fillStyle = `rgb(${coreR}, ${coreG}, ${coreB})`;
  ctx.beginPath();
  ctx.arc(planetPos.x, planetPos.y, planetBaseR, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // --- 9. テレメトリ・HUD表示 (390pxスマホ完全対応) ---
  ctx.save();
  const hudMargin = 16 * dpr;
  const panelW = Math.min(width - hudMargin * 2, 340 * dpr);
  const panelH = 58 * dpr;
  const panelX = hudMargin;
  const panelY = height - panelH - hudMargin;

  // 半透明HUDプレート
  ctx.fillStyle = 'rgba(5, 10, 18, 0.82)';
  ctx.fillRect(panelX, panelY, panelW, panelH);
  ctx.strokeStyle = whiteFactor > 0.8 ? 'rgba(255, 255, 255, 0.35)' : 'rgba(0, 240, 255, 0.25)';
  ctx.lineWidth = 1 * dpr;
  ctx.strokeRect(panelX, panelY, panelW, panelH);

  // ステータスランプ
  const lampX = panelX + 12 * dpr;
  const lampY = panelY + 16 * dpr;
  const lampColor = whiteFactor > 0.8 ? '#ffffff' : (redFactor > 0.2 ? '#ff2a4b' : '#00f0ff');
  ctx.fillStyle = lampColor;
  ctx.beginPath();
  ctx.arc(lampX, lampY, 3.5 * dpr, 0, Math.PI * 2);
  ctx.fill();

  // タイトル文字
  ctx.font = `bold ${12 * dpr}px sans-serif`;
  ctx.fillStyle = whiteFactor > 0.8 ? '#ffffff' : (redFactor > 0.2 ? '#ff8595' : '#c8f0ff');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(statusText, lampX + 10 * dpr, lampY, panelW - 35 * dpr);

  // サブテキスト (英語テレメトリ)
  ctx.font = `${10 * dpr}px monospace`;
  ctx.fillStyle = 'rgba(180, 210, 240, 0.75)';
  ctx.fillText(statusSubText, panelX + 12 * dpr, panelY + 34 * dpr, panelW - 24 * dpr);

  // タイムコード・Fixtureインフォ
  ctx.font = `${8 * dpr}px monospace`;
  ctx.fillStyle = 'rgba(140, 160, 190, 0.6)';
  ctx.fillText(`TARGET: PROXIMA b`, panelX + 12 * dpr, panelY + 48 * dpr);

  // 惑星ラベル (Proxima b 直近の引出線)
  const tagX = planetPos.x + 14 * dpr;
  const tagY = planetPos.y - 14 * dpr;
  ctx.strokeStyle = whiteFactor > 0.8 ? 'rgba(255, 255, 255, 0.4)' : 'rgba(255, 80, 100, 0.4)';
  ctx.lineWidth = 0.8 * dpr;
  ctx.beginPath();
  ctx.moveTo(planetPos.x + 6 * dpr, planetPos.y - 6 * dpr);
  ctx.lineTo(tagX, tagY);
  ctx.lineTo(tagX + 30 * dpr, tagY);
  ctx.stroke();

  ctx.font = `bold ${10 * dpr}px monospace`;
  ctx.fillStyle = whiteFactor > 0.8 ? '#ffffff' : '#ff9ea8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText("Proxima b", tagX + 2 * dpr, tagY - 2 * dpr);

  ctx.restore();
  ctx.restore();
}


