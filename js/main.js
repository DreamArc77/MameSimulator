/* ═══════════════════════════════════════════════════════════
   MAME·SIM — 主场景与交互
   场景 / 灯光 / 渲染循环 / Raycast 机柜操作 / 键盘双向联动
   ═══════════════════════════════════════════════════════════ */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildCabinet } from './cabinet.js';
import { ArcadeScreen } from './screen.js';
import { ArcadeEmulator, resumeAllAudio, hasSuspendedAudio } from './emulator.js';
import { GAMES } from './games.js';
import { buildGameShelf } from './gameshelf.js';
import { keymap } from './keymap.js';

/* ── 缓动 + 迷你补间（同 walkman-2026 思路） ── */
const easeInOutCubic = t => t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3) / 2;
const easeInQuad = t => t * t;
const tweens = new Set();
function tween(dur, onUpdate, ease = easeInOutCubic, onDone) {
  const tw = { t: 0, dur, onUpdate, ease, onDone };
  tweens.add(tw);
  return tw;
}
function updateTweens(dt) {
  for (const tw of [...tweens]) {
    tw.t += dt;
    const k = Math.min(tw.t / tw.dur, 1);
    tw.onUpdate(tw.ease(k));
    if (k >= 1) { tweens.delete(tw); tw.onDone && tw.onDone(); }
  }
}

/* ── HUD ── */
const statusEl = document.getElementById('status');
function setStatus(msg, kind = '') {
  statusEl.textContent = msg;
  statusEl.className = kind;
}

/* ── 音效（WebAudio 合成，无音频文件） ── */
let actx = null;
function ac() {
  if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function clickSound() {
  const a = ac(), t = a.currentTime;
  const o = a.createOscillator(), g = a.createGain();
  o.type = 'square'; o.frequency.setValueAtTime(2400, t);
  o.frequency.exponentialRampToValueAtTime(900, t + 0.03);
  g.gain.setValueAtTime(0.08, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g).connect(a.destination);
  o.start(t); o.stop(t + 0.06);
}
function coinSound() {
  const a = ac(), t = a.currentTime;
  [[988, 0], [1319, 0.075]].forEach(([f, dt]) => {
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.12, t + dt);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.28);
    o.connect(g).connect(a.destination);
    o.start(t + dt); o.stop(t + dt + 0.3);
  });
}

/* ═══════════════ 渲染器 / 场景 ═══════════════ */
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05060a);
scene.fog = new THREE.Fog(0x05060a, 8, 18);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 60);
camera.position.set(1.7, 2.2, 4.4);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 1.7, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 2.0;
controls.maxDistance = 9;
controls.maxPolarAngle = 1.52;
controls.update();

/* ── 灯光：暗室 + 霓虹氛围 ── */
scene.add(new THREE.HemisphereLight(0x8899bb, 0x0a0a12, 0.35));

const keySpot = new THREE.SpotLight(0xfff2e0, 70, 0, 0.5, 0.7, 1.8);
keySpot.position.set(3, 5.5, 3.5);
keySpot.castShadow = true;
keySpot.shadow.mapSize.set(1024, 1024);
keySpot.shadow.bias = -0.0004;
scene.add(keySpot, keySpot.target);

const rimSpot = new THREE.SpotLight(0x00e5ff, 40, 0, 0.6, 0.9, 1.8);
rimSpot.position.set(-3.5, 4, -3);
scene.add(rimSpot, rimSpot.target);

const marqueeLight = new THREE.PointLight(0xff2d78, 5, 4, 1.8);
marqueeLight.position.set(0, 3.3, 0.6);
scene.add(marqueeLight);

const screenGlow = new THREE.PointLight(0x7fb2ff, 3, 3.2, 1.8);
screenGlow.position.set(0, 2.2, 0.9);
scene.add(screenGlow);

for (const [x, col] of [[2.6, 0xff2d78], [-2.6, 0x00e5ff]]) {
  const p = new THREE.PointLight(col, 7, 6, 1.8);
  p.position.set(x, 0.7, 1.6);
  scene.add(p);
}

/* ── 地面 ── */
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(11, 64),
  new THREE.MeshStandardMaterial({ color: 0x0b0d14, roughness: 0.85, metalness: 0.1 })
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

/* ═══════════════ 机柜 + 屏幕 ═══════════════ */
const cab = buildCabinet();
scene.add(cab.group);

const screen = new ArcadeScreen(1.30, 1.00);
screen.mesh.position.z = 0;
cab.screenAnchor.add(screen.mesh);

/* ═══════════════ 游戏柜 ═══════════════ */
const shelf = buildGameShelf(GAMES);
scene.add(shelf.group);

const ALL_INTERACTIVES = [...cab.interactives, ...shelf.interactives];

/* 从游戏柜取卡载入（带下载进度） */
async function loadShelfGame(game) {
  // 游戏指定核心不同：直接切换（不走 setCore 的重载逻辑，loadRom 会处理）
  if (game.core && game.core !== emulator.core) {
    emulator.core = game.core;
    localStorage.setItem('mame-sim-core', game.core);
    document.getElementById('core-select').value = game.core;
  }
  setStatus(`取卡中… ${game.title}`);
  try {
    const res = await fetch(game.file);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = +res.headers.get('content-length') || 0;
    const chunks = [];
    let loaded = 0;
    if (res.body?.getReader) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.length;
        if (total) setStatus(`下载游戏 ${Math.round(loaded / total * 100)}% — ${game.title}`);
      }
    } else {
      chunks.push(new Uint8Array(await res.arrayBuffer()));
    }
    const file = new File(chunks, game.file.split('/').pop());
    emulator.loadRom(file);
  } catch (e) {
    setStatus('载入失败: ' + e.message, 'error');
  }
}

/* ═══════════════ 模拟器 ═══════════════ */
/* 调试：?core=fbneo 强制指定核心 */
const dbgCore = new URLSearchParams(location.search).get('core');
if (dbgCore) localStorage.setItem('mame-sim-core', dbgCore);

const emulator = new ArcadeEmulator({
  onStatus: setStatus,
  onCanvas: (c) => {
    screen.setGameCanvas(c);
    setStatus('游戏已启动 — 点击机柜或按任意键（首次交互会同步启用声音）· V 投币 · Enter 开始', 'ok');
  },
});

/* 任何真实手势：唤醒被自动播放策略挂起的音频（防游戏启动即"冻结"） */
for (const evt of ['pointerdown', 'keydown']) {
  window.addEventListener(evt, () => resumeAllAudio(), true);
}
/* 启动后若音频仍挂起，提示用户点一下；唤醒后恢复 */
let audioWarned = false;
setInterval(() => {
  if (!emulator.booted) return;
  if (hasSuspendedAudio()) {
    audioWarned = true;
    setStatus('音频被浏览器暂停 — 点击页面任意处以继续游戏', '');
  } else if (audioWarned) {
    audioWarned = false;
    setStatus('游戏运行中 — 键盘或点击机柜操作 · V 投币 · Enter 开始', 'ok');
  }
}, 3000);
emulator.init();
document.getElementById('core-select').value = emulator.core;

/* 调试入口：?rom=kof97.zip 自动载入同源 ROM（方便无头测试） */
const autoRom = new URLSearchParams(location.search).get('rom');
if (autoRom) {
  fetch(autoRom)
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
    .then(b => emulator.loadRom(new File([b], autoRom.split('/').pop())))
    .catch(e => setStatus('自动载入失败: ' + e.message, 'error'));
}

/* ═══════════════ 按键映射（keymap 驱动） ═══════════════ */
// action id → 3D 按钮记录
const BUTTON_BY_ACTION = {};
for (const b of cab.buttons) if (b.action) BUTTON_BY_ACTION[b.action] = b;

/* 按钮按下/抬起（动画 + 转发模拟器） */
function pressButton(rec, down) {
  const targetY = down ? rec.restY - 0.007 : rec.restY;
  const fromY = rec.cap.position.y;
  tween(0.07, k => { rec.cap.position.y = fromY + (targetY - fromY) * k; });
  rec.mat.emissiveIntensity = down ? 1.4 : 0.3;
  if (down) clickSound();
  if (rec.action) emulator.sendKey(keymap.emuKey(rec.action), down);
}

/* 投币 */
function insertCoin() {
  coinSound();
  const coinKey = keymap.emuKey('coin');
  emulator.sendKey(coinKey, true);
  setTimeout(() => emulator.sendKey(coinKey, false), 150);

  // 硬币滑入动画
  const coin = cab.coinMesh;
  coin.visible = true;
  coin.position.set(-0.045, 0.92, -0.155);
  tween(0.38, k => {
    coin.position.y = 0.92 - 0.34 * k;
    coin.rotation.z = k * Math.PI * 2;
  }, easeInQuad, () => { coin.visible = false; });

  // 投币口灯光反馈
  marqueeLight.intensity = 14;
  tween(0.5, k => { marqueeLight.intensity = 14 - 9 * k; });
}

/* ═══════════════ 摇杆状态 ═══════════════ */
const joyState = {
  drag: new Set(),      // 鼠标拖出的方向
  keys: new Set(),      // 物理键盘按下的方向
  active: new Set(),    // 当前生效（已发给模拟器）
};

function setJoystickDirs(dirs) {
  // diff → 发送 keyup/keydown（dir 即 keymap 动作 id）
  for (const d of joyState.active) {
    if (!dirs.has(d)) emulator.sendKey(keymap.emuKey(d), false);
  }
  for (const d of dirs) {
    if (!joyState.active.has(d)) emulator.sendKey(keymap.emuKey(d), true);
  }
  joyState.active = new Set(dirs);

  // 倾斜目标
  const T = 0.24;
  joyTarget.x = (dirs.has('down') ? T : 0) + (dirs.has('up') ? -T : 0);
  joyTarget.z = (dirs.has('left') ? T : 0) + (dirs.has('right') ? -T : 0);
}
function mergedDirs() {
  return new Set([...joyState.drag, ...joyState.keys]);
}
const joyTarget = { x: 0, z: 0 };

/* ═══════════════ 指针交互（Raycast） ═══════════════ */
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let heldButton = null;       // 正被鼠标按住的 3D 按钮
let joyDrag = null;          // {startX, startY}

function pickInteractive(e) {
  pointer.x = (e.clientX / innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(ALL_INTERACTIVES, false);
  return hits[0]?.object || null;
}

canvas.addEventListener('pointerdown', (e) => {
  const obj = pickInteractive(e);
  if (!obj) return;
  const { type, ref } = obj.userData;

  if (type === 'button') {
    heldButton = ref;
    pressButton(ref, true);
    controls.enabled = false;
  } else if (type === 'joystick') {
    if (ref === cab.joysticks[0] || ref === cab.joy1) {
      joyDrag = { startX: e.clientX, startY: e.clientY };
      controls.enabled = false;
    }
  } else if (type === 'coin') {
    insertCoin();
  } else if (type === 'game') {
    // 取卡动画：滑出 → 发光 → 载入
    const cart = ref;
    const z0 = cart.mesh.position.z;
    tween(0.3, k => { cart.mesh.position.z = z0 + 0.14 * k; });
    cart.labelMat.emissiveIntensity = 1.2;
    tween(0.6, k => { cart.labelMat.emissiveIntensity = 1.2 - 0.95 * k; });
    controls.enabled = false;
    setTimeout(() => { controls.enabled = true; }, 400);
    loadShelfGame(cart.game);
  }
});

window.addEventListener('pointermove', (e) => {
  if (joyDrag) {
    const dx = (e.clientX - joyDrag.startX) / 40;   // ~40px 满偏
    const dy = (e.clientY - joyDrag.startY) / 40;
    const dirs = new Set();
    if (dx < -0.5) dirs.add('left');
    if (dx >  0.5) dirs.add('right');
    if (dy < -0.5) dirs.add('up');
    if (dy >  0.5) dirs.add('down');
    joyState.drag = dirs;
    setJoystickDirs(mergedDirs());
  } else if (!heldButton) {
    // 悬停手型
    canvas.style.cursor = pickInteractive(e) ? 'pointer' : 'grab';
  }
});

window.addEventListener('pointerup', () => {
  if (heldButton) {
    pressButton(heldButton, false);
    heldButton = null;
    controls.enabled = true;
  }
  if (joyDrag) {
    joyDrag = null;
    joyState.drag.clear();
    setJoystickDirs(mergedDirs());
    controls.enabled = true;
  }
});

/* ═══════════════ 物理键盘（窗口级 → 动画 + 转发） ═══════════════ */
/* 注意：EmulatorJS 监听的是 #emulator 容器，物理键盘事件默认到不了那里，
   统一在这里转发；合成事件带 _sim 标记防止回环。 */
window.addEventListener('keydown', (e) => {
  // 按键配置捕获流程优先
  if (keymap.handleCaptureKeydown(e)) return;
  if (e._sim || e.repeat || keymap.capturing) return;

  const action = keymap.actionForPhysical(e.keyCode);
  if (!action) return;
  e.preventDefault();

  if (action.kind === 'dir') {
    if (!joyState.keys.has(action.id)) {
      joyState.keys.add(action.id);
      setJoystickDirs(mergedDirs());
    }
    return;
  }
  const rec = BUTTON_BY_ACTION[action.id];
  if (rec) pressButton(rec, true);
});

window.addEventListener('keyup', (e) => {
  if (e._sim || keymap.capturing) return;

  const action = keymap.actionForPhysical(e.keyCode);
  if (!action) return;

  if (action.kind === 'dir') {
    joyState.keys.delete(action.id);
    setJoystickDirs(mergedDirs());
    return;
  }
  const rec = BUTTON_BY_ACTION[action.id];
  if (rec) pressButton(rec, false);
});

/* ═══════════════ ROM 拖放 / 选择 ═══════════════ */
const overlay = document.getElementById('drop-overlay');
let dragDepth = 0;

window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  if (++dragDepth === 1) overlay.classList.add('show');
});
window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  if (--dragDepth <= 0) { dragDepth = 0; overlay.classList.remove('show'); }
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  overlay.classList.remove('show');
  const file = e.dataTransfer?.files?.[0];
  if (file) emulator.loadRom(file);
});

document.getElementById('drop-btn').addEventListener('click', () => {
  document.getElementById('rom-input').click();
});
document.getElementById('rom-input').addEventListener('change', (e) => {
  emulator.loadRom(e.target.files?.[0]);
  e.target.value = '';
});
document.getElementById('core-select').addEventListener('change', (e) => {
  emulator.setCore(e.target.value);
});
document.getElementById('keymap-btn').addEventListener('click', () => {
  keymap.openPanel();
});

/* ═══════════════ 渲染循环 ═══════════════ */
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  updateTweens(dt);

  // 摇杆回弹（弹簧趋近目标倾角）
  const tilt = cab.joy1.tilt.rotation;
  tilt.x += (joyTarget.x - tilt.x) * Math.min(dt * 14, 1);
  tilt.z += (joyTarget.z - tilt.z) * Math.min(dt * 14, 1);

  // 屏幕辉光呼吸 + 轻微闪烁
  screenGlow.intensity = 2.6 + Math.sin(t * 37) * 0.25 + Math.sin(t * 3.1) * 0.35;

  // 游戏柜提示牌浮动
  if (shelf.hint) {
    shelf.hint.position.y = 1.7 + 0.42 + Math.sin(t * 2.2) * 0.035;
    shelf.hint.material.opacity = 0.75 + Math.sin(t * 2.2) * 0.2;
  }

  screen.update(t);
  controls.update();
  renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
