/* ═══════════════════════════════════════════════════════════
   MAME·SIM — 游戏柜（货架）
   立在街机旁边的金属架，每层摆着游戏卡带；
   卡带封面 Canvas 自绘，点击即取卡载入。
   ═══════════════════════════════════════════════════════════ */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* 卡带封面自绘：主色打底 + 标题竖排 + 年份 */
function cartLabelTexture(game) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 320;
  const x = c.getContext('2d');

  const g = x.createLinearGradient(0, 0, 256, 320);
  g.addColorStop(0, game.color || '#333');
  g.addColorStop(1, '#101018');
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 320);

  // 顶部色带
  x.fillStyle = game.color2 || '#00e5ff';
  x.fillRect(0, 0, 256, 14);

  // 标题
  x.textAlign = 'center';
  x.fillStyle = '#fff';
  x.shadowColor = 'rgba(0,0,0,0.7)';
  x.shadowBlur = 8;
  const words = (game.label || game.title).split(' ');
  x.font = 'bold 44px "Arial Black", Arial, sans-serif';
  words.forEach((w, i) => x.fillText(w, 128, 120 + i * 56));

  x.shadowBlur = 0;
  x.fillStyle = 'rgba(255,255,255,0.65)';
  x.font = '20px Arial';
  x.fillText(game.year || '', 128, 290);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * @param {Array} games  js/games.js 的 GAMES
 * @returns {{group, carts: Array<{mesh, game, restPos}>}}
 */
export function buildGameShelf(games) {
  const group = new THREE.Group();
  const carts = [];

  const W = 1.0, H = 1.7, D = 0.36;         // 架体尺寸
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x23262f, roughness: 0.35, metalness: 0.7,
  });

  // 两侧板
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.03, H, D), frameMat);
    side.position.set(s * W / 2, H / 2, 0);
    side.castShadow = side.receiveShadow = true;
    group.add(side);
  }
  // 背板
  const back = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.02),
    new THREE.MeshStandardMaterial({ color: 0x14161d, roughness: 0.6, metalness: 0.4 }));
  back.position.set(0, H / 2, -D / 2);
  back.receiveShadow = true;
  group.add(back);

  // 三层隔板
  const tiers = [0.12, 0.72, 1.32];
  for (const y of tiers) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(W, 0.03, D), frameMat);
    shelf.position.set(0, y, 0);
    shelf.castShadow = shelf.receiveShadow = true;
    group.add(shelf);
  }
  // 顶板
  const top = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.03, D + 0.02), frameMat);
  top.position.set(0, H, 0);
  top.castShadow = true;
  group.add(top);

  // 顶部小灯牌 "GAMES"
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 512; signCanvas.height = 96;
  const sx = signCanvas.getContext('2d');
  sx.fillStyle = '#0a0612'; sx.fillRect(0, 0, 512, 96);
  sx.textAlign = 'center';
  sx.fillStyle = '#00e5ff';
  sx.shadowColor = '#00e5ff'; sx.shadowBlur = 18;
  sx.font = 'bold 56px "Arial Black", Arial, sans-serif';
  sx.fillText('GAMES', 256, 66);
  const signTex = new THREE.CanvasTexture(signCanvas);
  signTex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(0.8, 0.15),
    new THREE.MeshBasicMaterial({ map: signTex })
  );
  sign.position.set(0, H + 0.12, 0.05);
  group.add(sign);

  // ── 悬浮提示牌「点击选择游戏」：灯牌上方，轻微上下浮动 ──
  const hintCanvas = document.createElement('canvas');
  hintCanvas.width = 512; hintCanvas.height = 128;
  const hx = hintCanvas.getContext('2d');
  hx.clearRect(0, 0, 512, 128);
  hx.textAlign = 'center';
  hx.fillStyle = '#ffd257';
  hx.shadowColor = '#ffd257'; hx.shadowBlur = 14;
  hx.font = 'bold 44px "PingFang SC", "Microsoft YaHei", sans-serif';
  hx.fillText('点击卡带选择游戏', 256, 56);
  hx.font = '28px Arial';
  hx.fillText('▼', 256, 108);
  const hintTex = new THREE.CanvasTexture(hintCanvas);
  hintTex.colorSpace = THREE.SRGBColorSpace;
  const hint = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.225),
    new THREE.MeshBasicMaterial({ map: hintTex, transparent: true, opacity: 0.95, side: THREE.DoubleSide })
  );
  hint.position.set(0, H + 0.42, 0.08);
  hint.name = 'shelf-hint';
  group.add(hint);

  // ── 摆卡带：从下往上，每层最多 4 盒 ──
  const perRow = 4;
  games.forEach((game, i) => {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    if (row >= tiers.length) return;

    const cart = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1a1c24, roughness: 0.3, metalness: 0.3,
    });
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.20, 0.26, 0.035, 2, 0.008), bodyMat);
    body.castShadow = true;
    cart.add(body);

    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.18, 0.225),
      new THREE.MeshStandardMaterial({
        map: cartLabelTexture(game),
        emissive: 0xffffff, emissiveMap: cartLabelTexture(game), emissiveIntensity: 0.25,
        roughness: 0.4,
      })
    );
    label.position.z = 0.0185;
    cart.add(label);

    cart.position.set(
      -0.33 + col * 0.22,
      tiers[row] + 0.015 + 0.13,
      0.05
    );
    group.add(cart);

    const rec = { mesh: cart, game, restZ: cart.position.z, labelMat: label.material };
    body.userData = { type: 'game', ref: rec };
    label.userData = { type: 'game', ref: rec };
    carts.push(rec);
  });

  // 放在机柜右侧，略微朝向玩家
  group.position.set(1.85, 0, -0.55);
  group.rotation.y = -0.28;

  const interactives = [];
  for (const c of carts) interactives.push(...c.mesh.children);

  return { group, carts, interactives, hint };
}
