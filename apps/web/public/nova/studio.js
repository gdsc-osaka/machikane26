import * as THREE from './vendor/three-build/three.module.js';
import { GLTFLoader } from './vendor/three-jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from './vendor/three-vrm/three-vrm.module.js';

const W = 1920, H = 1080;
function getOutCanvas() {
  return document.getElementById('out');
}
function getOutCtx() {
  const c = getOutCanvas();
  return c ? c.getContext('2d') : null;
}

// Scratch canvas for localized monitor glitch
const monScratch = document.createElement('canvas');
monScratch.width = W;
monScratch.height = H;
const mctx = monScratch.getContext('2d');

// Offscreen WebGL canvas for 3D scene + VRM
const glCanvas = document.createElement('canvas');
glCanvas.width = W;
glCanvas.height = H;

const renderer = new THREE.WebGLRenderer({
  canvas: glCanvas,
  alpha: true,
  antialias: true,
  preserveDrawingBuffer: true
});
renderer.setSize(W, H);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();

// Frame NOVA cleanly on the right side (X ~ 1420..1520px), completely clear of the Left Monitor (X = 72..932px)
const camera = new THREE.PerspectiveCamera(27.0, W / H, 0.1, 50);

// Three-point studio lighting with warm key and cool rim
const ambientLight = new THREE.AmbientLight(0xdbeafe, 1.02);
scene.add(ambientLight);

const keyLight = new THREE.DirectionalLight(0xfff8f0, 1.12);
keyLight.position.set(1.5, 2.1, 2.2);
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0x38bdf8, 0.70);
fillLight.position.set(-2.2, 1.1, 1.2);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0x818cf8, 1.35);
rimLight.position.set(0.2, 2.3, -1.8);
scene.add(rimLight);

// Subtle atmospheric particles
const partCount = 80;
const partGeo = new THREE.BufferGeometry();
const partPos = new Float32Array(partCount * 3);
for (let i = 0; i < partCount; i++) {
  partPos[i * 3 + 0] = (Math.random() - 0.5) * 3.5;
  partPos[i * 3 + 1] = 0.5 + Math.random() * 1.8;
  partPos[i * 3 + 2] = -0.4 - Math.random() * 1.8;
}
partGeo.setAttribute('position', new THREE.BufferAttribute(partPos, 3));
const partMat = new THREE.PointsMaterial({ color: 0x7dd3fc, size: 0.014, transparent: true, opacity: 0.40 });
const particles = new THREE.Points(partGeo, partMat);
scene.add(particles);

let currentVrm = null;
let headY = 1.39;

async function initVRM() {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.loadAsync('/nova/nova.vrm');
  const vrm = gltf.userData.vrm;
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  if (VRMUtils.combineSkeletons) {
    VRMUtils.combineSkeletons(gltf.scene);
  } else {
    VRMUtils.removeUnnecessaryJoints(gltf.scene);
  }

  vrm.scene.traverse((obj) => {
    obj.frustumCulled = false;
  });

  scene.add(vrm.scene);
  vrm.scene.position.set(0.32, 0.0, 0.0);
  vrm.scene.rotation.y = -0.15;

  const headNode = vrm.humanoid?.getNormalizedBoneNode('head');
  if (headNode) {
    const wp = new THREE.Vector3();
    headNode.getWorldPosition(wp);
    headY = wp.y;
    camera.position.set(0.0, headY - 0.08, 1.66);
    camera.lookAt(-0.10, headY - 0.13, 0.0);
  }

  // Warm up spring bones in default calm pose
  applySmoothPose(vrm, 0, null, null, 0, 0, 'NORMAL');
  if (vrm.springBoneManager) {
    vrm.springBoneManager.reset();
  }
  for (let i = 0; i < 90; i++) {
    vrm.update(1 / 60);
  }

  currentVrm = vrm;
  window.vrmReady = true;
  console.log('VRM V5 ready, headY=', headY);
}

initVRM();

function setBoneRot(vrm, name, x, y, z) {
  const node = vrm.humanoid?.getNormalizedBoneNode(name);
  if (node) {
    node.rotation.set(x, y, z);
  }
}

// Natural finger curl so hands never look like flat rigid paddles
function applyFingerCurl(vrm, side, curlAmount, spread = 0.0) {
  const s = side === 'left' ? 1 : -1;
  const fingers = ['Index', 'Middle', 'Ring', 'Little'];
  fingers.forEach((fg, idx) => {
    const fCurl = curlAmount * (0.85 + idx * 0.08);
    const sp = (idx - 1.5) * spread * s;
    setBoneRot(vrm, `${side}${fg}Proximal`, 0, sp, s * fCurl * 0.45);
    setBoneRot(vrm, `${side}${fg}Intermediate`, 0, 0, s * fCurl * 0.55);
    setBoneRot(vrm, `${side}${fg}Distal`, 0, 0, s * fCurl * 0.35);
  });
  setBoneRot(vrm, `${side}ThumbProximal`, 0.25 * curlAmount, s * 0.35 * curlAmount, s * 0.20 * curlAmount);
  setBoneRot(vrm, `${side}ThumbDistal`, 0.15 * curlAmount, 0, s * 0.25 * curlAmount);
}

// Distinct, well-calibrated facial expressions
function getEmotionState(emo) {
  const s = { happy: 0, relaxed: 0, surprised: 0, angry: 0, sad: 0, neutral: 0, tiltZ: 0, chinX: 0 };
  switch (emo) {
    case 'welcome':
      s.happy = 0.25;
      s.relaxed = 0.12;
      s.tiltZ = -0.035;
      break;
    case 'reassure':
      s.relaxed = 0.28;
      s.happy = 0.15;
      s.tiltZ = -0.025;
      break;
    case 'relief':
      s.relaxed = 0.32;
      s.happy = 0.18;
      s.chinX = 0.02;
      break;
    case 'thoughtful':
      s.neutral = 0.50;
      s.sad = 0.20;
      s.tiltZ = 0.065;
      s.chinX = 0.060;
      break;
    case 'gentle_wonder':
      s.relaxed = 0.22;
      s.surprised = 0.18;
      s.tiltZ = -0.04;
      s.chinX = -0.02;
      break;
    case 'surprised':
      s.surprised = 0.62;
      s.chinX = -0.03;
      break;
    case 'surprised_joy':
      s.surprised = 0.35;
      s.happy = 0.24;
      s.tiltZ = -0.03;
      break;
    case 'serious_calm':
      s.neutral = 0.72;
      s.chinX = 0.025;
      break;
    case 'determined':
      s.neutral = 0.65;
      s.surprised = 0.16;
      s.chinX = 0.02;
      break;
    case 'determined_joy':
      s.happy = 0.26;
      s.surprised = 0.20;
      break;
    default:
      s.neutral = 0.55;
      break;
  }
  return s;
}

function lerp(a, b, u) {
  return a + (b - a) * u;
}

// Compute target arm/head/gaze pose for V5:
// - Greeting wave only at Q01_1 start & Q06 end
// - present_monitor: graceful low monitor-guiding hand visible above subtitle bar (y ~ 710..760) with palm supinated UP/INWARD (never blocking face/chest, never flat "STOP" palm)
// - think_pose: contemplative head tilt + downward gaze + slight torso shift (no sleeve covering face)
// - transmit_cue: crisp nod + decisive low hand cue visible above subtitle bar
function computeGestureTarget(gesture, look, t, chunkElapsed, chunkDur) {
  const breath = Math.sin(t * 2.0);
  let pose = {
    lUpperX: -0.05, lUpperY: -0.12, lUpperZ: -1.25 + 0.010 * breath,
    lLowerX: 0.0,   lLowerY: -0.12, lLowerZ: 0.16,
    lHandX: 0.0,    lHandY: 0.0,    lHandZ: 0.05,
    lCurl: 0.58,    lSpread: 0.02,

    rUpperX: -0.05, rUpperY: 0.12,  rUpperZ: 1.25 - 0.010 * breath,
    rLowerX: 0.0,   rLowerY: 0.12,  rLowerZ: -0.16,
    rHandX: 0.0,    rHandY: 0.0,    rHandZ: -0.05,
    rCurl: 0.58,    rSpread: 0.02,

    nodAdd: 0.0,
    tiltAdd: 0.0,
    chinAdd: 0.0,
    gazeMonitor: 0.0,
    eyeDownAdd: 0.0,
    camZAdd: 0.0
  };

  if (look === 'monitor_brief' || gesture === 'present_monitor') {
    const gWindow = (gesture === 'present_monitor') ? 2.5 : 2.0;
    if (chunkElapsed > 0.10 && chunkElapsed < gWindow) {
      const gIn = Math.min(1, (chunkElapsed - 0.10) / 0.35);
      const gOut = chunkElapsed > (gWindow - 0.50) ? Math.max(0, 1 - (chunkElapsed - (gWindow - 0.50)) / 0.50) : 1.0;
      pose.gazeMonitor = Math.sin(gIn * gOut * (Math.PI / 2)) * 0.85;
    }
  }

  if (gesture === 'wave_short' || gesture === 'wave_ending') {
    let activeRatio = 1.0;
    if (gesture === 'wave_short' && chunkElapsed > 2.4) {
      activeRatio = Math.max(0, 1.0 - (chunkElapsed - 2.4) / 0.65);
    } else if (gesture === 'wave_ending' && chunkElapsed > 3.1) {
      activeRatio = Math.max(0, 1.0 - (chunkElapsed - 3.1) / 0.70);
    }
    const w = Math.sin(t * 5.8);
    pose.rUpperX = lerp(pose.rUpperX, -0.66, activeRatio);
    pose.rUpperY = lerp(pose.rUpperY, 1.38, activeRatio);
    pose.rUpperZ = lerp(pose.rUpperZ, 1.26, activeRatio);
    pose.rLowerX = lerp(pose.rLowerX, 0.0, activeRatio);
    pose.rLowerY = lerp(pose.rLowerY, 0.25, activeRatio);
    pose.rLowerZ = lerp(pose.rLowerZ, -1.50 + 0.13 * w, activeRatio);
    pose.rHandX  = lerp(pose.rHandX, -0.10, activeRatio);
    pose.rHandY  = lerp(pose.rHandY, -0.28, activeRatio);
    pose.rHandZ  = lerp(pose.rHandZ, 0.16 * Math.cos(t * 5.8), activeRatio);
    pose.rCurl   = lerp(0.58, 0.18, activeRatio);
    pose.rSpread = lerp(0.02, 0.05, activeRatio);

  } else if (gesture === 'present_monitor') {
    // Graceful monitor-guiding gesture:
    // Positioned cleanly in the open space (x ~ 960..1100, y ~ 715..765) between the Left Monitor (x=932) and NOVA's torso,
    // with palm supinated UPWARD/INWARD so it never overlaps the monitor border or blocks her chest/face.
    let activeRatio = 1.0;
    if (chunkDur > 3.6 && chunkElapsed > 3.0) {
      activeRatio = Math.max(0.20, 1.0 - (chunkElapsed - 3.0) / 1.1);
    }
    const g = Math.sin(t * 2.4);
    pose.rUpperX = lerp(pose.rUpperX, -0.45, activeRatio);
    pose.rUpperY = lerp(pose.rUpperY, 0.25, activeRatio);
    pose.rUpperZ = lerp(pose.rUpperZ, 1.15 - 0.01 * g, activeRatio);
    pose.rLowerX = lerp(pose.rLowerX, -0.65, activeRatio);
    pose.rLowerY = lerp(pose.rLowerY, -0.20, activeRatio);
    pose.rLowerZ = lerp(pose.rLowerZ, -1.24 - 0.02 * g, activeRatio);
    pose.rHandX  = lerp(pose.rHandX, -0.35, activeRatio);
    pose.rHandY  = lerp(pose.rHandY, 0.22, activeRatio);
    pose.rHandZ  = lerp(pose.rHandZ, 0.20, activeRatio);
    pose.rCurl   = lerp(0.58, 0.34, activeRatio);
    pose.rSpread = lerp(0.02, 0.03, activeRatio);

  } else if (gesture === 'think_pose') {
    pose.tiltAdd = 0.060 + 0.015 * Math.sin(t * 1.4);
    pose.chinAdd = 0.052;
    pose.eyeDownAdd = 0.055;
    pose.camZAdd = -0.025;

  } else if (gesture === 'nod_once') {
    if (chunkElapsed > 0.12 && chunkElapsed < 0.92) {
      pose.nodAdd = Math.sin(((chunkElapsed - 0.12) / 0.80) * Math.PI) * 0.095;
    }

  } else if (gesture === 'startle_brief') {
    if (chunkElapsed < 0.70) {
      const s = Math.sin((chunkElapsed / 0.70) * Math.PI);
      pose.lUpperZ = -1.14;
      pose.rUpperZ = 1.14;
      pose.lLowerZ = 0.36 * s;
      pose.rLowerZ = -0.36 * s;
      pose.nodAdd = -0.048 * s;
      pose.camZAdd = -0.035 * s;
    }

  } else if (gesture === 'countdown_hold') {
    pose.chinAdd = 0.022;
    pose.camZAdd = -0.030;

  } else if (gesture === 'transmit_cue') {
    const cueEnv = chunkElapsed < 0.95 ? Math.sin((chunkElapsed / 0.95) * Math.PI) : 0.0;
    pose.nodAdd = 0.115 * Math.sin(Math.min(1, chunkElapsed / 0.40) * Math.PI);
    pose.rUpperX = lerp(pose.rUpperX, -0.45, cueEnv);
    pose.rUpperY = lerp(pose.rUpperY, 0.25, cueEnv);
    pose.rUpperZ = lerp(pose.rUpperZ, 1.15, cueEnv);
    pose.rLowerX = lerp(pose.rLowerX, -0.65, cueEnv);
    pose.rLowerY = lerp(pose.rLowerY, -0.20, cueEnv);
    pose.rLowerZ = lerp(pose.rLowerZ, -1.24, cueEnv);
    pose.rHandX  = lerp(pose.rHandX, -0.35, cueEnv);
    pose.rCurl   = lerp(0.58, 0.32, cueEnv);
    pose.camZAdd = -0.045 * cueEnv;

  } else if (gesture === 'celebrate_nod') {
    if (chunkElapsed > 0.10 && chunkElapsed < 1.00) {
      pose.nodAdd = Math.sin(((chunkElapsed - 0.10) / 0.90) * Math.PI) * 0.105;
    }
    pose.tiltAdd = -0.038;
    pose.camZAdd = -0.025;

  } else if (gesture === 'urgent_address') {
    // V6: Serious/urgent forward-leaning camera address (replaces repetitive present_monitor in emergency segments)
    if (chunkElapsed > 0.10 && chunkElapsed < 0.85) {
      pose.nodAdd = Math.sin(((chunkElapsed - 0.10) / 0.75) * Math.PI) * 0.080;
    }
    pose.chinAdd = 0.025;
    pose.tiltAdd = -0.022;
    pose.camZAdd = -0.038;
  }

  return pose;
}

let livePoseState = null;
let liveEmoState = null;

function applySmoothPose(vrm, t, curChunk, prevChunk, blendU, envVal, isAlertColor, animT = t, dt = 1 / 30) {
  const exp = vrm.expressionManager;
  if (!exp) return;

  const presets = ['happy', 'angry', 'sad', 'relaxed', 'surprised', 'aa', 'ih', 'ou', 'ee', 'oh', 'blink', 'neutral'];
  for (const p of presets) exp.setValue(p, 0);

  const emoCur = getEmotionState(curChunk ? curChunk.emotion : 'neutral');
  const emoPrev = getEmotionState(prevChunk ? prevChunk.emotion : (curChunk ? curChunk.emotion : 'neutral'));

  const targetEmo = {};
  for (const k of ['happy', 'relaxed', 'surprised', 'angry', 'sad', 'neutral', 'tiltZ', 'chinX']) {
    targetEmo[k] = lerp(emoPrev[k], emoCur[k], blendU);
  }

  if (window.liveMode) {
    if (!liveEmoState) liveEmoState = { ...targetEmo };
    const kSmooth = Math.min(1, dt * 7.5);
    for (const k of Object.keys(targetEmo)) {
      liveEmoState[k] = lerp(liveEmoState[k], targetEmo[k], kSmooth);
    }
  } else {
    liveEmoState = targetEmo;
  }

  for (const k of ['happy', 'relaxed', 'surprised', 'angry', 'sad', 'neutral']) {
    const val = liveEmoState[k];
    if (val > 0.01) exp.setValue(k, val);
  }

  // Natural blinking driven by continuous animT
  const blinkCycle = (animT + 1.4) % 4.2;
  let blinkVal = 0;
  if (blinkCycle < 0.13) {
    blinkVal = Math.sin((blinkCycle / 0.13) * Math.PI) * 0.85;
  }
  exp.setValue('blink', blinkVal);

  // Lip sync ONLY when envVal > 0.025
  if (envVal > 0.025) {
    const mouthOpen = Math.min(0.78, Math.pow(envVal, 0.78) * 0.85);
    const vw1 = Math.sin(animT * 18.5) * 0.5 + 0.5;
    const vw2 = Math.cos(animT * 12.5) * 0.5 + 0.5;
    exp.setValue('aa', mouthOpen * (0.50 + 0.28 * vw1));
    exp.setValue('oh', mouthOpen * 0.24 * vw2);
    exp.setValue('ih', mouthOpen * 0.18 * (1.0 - vw1));
  }

  const cStart = curChunk ? (curChunk.raw_start ?? curChunk.start ?? 0) : 0;
  const pStart = prevChunk ? (prevChunk.raw_start ?? prevChunk.start ?? 0) : 0;
  const curElapsed = curChunk ? Math.max(0, t - cStart) : 0;
  const curDur = curChunk ? Math.max(0.1, curChunk.end - cStart) : 1;
  const prevElapsed = prevChunk ? Math.max(0, t - pStart) : 0;
  const prevDur = prevChunk ? Math.max(0.1, prevChunk.end - pStart) : 1;

  // In liveMode, once a chunk finishes speaking + pause, relax transient gestures smoothly to calm_hands
  let curGesture = curChunk ? curChunk.gesture : 'calm_hands';
  if (window.liveMode && curChunk && t >= curChunk.end - 0.05) {
    if (curGesture === 'wave_greet' || curGesture === 'transmit_cue' || curGesture === 'startle_brief') {
      curGesture = 'calm_hands';
    }
  }

  const pCur = computeGestureTarget(curGesture, curChunk ? curChunk.look : 'camera', animT, curElapsed, curDur);
  const pPrev = computeGestureTarget(prevChunk ? prevChunk.gesture : curGesture, prevChunk ? prevChunk.look : 'camera', animT, prevElapsed, prevDur);

  const targetP = {};
  for (const k of Object.keys(pCur)) {
    targetP[k] = lerp(pPrev[k], pCur[k], blendU);
  }

  let p = targetP;
  if (window.liveMode) {
    if (!livePoseState) livePoseState = { ...targetP };
    const kSmooth = Math.min(1, dt * 8.0);
    for (const k of Object.keys(targetP)) {
      livePoseState[k] = lerp(livePoseState[k], targetP[k], kSmooth);
    }
    p = livePoseState;
  }

  // Subtle camera breathing & dramatic focus shift
  camera.position.set(0.0, headY - 0.08, 1.66 + p.camZAdd + 0.008 * Math.sin(animT * 0.8));
  camera.lookAt(-0.10, headY - 0.13, 0.0);

  const tiltZ = liveEmoState.tiltZ + p.tiltAdd;
  const chinX = liveEmoState.chinX + p.chinAdd;

  const breath = Math.sin(animT * 2.0);
  const slowSway = Math.sin(animT * 0.95);
  const talkNod = envVal > 0.08 ? Math.sin(animT * 8.5) * 0.022 * envVal : 0;

  const spineX = 0.012 * breath;
  const spineY = 0.018 * slowSway - 0.03 * p.gazeMonitor;
  const spineZ = 0.010 * Math.cos(animT * 0.95);

  const chestX = 0.012 * Math.sin(animT * 2.0 + 0.5);
  const chestY = 0.014 * slowSway - 0.06 * p.gazeMonitor;

  const neckX = 0.014 * Math.sin(animT * 1.5) + talkNod + p.nodAdd * 0.4 + chinX * 0.35;
  const neckY = -0.03 + 0.02 * Math.sin(animT * 0.8) - 0.12 * p.gazeMonitor;
  const neckZ = 0.012 * Math.sin(animT * 1.2) + tiltZ * 0.4;

  const headX = chinX * 0.65 + 0.014 * Math.cos(animT * 1.4) + talkNod + p.nodAdd * 0.6;
  const headYRot = -0.04 + 0.025 * Math.sin(animT * 0.75) - 0.16 * p.gazeMonitor;
  const headZ = tiltZ * 0.6 + 0.015 * Math.cos(animT * 1.1);

  setBoneRot(vrm, 'spine', spineX, spineY, spineZ);
  setBoneRot(vrm, 'chest', chestX, chestY, 0);
  setBoneRot(vrm, 'neck', neckX, neckY, neckZ);
  setBoneRot(vrm, 'head', headX, headYRot, headZ);

  const eyeY = -0.09 * p.gazeMonitor + 0.015 * Math.sin(animT * 0.7);
  const eyeX = 0.015 * Math.cos(animT * 1.1) + p.eyeDownAdd;
  setBoneRot(vrm, 'leftEye', eyeX, eyeY, 0);
  setBoneRot(vrm, 'rightEye', eyeX, eyeY, 0);

  setBoneRot(vrm, 'leftUpperArm', p.lUpperX, p.lUpperY, p.lUpperZ);
  setBoneRot(vrm, 'rightUpperArm', p.rUpperX, p.rUpperY, p.rUpperZ);
  setBoneRot(vrm, 'leftLowerArm', p.lLowerX, p.lLowerY, p.lLowerZ);
  setBoneRot(vrm, 'rightLowerArm', p.rLowerX, p.rLowerY, p.rLowerZ);
  setBoneRot(vrm, 'leftHand', p.lHandX, p.lHandY, p.lHandZ);
  setBoneRot(vrm, 'rightHand', p.rHandX, p.rHandY, p.rHandZ);

  applyFingerCurl(vrm, 'left', p.lCurl, p.lSpread);
  applyFingerCurl(vrm, 'right', p.rCurl, p.rSpread);

  if (isAlertColor === 'ALERT') {
    fillLight.color.setHex(0xf43f5e);
    rimLight.color.setHex(0xfb7185);
  } else if (isAlertColor === 'SUCCESS') {
    fillLight.color.setHex(0x34d399);
    rimLight.color.setHex(0x38bdf8);
  } else {
    fillLight.color.setHex(0x38bdf8);
    rimLight.color.setHex(0x818cf8);
  }

  particles.rotation.y = animT * 0.03;
  vrm.update(dt);
}

function drawSciFiBox(ctx, x, y, w, h, cut, fillStyle, strokeStyle, lineWidth = 2) {
  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w - cut, y);
  ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x + cut, y + h);
  ctx.lineTo(x, y + h - cut);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

// Official J2000 Centaurus Constellation & Proxima Centauri Astrometry Data
const CENTAURUS_DATA = {
  stars: [
    { id: 56480, name: '* A Cen',     xy: [ 0.11321711300375142, -0.030861515127332102], vMagnitude: 4.607 },
    { id: 56561, name: '* lam Cen',   xy: [ 0.1120867589795019,  -0.09],                 vMagnitude: 3.14 },
    { id: 59196, name: '* del Cen',   xy: [ 0.0759980658129757,  -0.006940213340787597], vMagnitude: 2.52 },
    { id: 60823, name: '* sig Cen',   xy: [ 0.05419506190492616, -0.0036185438076702667],vMagnitude: 3.91 },
    { id: 61932, name: '* gam Cen',   xy: [ 0.03926458132501287,  0.004964532759627959], vMagnitude: 2.17 },
    { id: 65109, name: '* iot Cen',   xy: [-0.00402762043105542,  0.08768768300690993],  vMagnitude: 2.73 },
    { id: 65936, name: '* d Cen',     xy: [-0.015601214311022023, 0.06948496988366784],  vMagnitude: 3.88 },
    { id: 66657, name: '* eps Cen',   xy: [-0.025397853140656235,-0.02547363529024123],  vMagnitude: 2.30 },
    { id: 67464, name: '* nu. Cen',   xy: [-0.0360515138301736,   0.0540825522407019],   vMagnitude: 3.386 },
    { id: 67472, name: '* mu. Cen',   xy: [-0.03617544269760826,  0.04877354233608073],  vMagnitude: 3.43 },
    { id: 68002, name: '* zet Cen',   xy: [-0.04273723723161622,  0.01625424430381241],  vMagnitude: 2.55 },
    { id: 68282, name: '* ups01 Cen', xy: [-0.04621503723328662,  0.03303713261017913],  vMagnitude: 3.87 },
    { id: 68702, name: '* bet Cen',   xy: [-0.05191385247036599, -0.07212284763445895],  vMagnitude: 0.58, properName: 'HADAR' },
    { id: 68933, name: '* tet Cen',   xy: [-0.05508108412110187,  0.09],                 vMagnitude: 2.05, properName: 'MENKENT' },
    { id: 71352, name: '* eta Cen',   xy: [-0.08701290011608517,  0.050907265787620684], vMagnitude: 2.31 },
    { id: 71683, name: '* alf Cen A', xy: [-0.09155615709870078, -0.07523627081071882],  vMagnitude: 0.01, properName: 'RIGIL KENTAURUS' },
    { id: 73334, name: '* kap Cen',   xy: [-0.11321711300375162,  0.05126948854656164],  vMagnitude: 3.11 }
  ],
  edges: [
    [71683, 68702, 66657, 68002, 68282, 67472, 67464, 65936, 65109],
    [67464, 68933],
    [67472, 71352, 73334],
    [68002, 61932, 60823, 59196, 56480, 56561]
  ],
  proxima: {
    id: 70890,
    name: 'Proxima Centauri',
    xy: [-0.08059731507285994, -0.08770122551249841]
  }
};

const CENTAURUS_STAR_MAP = new Map(CENTAURUS_DATA.stars.map(s => [s.id, s]));

function drawCentaurusPattern(ctx, cx, cy, scalePx, lineCol, starCol, lineWidth = 2.8, alpha = 1.0) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = lineCol;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const chain of CENTAURUS_DATA.edges) {
    ctx.beginPath();
    for (let i = 0; i < chain.length; i++) {
      const st = CENTAURUS_STAR_MAP.get(chain[i]);
      if (!st) continue;
      const sx = cx + st.xy[0] * scalePx;
      const sy = cy - st.xy[1] * scalePx;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
  }

  for (const st of CENTAURUS_DATA.stars) {
    const sx = cx + st.xy[0] * scalePx;
    const sy = cy - st.xy[1] * scalePx;
    // Radius scaled inversely with vMagnitude (brighter stars like Rigil Kentaurus & Hadar are larger)
    const r = Math.max(2.6, (5.8 - st.vMagnitude * 0.72) * (scalePx / 1600));
    ctx.fillStyle = starCol;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// V5 Top Bar: Real-Time Live Communication Status Bar ("今通信してますよ感")
// Positioned cleanly on the left/center (x=72..1310) so NOVA's top hair (x ~ 1360..1620) never covers any telemetry text!
function drawLiveCommHeader(ctx, t, envVal, sceneData, curChunk, accent, accentRGB, isAlert, isSuccess) {
  const barX = 72, barY = 34, barW = 1255, barH = 68;
  drawSciFiBox(ctx, barX, barY, barW, barH, 14, 'rgba(7, 16, 33, 0.90)', `rgba(${accentRGB}, 0.65)`, 2);

  // 1. Pulsing LIVE indicator dot + "LIVE COMM" badge
  const pulseAlpha = 0.55 + 0.45 * Math.sin(t * 5.5);
  ctx.save();
  ctx.fillStyle = `rgba(${accentRGB}, ${pulseAlpha})`;
  ctx.beginPath();
  ctx.arc(barX + 30, barY + 34, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(barX + 30, barY + 34, 13 + 3 * Math.sin(t * 5.5), 0, Math.PI * 2);
  ctx.stroke();

  ctx.font = '900 18px "Orbitron", sans-serif';
  ctx.fillStyle = accent;
  const commTitle = isAlert ? 'SIGNAL INTERFERENCE // ALERT' : 'LIVE COMM // ASTERIA LAB - NOVA';
  ctx.fillText(commTitle, barX + 52, barY + 41);

  // Divider
  ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.fillRect(barX + 455, barY + 16, 2, 36);

  // 2. Real-time Voice Audio Waveform Visualizer (reacts live to NOVA's voice envVal!)
  ctx.font = '700 13px "Orbitron", sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('VOICE', barX + 474, barY + 39);

  const waveStartX = barX + 536;
  const barCount = 18;
  for (let i = 0; i < barCount; i++) {
    const centerWeight = 1.0 - Math.abs(i - (barCount - 1) / 2) / (barCount / 2);
    const activeAmp = envVal > 0.02
      ? (4 + envVal * 22 * centerWeight * (0.55 + 0.45 * Math.abs(Math.sin(t * 24 + i * 1.3))))
      : (3 + 1.5 * Math.sin(t * 4 + i * 0.5));
    const bx = waveStartX + i * 8;
    const by = barY + 34 - activeAmp;
    ctx.fillStyle = envVal > 0.02 ? accent : `rgba(${accentRGB}, 0.45)`;
    ctx.fillRect(bx, by, 4.5, activeAmp * 2);
  }

  // Divider
  ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.fillRect(barX + 692, barY + 16, 2, 36);

  // 3. Sub-channel telemetry status & signal bars on right (within barW=1255, completely clear of NOVA!)
  let commSub = (curChunk && curChunk.comm_sub) ? curChunk.comm_sub : 'VOICE LINK // ACTIVE';
  if (window.liveTimerState && window.liveTimerState.active && commSub.includes('18:00')) {
    commSub = commSub.replace('18:00', window.liveTimerState.formatted);
  }
  ctx.font = '700 14.5px "Orbitron", "Noto Sans JP", sans-serif';
  ctx.fillStyle = isAlert ? '#fda4af' : (isSuccess ? '#6ee7b7' : '#e2e8f0');
  ctx.fillText(commSub, barX + 706, barY + 40);

  // Signal strength bars at far right of the comm bar
  const sigX = barX + barW - 102;
  for (let s = 0; s < 4; s++) {
    const sh = 8 + s * 6;
    const sy = barY + 46 - sh;
    const barActive = isAlert ? (s < 2 || Math.sin(t * 12) > 0) : true;
    ctx.fillStyle = barActive ? accent : 'rgba(148, 163, 184, 0.25)';
    ctx.fillRect(sigX + s * 9, sy, 5.5, sh);
  }
  ctx.font = '700 12px "Orbitron", sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText(isAlert ? 'INTERF' : 'LINK OK', sigX + 40, barY + 42);
  ctx.restore();
}

function drawMonitorContent(ctx, x, y, w, h, t, stage, chunkElapsed, accent, accentRGB) {
  drawSciFiBox(ctx, x, y, w, h, 18, 'rgba(6, 15, 32, 0.88)', `rgba(${accentRGB}, 0.65)`, 2);

  // Clean header bar inside monitor
  ctx.fillStyle = `rgba(${accentRGB}, 0.15)`;
  ctx.fillRect(x + 4, y + 4, w - 8, 44);
  ctx.font = '700 16px "Orbitron", sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText('ASTERIA LAB // OBSERVATION MONITOR', x + 22, y + 32);

  // Live Countdown Timer Badge on right side of monitor header when active
  if (window.liveTimerState && window.liveTimerState.active) {
    ctx.save();
    const badgeW = 290, badgeH = 34;
    const badgeX = x + w - badgeW - 12, badgeY = y + 9;
    drawSciFiBox(ctx, badgeX, badgeY, badgeW, badgeH, 8, 'rgba(244, 63, 94, 0.25)', '#f43f5e', 1.8);
    ctx.textAlign = 'center';
    ctx.font = '900 15px "Orbitron", "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fecdd3';
    ctx.fillText(`AUTO-SHUTDOWN // ${window.liveTimerState.formatted}`, badgeX + badgeW * 0.5, badgeY + 23);
    ctx.restore();
  }

  const cx = x + w * 0.5;
  const cy = y + h * 0.48;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 10, y + 52, w - 20, h - 62);
  ctx.clip();

  // Subtle background coordinate grid
  ctx.strokeStyle = `rgba(${accentRGB}, 0.07)`;
  ctx.lineWidth = 1;
  for (let gx = x + 20; gx < x + w; gx += 40) {
    ctx.beginPath(); ctx.moveTo(gx, y + 52); ctx.lineTo(gx, y + h - 10); ctx.stroke();
  }
  for (let gy = y + 60; gy < y + h; gy += 40) {
    ctx.beginPath(); ctx.moveTo(x + 10, gy); ctx.lineTo(x + w - 10, gy); ctx.stroke();
  }

  const drawSpecimenOutline = (col, centerX = cx, centerY = cy, radius = 130) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.2;
      const px = centerX + Math.cos(ang) * radius;
      const py = centerY + Math.sin(ang) * (radius * 0.92);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  };

  if (stage === 'SPECIMEN_HIDDEN') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.2;
      const px = cx + Math.cos(ang) * 135;
      const py = cy + Math.sin(ang) * 125;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.fill();
    drawSpecimenOutline('rgba(56, 189, 248, 0.55)');

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(cx, cy, 168, t * 0.3, t * 0.3 + Math.PI * 1.5);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.textAlign = 'center';
    ctx.font = '700 22px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('調査対象：地下に保管されている未知物質（通常視界）', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'PRISM_REACTION_GUIDE') {
    const scopeW = 520, scopeH = 275;
    const scopeX = cx - scopeW * 0.5;
    const scopeY = cy - 140;

    drawSciFiBox(ctx, scopeX, scopeY, scopeW, scopeH, 16, 'rgba(15, 23, 42, 0.88)', '#38bdf8', 2.5);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.fillRect(scopeX + 4, scopeY + 4, scopeW - 8, 38);
    ctx.textAlign = 'center';
    ctx.font = '700 18px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('観測スコープ「Prizm」 // 光学反応スキャン', cx, scopeY + 29);

    drawSpecimenOutline('rgba(56, 189, 248, 0.65)', cx, scopeY + 155, 78);
    // Glowing light reaction rings inside scope
    const pulseR = 28 + 16 * Math.abs(Math.sin(t * 3.2));
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.88)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, scopeY + 155, pulseR, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle crosshair ticks inside scope
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 115, scopeY + 155); ctx.lineTo(cx - 92, scopeY + 155);
    ctx.moveTo(cx + 92, scopeY + 155);  ctx.lineTo(cx + 115, scopeY + 155);
    ctx.moveTo(cx, scopeY + 60);        ctx.lineTo(cx, scopeY + 78);
    ctx.moveTo(cx, scopeY + 232);       ctx.lineTo(cx, scopeY + 250);
    ctx.stroke();

    ctx.font = '700 21px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('Prizm機能：肉眼では見えない「光の反応」を可視化', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'MOVE_TO_POINT') {
    const mapCy = cy - 15;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.beginPath();
    ctx.arc(cx, mapCy, 64, 0, Math.PI * 2);
    ctx.fill();
    drawSpecimenOutline('#38bdf8', cx, mapCy, 52);
    ctx.textAlign = 'center';
    ctx.font = '700 16px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText('未知物質', cx, mapCy + 6);

    const pts = [
      { dx: 0, dy: 145, label: '床の目印（観測ポイント）', active: true },
      { dx: -195, dy: 0, label: '観測ポイント', active: false },
      { dx: 195, dy: 0, label: '観測ポイント', active: false },
      { dx: 0, dy: -135, label: '観測ポイント', active: false }
    ];
    pts.forEach(pt => {
      const px = cx + pt.dx;
      const py = mapCy + pt.dy;
      const pulse = pt.active ? (26 + 5 * Math.sin(t * 5)) : 20;
      ctx.strokeStyle = pt.active ? '#38bdf8' : 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = pt.active ? 3 : 1.5;
      ctx.beginPath();
      ctx.arc(px, py, pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = pt.active ? 'rgba(56, 189, 248, 0.28)' : 'rgba(30, 41, 59, 0.6)';
      ctx.beginPath();
      ctx.arc(px, py, 16, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = pt.active ? '700 16px "Noto Sans JP", sans-serif' : '500 14px "Noto Sans JP", sans-serif';
      ctx.fillStyle = pt.active ? '#38bdf8' : '#94a3b8';
      ctx.fillText(pt.label, px, py + (pt.dy >= 0 ? 42 : -26));
    });

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, mapCy + 125);
    ctx.lineTo(cx - 45, mapCy + 45);
    ctx.moveTo(cx, mapCy + 125);
    ctx.lineTo(cx + 45, mapCy + 45);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '700 21px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('床の「観測ポイント」まで進み、物質を画面に映してください', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'FILTER_SELECT_RED') {
    ctx.textAlign = 'center';
    ctx.font = '700 21px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('Prizm // 光学フィルター切り替え（4種）', cx, cy - 105);

    const filters = [
      { name: 'RED [赤]',    col: '#f43f5e', active: true },
      { name: 'BLUE [青]',   col: '#38bdf8', active: false },
      { name: 'GREEN [緑]',  col: '#34d399', active: false },
      { name: 'YELLOW [黄]', col: '#fde047', active: false }
    ];
    const btnW = 172, gap = 22;
    const totalW = filters.length * btnW + (filters.length - 1) * gap;
    const startX = cx - totalW * 0.5;
    filters.forEach((f, idx) => {
      const bx = startX + idx * (btnW + gap);
      const by = cy - 25;
      drawSciFiBox(ctx, bx, by, btnW, 82, 12, f.active ? 'rgba(244, 63, 94, 0.28)' : 'rgba(15, 23, 42, 0.85)', f.col, f.active ? 3 : 1.5);
      ctx.textAlign = 'center';
      ctx.font = '700 20px "Noto Sans JP", sans-serif';
      ctx.fillStyle = f.active ? '#ffffff' : '#94a3b8';
      ctx.fillText(f.name, bx + btnW * 0.5, by + 49);
      if (f.active) {
        ctx.font = '700 15px "Noto Sans JP", sans-serif';
        ctx.fillStyle = '#fda4af';
        ctx.fillText('▼ 選択中：RED FILTER', bx + btnW * 0.5, by - 14);
      }
    });
    ctx.textAlign = 'center';
    ctx.font = '700 22px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fda4af';
    ctx.fillText('操作画面で「赤いフィルター」を選択してください', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'FILTER_RED_LINES_SCATTERED') {
    drawSpecimenOutline('#f43f5e');
    // Generic scattered red light lines on surface (no constellation spoiler)
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    const sampleLines = [
      [-65, -40, 25, -25],
      [-45, 10, 55, -5],
      [-20, 55, 45, 20],
      [-50, -60, -35, 35]
    ];
    sampleLines.forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath();
      ctx.moveTo(cx + x1, cy + y1);
      ctx.lineTo(cx + x2, cy + y2);
      ctx.stroke();
    });
    ctx.textAlign = 'center';
    ctx.font = '700 22px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fda4af';
    ctx.fillText('赤フィルター適用中：物質の表面に「光の線」が反応', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'POSITION_ANGLE_INTENSITY' || stage === 'POSITION_ANGLE_INTENSITY_PEAK') {
    // V6 Improved Diagram: Shows observer orbiting with a directional viewing cone & synchronized intensity meter
    const isPeak = (stage === 'POSITION_ANGLE_INTENSITY_PEAK');
    const level = isPeak ? (0.85 + 0.12 * Math.sin(t * 5.0)) : (0.32 + 0.42 * Math.abs(Math.sin(t * 1.8)));

    // Left side: Specimen + orbiting observer with directional viewing cone
    const leftCx = x + 265;
    const leftCy = cy - 10;

    // Orbit ring
    const ang = isPeak ? 0.75 : (t * 1.35);
    const obsX = leftCx + Math.cos(ang) * 136;
    const obsY = leftCy + Math.sin(ang) * 126;

    // Viewing cone from observer toward specimen center
    const toCenterAng = Math.atan2(leftCy - obsY, leftCx - obsX);
    const coneSpread = 0.34;
    ctx.save();
    const coneGrad = ctx.createRadialGradient(obsX, obsY, 8, obsX, obsY, 155);
    coneGrad.addColorStop(0, `rgba(244, 63, 94, ${0.42 + 0.30 * level})`);
    coneGrad.addColorStop(1, 'rgba(244, 63, 94, 0.02)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(obsX, obsY);
    ctx.arc(obsX, obsY, 155, toCenterAng - coneSpread, toCenterAng + coneSpread);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = `rgba(251, 113, 133, ${0.45 + 0.40 * level})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(obsX, obsY);
    ctx.lineTo(obsX + Math.cos(toCenterAng - coneSpread) * 145, obsY + Math.sin(toCenterAng - coneSpread) * 145);
    ctx.moveTo(obsX, obsY);
    ctx.lineTo(obsX + Math.cos(toCenterAng + coneSpread) * 145, obsY + Math.sin(toCenterAng + coneSpread) * 145);
    ctx.stroke();
    ctx.restore();

    drawSpecimenOutline('rgba(244, 63, 94, 0.8)', leftCx, leftCy, 88);

    // Glowing light reaction inside specimen proportional to `level`
    const glowGrad = ctx.createRadialGradient(leftCx, leftCy, 5, leftCx, leftCy, 82);
    glowGrad.addColorStop(0, `rgba(251, 113, 133, ${0.25 + 0.68 * level})`);
    glowGrad.addColorStop(1, 'rgba(244, 63, 94, 0.0)');
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(leftCx, leftCy, 82, 0, Math.PI * 2);
    ctx.fill();

    // Generic light reaction lines inside specimen (non-spoiler)
    ctx.strokeStyle = `rgba(255, 241, 242, ${0.28 + 0.72 * level})`;
    ctx.lineWidth = 2.2 + 3.2 * level;
    ctx.beginPath();
    ctx.moveTo(leftCx - 42, leftCy - 18); ctx.lineTo(leftCx + 42, leftCy - 18);
    ctx.moveTo(leftCx - 28, leftCy + 20); ctx.lineTo(leftCx + 32, leftCy - 32);
    ctx.moveTo(leftCx - 32, leftCy - 22); ctx.lineTo(leftCx + 22, leftCy + 32);
    ctx.stroke();

    // Orbit path
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.45)';
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(leftCx, leftCy, 132, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Observer node badge
    ctx.fillStyle = '#f43f5e';
    ctx.beginPath();
    ctx.arc(obsX, obsY, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = '700 14px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fda4af';
    ctx.fillText('見る角度', obsX, obsY + (obsY >= leftCy ? 28 : -18));

    // Right side: Light Intensity Meter box
    const meterX = x + 485, meterY = cy - 115, meterW = 325, meterH = 215;
    drawSciFiBox(ctx, meterX, meterY, meterW, meterH, 14, 'rgba(15, 23, 42, 0.88)', '#fb7185', 2.2);
    ctx.textAlign = 'center';
    ctx.font = '700 18px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fda4af';
    ctx.fillText('見る角度による「光の強さ」の変化', meterX + meterW * 0.5, meterY + 36);

    // Segmented intensity bar
    const bars = 10;
    const activeBars = Math.round(level * bars);
    for (let b = 0; b < bars; b++) {
      const bx = meterX + 34 + b * 26;
      const bh = 28 + b * 6;
      const by = meterY + 145 - bh;
      ctx.fillStyle = b < activeBars ? (b >= 7 ? '#ffffff' : '#fb7185') : 'rgba(148, 163, 184, 0.2)';
      ctx.fillRect(bx, by, 18, bh);
    }
    ctx.font = '700 19px "Noto Sans JP", sans-serif';
    ctx.fillStyle = isPeak ? '#ffffff' : '#fecdd3';
    ctx.fillText(isPeak ? '★ 反応ピーク：強く光る場所を発見' : '周囲を歩いて反応の強さを比較', meterX + meterW * 0.5, meterY + 188);

    ctx.font = '700 21px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('物質の周りをゆっくり歩き、模様がいちばん強く光る角度を探索', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'REGISTER_POSITION_UI') {
    // V6 Improved Diagram: Clean Lab Site registration panel with cycling scan highlight (zero spoiler)
    const cardW = 700, cardH = 335;
    const cardX = cx - cardW * 0.5;
    const cardY = cy - 168;
    drawSciFiBox(ctx, cardX, cardY, cardW, cardH, 16, 'rgba(15, 23, 42, 0.88)', 'rgba(56, 189, 248, 0.65)', 2.2);

    ctx.fillStyle = 'rgba(56, 189, 248, 0.15)';
    ctx.fillRect(cardX + 4, cardY + 4, cardW - 8, 40);
    ctx.textAlign = 'center';
    ctx.font = '700 18px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('ラボサイト // 観測位置の登録', cx, cardY + 30);

    // Left inside card: Top-down specimen + cycling candidate position markers
    const mapX = cardX + 195, mapY = cardY + 185;
    drawSpecimenOutline('rgba(56, 189, 248, 0.65)', mapX, mapY, 46);
    const activeScanIdx = Math.floor(t * 2.2) % 6;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
      const px = mapX + Math.cos(a) * 95;
      const py = mapY + Math.sin(a) * 84;
      const isScan = (i === activeScanIdx);
      drawSciFiBox(
        ctx, px - 26, py - 17, 52, 34, 6,
        isScan ? 'rgba(56, 189, 248, 0.28)' : 'rgba(30, 41, 59, 0.9)',
        isScan ? '#38bdf8' : 'rgba(148, 163, 184, 0.55)',
        isScan ? 2.2 : 1.5
      );
      ctx.font = '700 14px "Noto Sans JP", sans-serif';
      ctx.fillStyle = isScan ? '#ffffff' : '#cbd5e1';
      ctx.fillText(`位置${i + 1}`, px, py + 5);
    }

    // Right inside card: Registration instruction & button
    const rightX = cardX + 495;
    ctx.font = '700 19px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('1. 強く光る場所（観測位置）を確認', rightX, cardY + 120);
    ctx.fillText('2. ラボサイトでその観測位置を選択', rightX, cardY + 165);

    drawSciFiBox(ctx, rightX - 140, cardY + 210, 280, 56, 10, 'rgba(56, 189, 248, 0.25)', '#38bdf8', 2.4);
    ctx.font = '700 20px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('観測位置をラボサイトに登録', rightX, cardY + 245);

    ctx.font = '700 21px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('強く光る場所を見つけたら、ラボサイトへ観測位置を送信', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'ANALYSIS_4TEAMS_REACTION') {
    // V5 Q02 chunk 0: "全チームの報告を確認しました。フィルターと見る場所を変えると、この物質の反応を調べられることが分かりましたね。"
    const teams = ['TEAM A', 'TEAM B', 'TEAM C', 'TEAM D'];
    teams.forEach((tm, idx) => {
      const bx = x + 55 + idx * 192;
      const by = cy - 105;
      drawSciFiBox(ctx, bx, by, 172, 195, 12, 'rgba(15, 23, 42, 0.85)', '#38bdf8', 2);
      ctx.font = '700 15px "Orbitron", sans-serif';
      ctx.fillStyle = '#38bdf8';
      ctx.fillText(tm, bx + 18, by + 28);

      ctx.font = '700 14px "Noto Sans JP", sans-serif';
      ctx.fillStyle = '#6ee7b7';
      ctx.fillText('● 観測位置：登録済', bx + 18, by + 58);

      // Reaction wave inside each team card
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let k = 0; k <= 30; k++) {
        const wx = bx + 20 + (k / 30) * 132;
        const wy = by + 115 + Math.sin(k * 0.5 + t * 5 + idx) * 18;
        if (k === 0) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      }
      ctx.stroke();

      ctx.fillStyle = '#cbd5e1';
      ctx.fillText('光の反応：検出OK', bx + 24, by + 168);
    });
    ctx.textAlign = 'center';
    ctx.font = '700 21px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('全4チームの報告を確認：フィルターと見る場所で物質の反応を検出', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'ANALYSIS_EXTERNAL_REACTION' || stage === 'ANALYSIS_NEW_SIGNAL_DETECTED' || stage === 'SIGNAL_UNKNOWN_INCOMING') {
    const isNewSig = (stage === 'ANALYSIS_NEW_SIGNAL_DETECTED');
    const isAlert = (stage === 'SIGNAL_UNKNOWN_INCOMING' || isNewSig);
    const col = isAlert ? '#f43f5e' : '#38bdf8';

    // Specimen on the right reacting to incoming external signal waves from the left
    const specX = cx + 115;
    drawSpecimenOutline(col, specX, cy, 95);
    const pulseR = 35 + 25 * Math.abs(Math.sin(t * (isAlert ? 6.5 : 3.2)));
    ctx.fillStyle = isAlert ? 'rgba(244, 63, 94, 0.28)' : 'rgba(56, 189, 248, 0.24)';
    ctx.beginPath();
    ctx.arc(specX, cy, pulseR, 0, Math.PI * 2);
    ctx.fill();

    // Incoming external signal arcs from left
    ctx.lineWidth = 3.0;
    for (let i = 0; i < 4; i++) {
      const wx = x + 80 + ((t * (isAlert ? 130 : 85) + i * 55) % 240);
      const alpha = 1.0 - (wx - (x + 80)) / 240;
      ctx.strokeStyle = isAlert ? `rgba(244, 63, 94, ${alpha})` : `rgba(56, 189, 248, ${alpha})`;
      ctx.beginPath();
      ctx.arc(x + 55, cy, wx - x, -0.45, 0.45);
      ctx.stroke();
    }

    if (isNewSig) {
      drawSciFiBox(ctx, x + 150, y + 68, w - 300, 54, 10, 'rgba(244, 63, 94, 0.25)', '#f43f5e', 2.5);
      ctx.textAlign = 'center';
      ctx.font = '900 22px "Orbitron", "Noto Sans JP", sans-serif';
      ctx.fillStyle = '#fda4af';
      ctx.fillText('WARNING // 新しい外部信号を検出しました', cx, y + 103);
    }

    ctx.textAlign = 'center';
    ctx.font = '700 21px "Noto Sans JP", sans-serif';
    ctx.fillStyle = isAlert ? '#fda4af' : '#f8fafc';
    ctx.fillText(
      stage === 'SIGNAL_UNKNOWN_INCOMING'
        ? '未知の外部信号を受信 // 先ほど試した観測方法で信号の方向を探索'
        : (isNewSig ? '外部から強い未知信号の割り込みを検出！' : '分析結果：物質の光は「外から届く信号」に反応しています'),
      cx, y + h - 40
    );
    ctx.textAlign = 'left';

  } else if (stage === 'PRISM_MALFUNCTION_GLITCH') {
    ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
    ctx.fillRect(x + 36, y + 80, w - 72, 76);
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x + 36, y + 80, w - 72, 76);

    ctx.textAlign = 'center';
    ctx.font = '900 26px "Orbitron", "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fda4af';
    ctx.fillText('PRIZM SYSTEM ERROR // Prizm動作異常', cx, y + 128);

    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 90; i++) {
      const px = x + 60 + (i / 90) * (w - 120);
      const py = cy + 35 + (Math.sin(i * 1.7 + t * 35) * 45 + Math.cos(i * 4.1 - t * 28) * 35);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    ctx.font = '700 22px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fecdd3';
    ctx.fillText('信号の影響により、Prizmが正常に動作していません', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'PRISM_SHUTDOWN_TIMER_18M' || stage === 'PRISM_SHUTDOWN_TIMER_20M') {
    // V7 Updated: 18-minute auto-shutdown timer
    drawSciFiBox(ctx, x + 56, cy - 155, w - 112, 275, 16, 'rgba(15, 23, 42, 0.92)', '#f43f5e', 3.0);

    ctx.textAlign = 'center';
    ctx.font = '900 22px "Orbitron", "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fda4af';
    ctx.fillText('PROTECTION MODE ACTIVATED // 保護機構作動', cx, cy - 105);

    const liveTimeStr = (window.liveTimerState && window.liveTimerState.formatted) ? window.liveTimerState.formatted : '18:00';
    ctx.font = '900 84px "Orbitron", sans-serif';
    ctx.fillStyle = '#f43f5e';
    ctx.fillText(liveTimeStr, cx, cy - 10);

    ctx.font = '700 23px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('18分後、安全のため観測システムを自動で遮断します', cx, cy + 46);

    ctx.font = '700 18px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText('※遮断されると、信号の調査・こちらからの波の送信ができなくなります', cx, cy + 88);

    ctx.font = '700 20px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fecdd3';
    ctx.fillText(`SYSTEM STATUS // 安全保護タイマー作動中（残り ${liveTimeStr}）`, cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'PRISM_3GOALS_ROADMAP') {
    // V7 Updated: 3 goals roadmap with 18m & Prizm
    ctx.textAlign = 'center';
    ctx.font = '900 22px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fda4af';
    ctx.fillText('【 自動遮断（18分後）までに必要な3つの対応 】', cx, y + 100);

    const goals = [
      { step: 'STEP 1', title: 'Prizmを直す', sub: '設定を復旧して観測を再開' },
      { step: 'STEP 2', title: '信号が来る方向を突き止める', sub: '物質の反応から発信源を特定' },
      { step: 'STEP 3', title: '干渉を止める波を送る', sub: '特定した方向へ波を送信' }
    ];
    goals.forEach((g, idx) => {
      const gy = y + 130 + idx * 115;
      drawSciFiBox(ctx, x + 76, gy, w - 152, 92, 12, 'rgba(15, 23, 42, 0.90)', '#fb7185', 2.2);
      drawSciFiBox(ctx, x + 96, gy + 20, 125, 52, 8, 'rgba(244, 63, 94, 0.25)', '#f43f5e', 1.8);
      ctx.font = '900 20px "Orbitron", sans-serif';
      ctx.fillStyle = '#fda4af';
      ctx.fillText(g.step, x + 158, gy + 53);

      ctx.textAlign = 'left';
      ctx.font = '700 24px "Noto Sans JP", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(g.title, x + 245, gy + 45);
      ctx.font = '500 17px "Noto Sans JP", sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(g.sub, x + 245, gy + 74);
      ctx.textAlign = 'center';
    });

    ctx.font = '700 20px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('EMERGENCY ROADMAP // まずは STEP 1「Prizmの設定復旧」を開始', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'PRISM_DB_ACCESS_BLOCKED') {
    drawSciFiBox(ctx, x + 64, cy - 115, w - 128, 215, 16, 'rgba(15, 23, 42, 0.92)', '#f43f5e', 2.8);
    ctx.textAlign = 'center';
    ctx.font = '900 26px "Orbitron", sans-serif';
    ctx.fillStyle = '#f43f5e';
    ctx.fillText('AI DATABASE // ACCESS BLOCKED', cx, cy - 45);

    ctx.font = '700 23px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('信号の干渉により、データベースの復旧手順にアクセス不能', cx, cy + 15);

    ctx.font = '700 19px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fda4af';
    ctx.fillText('ERROR CODE: 0x9F_SIGNAL_INTERFERENCE', cx, cy + 62);

    ctx.font = '700 20px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fecdd3';
    ctx.fillText('DATABASE STATUS // デジタル記録へのアクセス遮断中', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'PRISM_RECOVERY_SECRET_DOC') {
    // V6 Polished: Physical secret folder icon + clear non-redundant status footer
    drawSciFiBox(ctx, x + 56, cy - 125, w - 112, 230, 16, 'rgba(244, 63, 94, 0.16)', '#f43f5e', 3.0);

    // Physical document stamp badge on left inside box
    drawSciFiBox(ctx, x + 80, cy - 68, 126, 116, 10, 'rgba(15, 23, 42, 0.92)', '#f43f5e', 2.5);
    ctx.textAlign = 'center';
    ctx.font = '900 28px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f43f5e';
    ctx.fillText('マル秘', x + 143, cy - 8);
    ctx.font = '700 14px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fda4af';
    ctx.fillText('紙の研究記録', x + 143, cy + 24);

    // Main instruction on right inside box
    const rightCx = cx + 76;
    ctx.font = '900 19px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fda4af';
    ctx.fillText('【 緊急時プロトコル：アナログ記録の参照 】', rightCx, cy - 54);

    ctx.font = '700 25.5px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('『 マル秘 』と書かれた資料を開いてください', rightCx, cy + 6);

    ctx.font = '700 17px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText('※紙の記録には信号干渉の影響を受けず復旧手順が残されています', rightCx, cy + 56);

    ctx.font = '700 20px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('参照先：各テーブル上に配置された紙の記録ファイル', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'PRISM_RECOVERY_PARAMS' || stage === 'PRISM_RECOVERY_PARAMS_HINT') {
    const showHint = (stage === 'PRISM_RECOVERY_PARAMS_HINT');

    ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
    ctx.fillRect(x + 34, y + 70, w - 68, 56);
    ctx.strokeStyle = '#f43f5e';
    ctx.strokeRect(x + 34, y + 70, w - 68, 56);

    ctx.font = '700 21px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fda4af';
    ctx.fillText('Prizm設定復旧：研究の記録から正しい設定を見つけて操作画面に入力', x + 48, y + 106);

    const bw = (w - 92) / 2;
    drawSciFiBox(ctx, x + 34, y + 150, bw, 225, 14, 'rgba(15, 23, 42, 0.90)', '#fb7185', 2.8);
    drawSciFiBox(ctx, x + 58 + bw, y + 150, bw, 225, 14, 'rgba(15, 23, 42, 0.90)', '#fb7185', 2.8);

    ctx.font = '700 24px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('設定項目①：『 波長 』', x + 58, y + 198);
    ctx.fillText('設定項目②：『 感度 』', x + 82 + bw, y + 198);

    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const px = x + 58 + (i / 40) * (bw - 48);
      const py = y + 255 + Math.sin(i * 0.5 + t * 8) * 18;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(244, 63, 94, 0.25)';
    ctx.fillRect(x + 82 + bw, y + 240, bw - 48, 28);
    ctx.fillStyle = '#fb7185';
    const barW = (bw - 48) * (0.35 + 0.30 * Math.abs(Math.sin(t * 3.5)));
    ctx.fillRect(x + 82 + bw, y + 240, barW, 28);

    ctx.font = '700 20px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText('入力欄：[ 研究記録から特定 ]', x + 58, y + 335);
    ctx.fillText('入力欄：[ 研究記録から特定 ]', x + 82 + bw, y + 335);

    ctx.textAlign = 'center';
    ctx.font = '700 20px "Noto Sans JP", sans-serif';
    if (showHint) {
      drawSciFiBox(ctx, x + 34, y + h - 82, w - 68, 56, 10, 'rgba(253, 224, 71, 0.14)', '#fde047', 2.0);
      ctx.fillStyle = '#fde047';
      ctx.fillText('ヒント：数字だけでなく「日記」や「前の記録」も調べてみてください', cx, y + h - 46);
    } else {
      ctx.fillStyle = '#f8fafc';
      ctx.fillText('画面にある『波長』と『感度』の2つを正しい設定に直してください', cx, y + h - 40);
    }
    ctx.textAlign = 'left';

  } else if (stage === 'TRACE_RESCAN_SURFACE') {
    // V7 Q04 chunk 0 (Alert theme active until stop wave sent)
    drawSpecimenOutline('#fb7185', cx, cy - 10, 125);
    const scanY = cy - 110 + ((t * 110) % 200);
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 140, scanY);
    ctx.lineTo(cx + 140, scanY);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = '700 21px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('Prizm復旧を確認：使えるようになったチームから物質の表面を再調査', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'TRACE_SURFACE_PATTERN_EMERGE') {
    // Q04 chunk 1: Abstract geometric pattern emerges on the specimen surface (do not spoil Centaurus yet!)
    const gCx = cx + 30;
    const gCy = cy - 5;
    drawSpecimenOutline('#fb7185', gCx, gCy, 165);
    const emergeAlpha = Math.min(1, 0.35 + chunkElapsed / 1.0);

    ctx.save();
    ctx.globalAlpha = emergeAlpha;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.6;
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 10;

    // Outer & inner octagonal geometric lattice
    const rOuter = 94;
    const rInner = 48;
    const outerPts = [];
    const innerPts = [];
    for (let i = 0; i < 8; i++) {
      const a1 = (i * Math.PI) / 4 - Math.PI / 8;
      const a2 = a1 + Math.PI / 8;
      outerPts.push({ x: gCx + Math.cos(a1) * rOuter, y: gCy + Math.sin(a1) * rOuter });
      innerPts.push({ x: gCx + Math.cos(a2) * rInner, y: gCy + Math.sin(a2) * rInner });
    }

    // Outer octagon + inscribed rotated squares
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const pt = outerPts[i];
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();
    ctx.stroke();

    for (let sIdx = 0; sIdx < 2; sIdx++) {
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const pt = outerPts[sIdx + i * 2];
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // Inner polygon & radial lattice chords
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const pt = innerPts[i];
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();
    ctx.stroke();

    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.moveTo(outerPts[i].x, outerPts[i].y);
      ctx.lineTo(innerPts[i].x, innerPts[i].y);
      ctx.lineTo(outerPts[(i + 1) % 8].x, outerPts[(i + 1) % 8].y);
      ctx.stroke();
    }

    // Center ring
    ctx.beginPath();
    ctx.arc(gCx, gCy, 18, 0, Math.PI * 2);
    ctx.stroke();

    // Glowing geometric vertex nodes
    ctx.fillStyle = '#ffffff';
    for (const pt of [...outerPts, ...innerPts, { x: gCx, y: gCy }]) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Strong signal arcs hitting from left
    for (let i = 0; i < 3; i++) {
      const wx = x + 65 + ((t * 100 + i * 60) % 165);
      const alpha = 1.0 - (wx - (x + 65)) / 165;
      ctx.strokeStyle = `rgba(244, 63, 94, ${alpha})`;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(x + 45, cy - 5, wx - x, -0.4, 0.4);
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.font = '700 21px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('強い信号に反応して表面に「模様」が出現 // 信号が来た方向を逆探知', cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'TRACE_REPEATING_INTERVAL' || stage === 'TRACE_OBSERVATION_METHOD_2') {
    const showMethod2 = (stage === 'TRACE_OBSERVATION_METHOD_2');
    const waveW = w - 100;
    const startX = x + 50;
    const waveCy = showMethod2 ? (cy - 45) : cy;
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i <= 200; i++) {
      const u = i / 200;
      const px = startX + u * waveW;
      const phase = ((u * 4.0 - t * 0.6) % 1.0 + 1.0) % 1.0;
      const envB = Math.exp(-Math.pow((phase - 0.5) * 6.5, 2));
      const py = waveCy + Math.sin((u * 50 - t * 7) * Math.PI) * envB * (showMethod2 ? 62 : 80);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    if (showMethod2) {
      drawSciFiBox(ctx, x + 90, cy + 42, w - 180, 92, 12, 'rgba(244, 63, 94, 0.18)', '#f43f5e', 2.5);
      ctx.textAlign = 'center';
      ctx.font = '900 24px "Noto Sans JP", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('参照：資料の『 観測方法2 』を確認してください', cx, cy + 84);
      ctx.font = '700 17px "Noto Sans JP", sans-serif';
      ctx.fillStyle = '#fde047';
      ctx.fillText('※同じ間隔で繰り返している信号の観測手順が記載されています', cx, cy + 116);
    }

    ctx.textAlign = 'center';
    ctx.font = '700 21px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(
      showMethod2
        ? '同じ間隔で繰り返す信号の調査：資料の『観測方法2』を参照'
        : '信号の特徴：同じ間隔で規則的に繰り返している // 決まった送り方を解析中',
      cx, y + h - 40
    );
    ctx.textAlign = 'left';

  } else if (stage.startsWith('STAR_') || stage === 'COMPLETE_STABILIZED' || stage === 'COMPLETE_CONSTELLATION') {
    const hasTopBanner = (stage === 'COMPLETE_CONSTELLATION' || stage === 'COMPLETE_STABILIZED');
    const scalePx = hasTopBanner ? 1720 : 1920;
    const starCy = hasTopBanner ? (cy + 18) : (cy - 12);
    const revealAlpha = stage === 'STAR_2_CENTAURUS_REVEAL' ? Math.min(1, 0.35 + chunkElapsed / 0.8) : 1.0;

    // 1. Draw official 17-star Centaurus constellation & 4 polyline chains
    drawCentaurusPattern(ctx, cx, starCy, scalePx, '#38bdf8', '#e0f2fe', 3.0, revealAlpha);

    // 2. Independent Proxima Centauri target marker (initial state OFF; turns ON at STAR_3_PROXIMA_ORIGIN onwards)
    const showProximaHighlight = (stage === 'STAR_3_PROXIMA_ORIGIN' || stage === 'STAR_4_STOP_WAVE_TARGET' || stage.startsWith('COMPLETE'));
    if (showProximaHighlight) {
      const px = cx + CENTAURUS_DATA.proxima.xy[0] * scalePx;
      const py = starCy - CENTAURUS_DATA.proxima.xy[1] * scalePx;
      const isComplete = stage.startsWith('COMPLETE');
      const markerCol = isComplete ? '#34d399' : '#f43f5e';
      const ringCol = isComplete ? '#6ee7b7' : '#fb7185';

      // Independent target reticle around Proxima Centauri
      const pulseR = 14 + 5 * Math.sin(t * 4.5);
      ctx.strokeStyle = ringCol;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(px, py, pulseR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = markerCol;
      ctx.beginPath();
      ctx.arc(px, py, 6.5, 0, Math.PI * 2);
      ctx.fill();

      // Leader line to the right/lower-right open space (completely clear of Alpha/Beta Cen)
      ctx.strokeStyle = ringCol;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(px + 12, py + 8);
      ctx.lineTo(px + 38, py + 32);
      ctx.lineTo(px + 315, py + 32);
      ctx.stroke();

      ctx.save();
      ctx.textAlign = 'left';
      ctx.font = '700 19px "Noto Sans JP", sans-serif';
      ctx.fillStyle = isComplete ? '#6ee7b7' : '#fda4af';
      ctx.fillText('信号源：プロキシマ・ケンタウリb', px + 44, py + 24);
      ctx.restore();
    }

    if (stage === 'COMPLETE_CONSTELLATION') {
      drawSciFiBox(ctx, x + 160, y + 64, w - 320, 58, 12, 'rgba(6, 78, 59, 0.88)', '#34d399', 2.5);
      ctx.textAlign = 'center';
      ctx.font = '900 28px "Orbitron", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('MISSION COMPLETE', cx, y + 103);
    } else if (stage === 'COMPLETE_STABILIZED') {
      drawSciFiBox(ctx, x + 140, y + 64, w - 280, 54, 12, 'rgba(15, 23, 42, 0.88)', '#38bdf8', 2.0);
      ctx.textAlign = 'center';
      ctx.font = '700 21px "Noto Sans JP", sans-serif';
      ctx.fillStyle = '#38bdf8';
      ctx.fillText('信号の繰り返し停止・Prizm正常化を確認', cx, y + 99);
    }

    ctx.textAlign = 'center';
    ctx.font = '700 21px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    let bottomCaption = '';
    if (stage === 'STAR_2_CENTAURUS_REVEAL') bottomCaption = '逆探知完了：浮かび上がった模様は「ケンタウルス座」の形と一致';
    else if (stage === 'STAR_3_PROXIMA_ORIGIN') bottomCaption = '信号源の特定：ケンタウルス座「プロキシマ・ケンタウリb」の方向';
    else if (stage === 'STAR_4_STOP_WAVE_TARGET') bottomCaption = '送信準備：ラボサイトに入力した座標へ「停止波」を送ります';
    else if (stage === 'COMPLETE_STABILIZED') bottomCaption = '通信状態：こちらからの停止波に対し、向こうの信号の変化を確認';
    else bottomCaption = '任務完了：今日の発見と研究員の協力を研究記録に登録しました';
    ctx.fillText(bottomCaption, cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'TRANSMIT_STANDBY' || stage === 'TRANSMIT_READY' || stage.startsWith('COUNT_') || stage === 'TRANSMIT_FIRE') {
    let mainLabel = 'READY';
    let subLabel = '合図に合わせて送信ボタンを押してください';
    let isNum = false;
    if (stage === 'COUNT_3') { mainLabel = '3'; isNum = true; subLabel = '停止波 送信カウントダウン'; }
    else if (stage === 'COUNT_2') { mainLabel = '2'; isNum = true; subLabel = '停止波 送信カウントダウン'; }
    else if (stage === 'COUNT_1') { mainLabel = '1'; isNum = true; subLabel = '送信ボタンを押す準備をしてください'; }
    else if (stage === 'TRANSMIT_FIRE') { mainLabel = '送信！'; isNum = false; subLabel = 'STOP WAVE TRANSMITTING // 停止波を送信中'; }

    const ringSpeed = (stage === 'TRANSMIT_FIRE') ? 190 : 65;
    for (let i = 0; i < 4; i++) {
      const rad = 40 + ((t * ringSpeed + i * 42) % 165);
      const alpha = 1.0 - (rad - 40) / 165;
      ctx.strokeStyle = stage === 'TRANSMIT_FIRE'
        ? `rgba(52, 211, 153, ${alpha * 0.85})`
        : `rgba(${accentRGB}, ${alpha * 0.7})`;
      ctx.lineWidth = stage === 'TRANSMIT_FIRE' ? 4 : 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy - 15, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    if (isNum) {
      ctx.font = '900 144px "Orbitron", sans-serif';
      ctx.fillStyle = '#fda4af';
      ctx.fillText(mainLabel, cx, cy + 36);
    } else {
      ctx.font = '900 56px "Orbitron", "Noto Sans JP", sans-serif';
      ctx.fillStyle = stage === 'TRANSMIT_FIRE' ? '#34d399' : '#ffffff';
      ctx.fillText(mainLabel, cx, cy + 5);
    }
    ctx.font = '700 22px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(subLabel, cx, y + h - 40);
    ctx.textAlign = 'left';

  } else if (stage === 'WAITING_STANDBY') {
    drawSpecimenOutline('rgba(56, 189, 248, 0.45)');
    ctx.textAlign = 'center';
    ctx.font = '700 28px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('ASTERIA LAB // 調査・操作待機中', cx, cy + 8);
    ctx.font = '500 19px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('チームの準備や入力が完了するまでお待ちください', cx, y + h - 40);
    ctx.textAlign = 'left';
  }

  ctx.restore();
}

// Localized glitch effect: distorts ONLY the Left Observation Monitor
function applyLocalizedMonitorGlitch(ctx, monX, monY, monW, monH, t, glitchIntensity) {
  if (glitchIntensity <= 0.01) return;
  const outCanvas = getOutCanvas();
  if (!outCanvas) return;

  mctx.clearRect(0, 0, W, H);
  mctx.drawImage(outCanvas, 0, 0);

  ctx.save();
  ctx.beginPath();
  ctx.rect(monX, monY, monW, monH);
  ctx.clip();

  const sliceCount = Math.floor(6 + glitchIntensity * 14);
  for (let i = 0; i < sliceCount; i++) {
    const seed = Math.sin(t * 97.3 + i * 31.7) * 10000;
    const r1 = seed - Math.floor(seed);
    const r2 = (seed * 1.7) - Math.floor(seed * 1.7);
    const sy = monY + Math.floor(r1 * (monH - 30));
    const sh = Math.floor(8 + r2 * 36);
    const dx = (r1 - 0.5) * 75 * glitchIntensity;
    ctx.drawImage(monScratch, monX, sy, monW, sh, monX + dx, sy, monW, sh);
  }

  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = `rgba(255, 30, 80, ${0.22 * glitchIntensity})`;
  ctx.fillRect(monX + 6, monY, monW, monH);

  for (let i = 0; i < 6; i++) {
    const bx = monX + Math.abs(Math.sin(t * 53 + i * 19)) * (monW - 180);
    const by = monY + Math.abs(Math.cos(t * 41 + i * 23)) * (monH - 24);
    const bw = 50 + Math.abs(Math.sin(t * 29 + i)) * 180;
    const bh = 4 + Math.abs(Math.cos(t * 67 + i)) * 14;
    ctx.fillStyle = (i % 2 === 0)
      ? `rgba(244, 63, 94, ${0.55 * glitchIntensity})`
      : `rgba(56, 189, 248, ${0.55 * glitchIntensity})`;
    ctx.fillRect(bx, by, bw, bh);
  }
  ctx.restore();
}

const HIGHLIGHT_TERMS = [
  'アステリア・ラボ', 'ノヴァ', '観測スコープ', 'Prizm', 'プリズム', 'ラボサイト',
  '赤いフィルター', '光の線', '光の強さ', '観測位置', '新しい信号',
  '18分後', '20分後', '保護機構', '『マル秘』', '『波長』', '『感度』', '『観測方法2』',
  'ケンタウルス座', 'プロキシマ・ケンタウリb', '『停止波』', '座標', '送信ボタン',
  '3', '2', '1', '送信！', 'ミッション完了'
];

function drawHighlightedCaption(ctx, captionText, x, startY, maxWidth, lineHeight, highlightColor) {
  const explicitLines = captionText.split('\n');
  let rowIdx = 0;

  for (const rawLine of explicitLines) {
    const charColors = new Array(rawLine.length).fill('#f8fafc');
    for (const term of HIGHLIGHT_TERMS) {
      let idx = rawLine.indexOf(term);
      while (idx !== -1) {
        for (let k = idx; k < idx + term.length; k++) {
          charColors[k] = highlightColor;
        }
        idx = rawLine.indexOf(term, idx + term.length);
      }
    }

    let curChars = [];
    for (let i = 0; i < rawLine.length; i++) {
      const ch = rawLine[i];
      const col = charColors[i];
      const testStr = curChars.map(c => c.ch).join('') + ch;
      if (ctx.measureText(testStr).width > maxWidth && curChars.length > 0) {
        if ('。、！？）」』'.includes(ch)) {
          curChars.push({ ch, col });
          renderCharRow(ctx, curChars, x, startY + rowIdx * lineHeight);
          rowIdx++;
          curChars = [];
        } else {
          renderCharRow(ctx, curChars, x, startY + rowIdx * lineHeight);
          rowIdx++;
          curChars = [{ ch, col }];
        }
      } else {
        curChars.push({ ch, col });
      }
    }
    if (curChars.length > 0) {
      renderCharRow(ctx, curChars, x, startY + rowIdx * lineHeight);
      rowIdx++;
    }
  }
}

function renderCharRow(ctx, chars, x, y) {
  let cx = x;
  for (const item of chars) {
    ctx.fillStyle = item.col;
    ctx.fillText(item.ch, cx, y);
    cx += ctx.measureText(item.ch).width;
  }
}

window.renderSceneFrame = function(sceneData, t, animT = t, dt = 1 / 30) {
  const ctx = getOutCtx();
  if (!ctx) return;
  const chunks = sceneData.chunks || [];
  let curIdx = 0;
  for (let i = 0; i < chunks.length; i++) {
    if (t >= chunks[i].start) {
      curIdx = i;
    }
  }
  const curChunk = chunks[curIdx] || chunks[0];
  const prevChunk = curIdx > 0 ? chunks[curIdx - 1] : curChunk;

  const transitionWindow = 0.40;
  const cRawStart = curChunk ? (curChunk.raw_start ?? curChunk.start ?? 0) : 0;
  const rawElapsed = curChunk ? Math.max(0, t - cRawStart) : 0;
  let blendU = Math.min(1, rawElapsed / transitionWindow);
  blendU = blendU * blendU * (3 - 2 * blendU);

  let envVal = 0.0;
  if (curChunk && t >= cRawStart && t <= curChunk.speech_end) {
    const fIdx = Math.floor((t - cRawStart) * 30);
    if (fIdx >= 0 && fIdx < curChunk.envelope.length) {
      envVal = curChunk.envelope[fIdx];
    }
  }

  const stage = curChunk ? curChunk.monitor_stage : 'SPECIMEN_HIDDEN';
  const isAlert = (stage.startsWith('PRISM_') && stage !== 'PRISM_REACTION_GUIDE')
    || stage === 'SIGNAL_UNKNOWN_INCOMING'
    || stage === 'ANALYSIS_NEW_SIGNAL_DETECTED'
    || stage.startsWith('TRACE_')
    || stage.startsWith('STAR_')
    || stage.startsWith('TRANSMIT_')
    || stage.startsWith('COUNT_');
  // 停止波のあと（完了台詞〜エンディング）は緑のまま通す。冒頭の COMPLETE_STABILIZED だけ青に戻らないように
  const isSuccess = stage.startsWith('COMPLETE_');
  const isRedScan = stage.startsWith('FILTER_') || stage.startsWith('POSITION_');

  let accent = '#38bdf8';
  let accentRGB = '56, 189, 248';
  let highlightCol = '#38bdf8';
  let lightMode = 'NORMAL';

  if (isAlert) {
    accent = '#f43f5e';
    accentRGB = '244, 63, 94';
    highlightCol = '#fda4af';
    lightMode = 'ALERT';
  } else if (isSuccess) {
    accent = '#34d399';
    accentRGB = '52, 211, 153';
    highlightCol = '#6ee7b7';
    lightMode = 'SUCCESS';
  } else if (isRedScan) {
    highlightCol = '#fda4af';
  }

  let glitchIntensity = 0.0;
  if (stage === 'PRISM_MALFUNCTION_GLITCH') {
    glitchIntensity = 0.55 + 0.30 * Math.sin(animT * 23.0);
  } else if (stage === 'SIGNAL_UNKNOWN_INCOMING' || stage === 'ANALYSIS_NEW_SIGNAL_DETECTED') {
    glitchIntensity = 0.18 * (0.5 + 0.5 * Math.sin(animT * 15.0));
  }
  for (const ev of (sceneData.events || [])) {
    if (t >= ev.start && t <= ev.end) {
      if (ev.type === 'glitch_transition_red') glitchIntensity = 0.95;
      else if (ev.type === 'glitch_voice' || ev.type === 'glitch_heavy') glitchIntensity = Math.max(glitchIntensity, 0.75);
      else if (ev.type === 'glitch_light') glitchIntensity = Math.max(glitchIntensity, 0.35);
    }
  }

  // 1. Draw Sci-Fi Lab Background
  const bgGrad = ctx.createRadialGradient(W * 0.72, H * 0.42, 60, W * 0.5, H * 0.5, W * 0.85);
  if (isAlert) {
    bgGrad.addColorStop(0, '#260b18');
    bgGrad.addColorStop(0.55, '#100818');
    bgGrad.addColorStop(1, '#04060e');
  } else {
    bgGrad.addColorStop(0, '#0f2547');
    bgGrad.addColorStop(0.55, '#071226');
    bgGrad.addColorStop(1, '#030712');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = `rgba(${accentRGB}, 0.07)`;
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 80) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y <= H; y += 80) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  // Subtle halo ring behind NOVA
  ctx.save();
  ctx.strokeStyle = `rgba(${accentRGB}, 0.20)`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(1490, 410, 235, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 2. Draw Left Observation Monitor BEFORE 3D Avatar
  const monX = 72, monY = 132, monW = 860, monH = 610;
  drawMonitorContent(ctx, monX, monY, monW, monH, animT, stage, rawElapsed, accent, accentRGB);
  applyLocalizedMonitorGlitch(ctx, monX, monY, monW, monH, animT, glitchIntensity);

  // 3. Top Real-Time Live Communication Status Bar ("今通信してますよ感")
  drawLiveCommHeader(ctx, animT, envVal, sceneData, curChunk, accent, accentRGB, isAlert, isSuccess);

  // 4. Update & Render 3D VRM Avatar IN FRONT layer (clipped at y=815 above subtitle box bottom)
  if (currentVrm) {
    applySmoothPose(currentVrm, t, curChunk, prevChunk, blendU, envVal, lightMode, animT, dt);
  }
  renderer.render(scene, camera);
  ctx.drawImage(glCanvas, 0, 0, W, 815, 0, 0, W, 815);

  // 5. Sleek 2-Line Semantic Subtitle Box
  const subX = 72, subY = 800, subW = W - 144, subH = 225;
  drawSciFiBox(ctx, subX, subY, subW, subH, 18, 'rgba(5, 12, 26, 0.93)', accent, 2.5);

  drawSciFiBox(ctx, subX + 34, subY - 22, 185, 42, 9, accent, '#ffffff', 1.5);
  ctx.font = '900 20px "Orbitron", sans-serif';
  ctx.fillStyle = '#030712';
  ctx.fillText('NOVA // AI', subX + 56, subY + 6);

  if (curChunk && curChunk.caption) {
    ctx.font = '700 37px "Noto Sans JP", sans-serif';
    drawHighlightedCaption(ctx, curChunk.caption, subX + 54, subY + 86, subW - 108, 60, highlightCol);
  }
};
