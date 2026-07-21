/* ═══════════════════════════════════════════════════════════
   MAME·SIM — 纯代码街机机柜
   侧剖面 Shape → ExtrudeGeometry 拉出整机；摇杆/按钮/投币口/
   marquee 全部基础几何体拼装；贴图全部 Canvas 自绘
   ═══════════════════════════════════════════════════════════ */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* ═══════════════ Canvas 自绘贴图 ═══════════════ */

function marqueeTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const x = c.getContext('2d');

  x.fillStyle = '#0a0612';
  x.fillRect(0, 0, 1024, 256);

  // 背景斜线
  x.strokeStyle = 'rgba(255,45,120,0.12)';
  x.lineWidth = 10;
  for (let i = -8; i < 16; i++) {
    x.beginPath(); x.moveTo(i * 90, 256); x.lineTo(i * 90 + 130, 0); x.stroke();
  }

  // 主标题霓虹
  const grad = x.createLinearGradient(200, 0, 824, 0);
  grad.addColorStop(0, '#ff2d78');
  grad.addColorStop(0.5, '#ffd257');
  grad.addColorStop(1, '#00e5ff');
  x.textAlign = 'center';
  x.font = 'bold 108px "Arial Black", Arial, sans-serif';
  x.shadowColor = '#ff2d78'; x.shadowBlur = 34;
  x.fillStyle = grad;
  x.fillText('MAME·SIM', 512, 138);
  x.shadowBlur = 10;
  x.fillText('MAME·SIM', 512, 138);

  x.shadowColor = '#00e5ff'; x.shadowBlur = 12;
  x.fillStyle = '#00e5ff';
  x.font = '300 34px Arial, sans-serif';
  x.fillText('3 D   A R C A D E   S I M U L A T O R', 512, 206);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function coinDoorTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 288;
  const x = c.getContext('2d');

  x.fillStyle = '#16181d';
  x.fillRect(0, 0, 256, 288);
  x.strokeStyle = 'rgba(255,255,255,0.10)';
  x.lineWidth = 4; x.strokeRect(8, 8, 240, 272);

  // 两个投币槽
  for (const sx of [72, 152]) {
    x.fillStyle = '#000';
    x.fillRect(sx, 70, 14, 64);
    x.fillStyle = '#e5383b';
    x.beginPath(); x.arc(sx + 7, 46, 12, 0, 7); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.75)';
    x.font = 'bold 17px Arial';
    x.textAlign = 'center';
    x.fillText('25¢', sx + 7, 52);
  }

  // 退币钮
  x.fillStyle = '#0a0b0e';
  x.fillRect(88, 176, 80, 44);
  x.strokeStyle = 'rgba(255,255,255,0.18)';
  x.strokeRect(88, 176, 80, 44);
  x.fillStyle = 'rgba(255,255,255,0.5)';
  x.font = '13px Arial';
  x.fillText('RETURN', 128, 203);

  x.fillStyle = 'rgba(255,255,255,0.4)';
  x.font = '15px Arial';
  x.fillText('· COIN ·', 128, 258);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function sideArtTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 640;
  const x = c.getContext('2d');

  x.fillStyle = '#12141d';
  x.fillRect(0, 0, 256, 640);

  // 霓虹斜带
  const bands = [['#ff2d78', 0.85], ['#00e5ff', 0.8], ['#ffd257', 0.7]];
  bands.forEach(([col, alpha], i) => {
    x.strokeStyle = col; x.globalAlpha = alpha;
    x.lineWidth = 12 - i * 3;
    x.shadowColor = col; x.shadowBlur = 18;
    x.beginPath();
    x.moveTo(-20, 480 - i * 60);
    x.bezierCurveTo(120, 420 - i * 60, 140, 300 - i * 40, 276, 260 - i * 50);
    x.stroke();
  });
  x.shadowBlur = 0; x.globalAlpha = 1;

  // 竖排文字
  x.save();
  x.translate(64, 320); x.rotate(-Math.PI / 2);
  x.textAlign = 'center';
  x.fillStyle = 'rgba(255,255,255,0.85)';
  x.font = 'bold 52px "Arial Black", Arial, sans-serif';
  x.shadowColor = '#00e5ff'; x.shadowBlur = 14;
  x.fillText('MAME·SIM', 0, 0);
  x.restore();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function panelTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#20242f';
  x.fillRect(0, 0, 512, 256);
  // 拉丝金属
  for (let i = 0; i < 900; i++) {
    x.strokeStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
    const y = Math.random() * 256;
    x.beginPath(); x.moveTo(Math.random() * 512, y);
    x.lineTo(Math.random() * 512, y + (Math.random() - 0.5) * 3); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/* ═══════════════ 机柜构建 ═══════════════ */

const CAB_WIDTH = 1.6;

export function buildCabinet() {
  const group = new THREE.Group();
  const interactives = [];   // 供 Raycaster 探测
  const buttons = [];        // 可按压按钮
  const joysticks = [];      // 可倾斜摇杆

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x171a26, roughness: 0.5, metalness: 0.3,
  });
  const blackMat = new THREE.MeshStandardMaterial({
    color: 0x0a0b0e, roughness: 0.35, metalness: 0.5,
  });

  /* ── 机身：侧剖面挤出 ── */
  const profile = [
    [0.20, 0.00], [0.20, 1.00], [-0.20, 1.04], [-0.20, 1.24],
    [0.32, 1.56], [0.46, 2.78], [0.40, 2.98], [0.34, 3.42],
    [0.90, 3.52], [1.42, 3.52], [1.42, 0.00],
  ];
  const shape = new THREE.Shape();
  shape.moveTo(profile[0][0], profile[0][1]);
  for (let i = 1; i < profile.length; i++) shape.lineTo(profile[i][0], profile[i][1]);
  shape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(shape, { depth: CAB_WIDTH, bevelEnabled: false });
  bodyGeo.rotateY(Math.PI / 2);          // 形状 x(进深) → -z，宽度 → x
  bodyGeo.translate(-CAB_WIDTH / 2, 0, 0);
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = body.receiveShadow = true;
  group.add(body);

  /* ── 侧面彩绘 ── */
  const sideTex = sideArtTexture();
  const sideMat = new THREE.MeshStandardMaterial({
    map: sideTex, roughness: 0.45, metalness: 0.2,
  });
  for (const side of [1, -1]) {
    const art = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 2.5), sideMat);
    art.rotation.y = side * Math.PI / 2;
    art.position.set(side * (CAB_WIDTH / 2 + 0.004), 1.65, -0.72);
    group.add(art);
  }

  /* ── 屏幕锚点 +  bezel ── */
  const screenAnchor = new THREE.Object3D();
  screenAnchor.position.set(0, 2.17, -0.345);   // 机身斜面 z≈-0.39，前移避免屏幕边缘被遮挡
  screenAnchor.rotation.x = -0.114;      // 与机身屏面倾角一致
  group.add(screenAnchor);

  const bezelShape = new THREE.Shape();
  bezelShape.moveTo(-0.72, -0.57); bezelShape.lineTo(0.72, -0.57);
  bezelShape.lineTo(0.72, 0.57); bezelShape.lineTo(-0.72, 0.57);
  bezelShape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-0.655, -0.505); hole.lineTo(0.655, -0.505);
  hole.lineTo(0.655, 0.505); hole.lineTo(-0.655, 0.505);
  hole.closePath();
  bezelShape.holes.push(hole);
  const bezel = new THREE.Mesh(
    new THREE.ExtrudeGeometry(bezelShape, { depth: 0.03, bevelEnabled: false }),
    new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: 0.3, metalness: 0.6 })
  );
  bezel.position.z = 0.012;
  bezel.castShadow = true;
  screenAnchor.add(bezel);

  /* ── marquee 灯箱 ── */
  const marquee = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.42),
    new THREE.MeshBasicMaterial({ map: marqueeTexture() })   // 自发光
  );
  marquee.position.set(0, 3.20, -0.362);
  marquee.rotation.x = 0.136;
  group.add(marquee);
  const marqueeBack = new THREE.Mesh(
    new THREE.BoxGeometry(1.54, 0.46, 0.05), blackMat
  );
  marqueeBack.position.set(0, 3.20, -0.392);
  marqueeBack.rotation.x = 0.136;
  group.add(marqueeBack);

  /* ── 控制台 ── */
  const panel = new THREE.Group();
  panel.position.set(0, 1.40, -0.06);
  panel.rotation.x = 0.553;              // 与机身斜面一致
  group.add(panel);

  const panelTop = new THREE.Mesh(
    new RoundedBoxGeometry(1.62, 0.05, 0.68, 2, 0.012),
    new THREE.MeshStandardMaterial({ map: panelTexture(), roughness: 0.4, metalness: 0.55 })
  );
  panelTop.castShadow = panelTop.receiveShadow = true;
  panel.add(panelTop);

  /* 按钮工厂：action 为 keymap 动作 id（null = 装饰） */
  function makeButton(x, z, color, action, small = false) {
    const g = new THREE.Group();
    g.position.set(x, 0.025, z);
    const r = small ? 0.020 : 0.028;

    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(r + 0.007, r + 0.009, 0.006, 24), blackMat);
    rim.position.y = 0.003;
    g.add(rim);

    const mat = new THREE.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: 0.3, roughness: 0.2, metalness: 0.1,
    });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.92, 0.016, 24), mat);
    cap.position.y = 0.010;
    cap.castShadow = true;
    g.add(cap);

    const rec = { cap, mat, restY: cap.position.y, action: action || null, group: g };
    cap.userData = { type: 'button', ref: rec };
    buttons.push(rec);
    interactives.push(cap);
    panel.add(g);
    return rec;
  }

  /* 摇杆工厂 */
  function makeJoystick(x, z, ballColor) {
    const g = new THREE.Group();
    g.position.set(x, 0.025, z);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.010, 28), blackMat);
    base.position.y = 0.005;
    g.add(base);

    const tilt = new THREE.Group();      // 倾斜枢轴（在面板表面）
    tilt.position.y = 0.008;
    g.add(tilt);

    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.10, 16),
      new THREE.MeshStandardMaterial({ color: 0xb8bcc8, roughness: 0.25, metalness: 0.9 }));
    stick.position.y = 0.05;
    stick.castShadow = true;
    tilt.add(stick);

    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.036, 24, 18),
      new THREE.MeshStandardMaterial({ color: ballColor, emissive: ballColor, emissiveIntensity: 0.15, roughness: 0.15 }));
    ball.position.y = 0.115;
    ball.castShadow = true;
    tilt.add(ball);

    const rec = { tilt, group: g, ball };
    ball.userData = stick.userData = { type: 'joystick', ref: rec };
    interactives.push(ball, stick);
    joysticks.push(rec);
    panel.add(g);
    return rec;
  }

  /* ── P1：摇杆 + 6 键（动作 id 对应 keymap） ── */
  const joy1 = makeJoystick(-0.45, 0.05, 0xe5383b);
  //   上排：btn4 btn5 btn6   下排：btn1 btn2 btn3
  makeButton(-0.20, -0.13, 0xffd60a, 'btn4');
  makeButton(-0.08, -0.13, 0xff9f1c, 'btn5');
  makeButton( 0.04, -0.13, 0xff4d6d, 'btn6');
  makeButton(-0.24,  0.03, 0x06d6a0, 'btn1');
  makeButton(-0.12,  0.03, 0x118ab2, 'btn2');
  makeButton( 0.00,  0.03, 0x8338ec, 'btn3');

  /* START / COIN */
  makeButton(0.15, 0.20, 0xf1fa8c, 'start', true);
  makeButton(0.27, 0.20, 0x8ecae6, 'coin', true);

  /* ── P2：装饰位（动画 + 音效，无默认键位） ── */
  const joy2 = makeJoystick(0.70, 0.05, 0x118ab2);
  makeButton(0.30, -0.13, 0xffd60a, null);
  makeButton(0.42, -0.13, 0xff9f1c, null);
  makeButton(0.54, -0.13, 0xff4d6d, null);
  makeButton(0.26,  0.03, 0x06d6a0, null);
  makeButton(0.38,  0.03, 0x118ab2, null);
  makeButton(0.50,  0.03, 0x8338ec, null);

  /* ── 投币门 ── */
  const coinDoor = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.36, 0.025),
    new THREE.MeshStandardMaterial({ map: coinDoorTexture(), roughness: 0.4, metalness: 0.6 })
  );
  coinDoor.position.set(0, 0.64, -0.1875);
  coinDoor.castShadow = true;
  coinDoor.userData = { type: 'coin' };
  group.add(coinDoor);
  interactives.push(coinDoor);

  /* 投币动画用硬币 */
  const coinMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 0.004, 24),
    new THREE.MeshStandardMaterial({ color: 0xffd257, metalness: 0.9, roughness: 0.2 })
  );
  coinMesh.rotation.x = Math.PI / 2;
  coinMesh.position.set(-0.045, 0.85, -0.16);
  coinMesh.visible = false;
  group.add(coinMesh);

  return {
    group, screenAnchor, interactives, buttons, joysticks,
    joy1, joy2, coinDoor, coinMesh,
  };
}
