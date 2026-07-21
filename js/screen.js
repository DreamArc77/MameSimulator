/* ═══════════════════════════════════════════════════════════
   MAME·SIM — CRT 屏幕
   弧形屏面 + 自定义 CRT shader（扫描线/荫罩/畸变/暗角/闪烁）
   双纹理源：待机自绘动画 ↔ EmulatorJS 游戏 canvas
   ═══════════════════════════════════════════════════════════ */

import * as THREE from 'three';

const CRT_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const CRT_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform float uTime;
uniform vec2  uRes;      // 源画面分辨率
uniform float uOn;       // 0=关屏渐隐 1=正常

/* 桶形畸变，模拟 CRT 曲面 */
vec2 curve(vec2 uv) {
  uv = uv * 2.0 - 1.0;
  vec2 off = abs(uv.yx) / vec2(7.0, 5.0);
  uv = uv + uv * off * off;
  return uv * 0.5 + 0.5;
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 uv = curve(vUv);
  vec3 col = vec3(0.0);

  if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) {
    // 轻微色差
    float ab = 0.0012;
    col.r = texture2D(uTex, uv + vec2(ab, 0.0)).r;
    col.g = texture2D(uTex, uv).g;
    col.b = texture2D(uTex, uv - vec2(ab, 0.0)).b;

    // 扫描线（跟随源分辨率行数）
    float scan = 0.82 + 0.18 * sin(uv.y * uRes.y * 3.14159265);
    col *= scan;

    // RGB 荫罩（按屏幕像素 3 周期）
    float g = mod(gl_FragCoord.x, 3.0);
    vec3 mask = g < 1.0 ? vec3(1.0, 0.30, 0.30)
              : g < 2.0 ? vec3(0.30, 1.0, 0.30)
                        : vec3(0.30, 0.30, 1.0);
    col *= mix(vec3(1.0), mask * 1.45, 0.30);

    // 暗角
    float vig = 16.0 * uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y);
    col *= pow(vig, 0.18);

    // 亮度 & 闪烁 & 噪点
    col *= 1.18;
    col *= 0.97 + 0.03 * sin(uTime * 118.0);
    col += (hash(uv + fract(uTime)) - 0.5) * 0.025;
  }

  gl_FragColor = vec4(col * uOn, 1.0);
}
`;

/* ── 弧形屏面几何：平面顶点按抛物线弯曲（边缘后退） ── */
function curvedGeometry(width, height, bulge) {
  const geo = new THREE.PlaneGeometry(width, height, 48, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    pos.setZ(i, -bulge * x * x);
  }
  geo.computeVertexNormals();
  return geo;
}

export class ArcadeScreen {
  constructor(width = 1.30, height = 1.00) {
    // ── 待机画面 canvas ──
    this.idleCanvas = document.createElement('canvas');
    this.idleCanvas.width = 320; this.idleCanvas.height = 240;
    this.idleCtx = this.idleCanvas.getContext('2d');
    this.idleTex = new THREE.CanvasTexture(this.idleCanvas);
    this.idleTex.colorSpace = THREE.SRGBColorSpace;
    this._stars = Array.from({ length: 60 }, () => ({
      x: Math.random() * 320, y: Math.random() * 240, s: Math.random() * 1.5 + 0.4
    }));
    this._lastIdleFrame = -1;

    this.gameTex = null;
    this.mode = 'idle';

    this.uniforms = {
      uTex:  { value: this.idleTex },
      uTime: { value: 0 },
      uRes:  { value: new THREE.Vector2(320, 240) },
      uOn:   { value: 1 },
    };

    const mat = new THREE.ShaderMaterial({
      vertexShader: CRT_VERT,
      fragmentShader: CRT_FRAG,
      uniforms: this.uniforms,
    });

    this.mesh = new THREE.Mesh(curvedGeometry(width, height, 0.04), mat);
    this.mesh.name = 'crt-screen';
  }

  /* 接入 EmulatorJS 的游戏 canvas */
  setGameCanvas(canvas) {
    if (this.gameTex?.image === canvas) return;
    this.gameTex?.dispose();
    this.gameTex = new THREE.CanvasTexture(canvas);
    this.gameTex.colorSpace = THREE.SRGBColorSpace;
    this.gameTex.minFilter = THREE.LinearFilter;
    this.gameTex.magFilter = THREE.LinearFilter;
    this.uniforms.uTex.value = this.gameTex;
    this.uniforms.uRes.value.set(canvas.width || 320, canvas.height || 240);
    this.mode = 'game';
  }

  /* 回到待机画面 */
  setIdle() {
    this.mode = 'idle';
    this.uniforms.uTex.value = this.idleTex;
    this.uniforms.uRes.value.set(320, 240);
  }

  update(t) {
    this.uniforms.uTime.value = t;
    if (this.mode === 'game' && this.gameTex) {
      this.gameTex.needsUpdate = true;
    } else {
      this._drawIdle(t);
    }
  }

  /* ── 待机像素动画：星空 + 闪烁 INSERT COIN ── */
  _drawIdle(t) {
    const frame = Math.floor(t * 30);
    if (frame === this._lastIdleFrame) return;
    this._lastIdleFrame = frame;

    const x = this.idleCtx;
    x.fillStyle = '#04050c';
    x.fillRect(0, 0, 320, 240);

    // 下落星空
    for (const s of this._stars) {
      s.y += s.s; if (s.y > 240) { s.y = 0; s.x = Math.random() * 320; }
      x.fillStyle = `rgba(0,229,255,${0.25 + s.s * 0.3})`;
      x.fillRect(s.x, s.y, s.s, s.s * 2.5);
    }

    // 标题
    x.textAlign = 'center';
    x.fillStyle = '#ff2d78';
    x.font = 'bold 34px monospace';
    x.shadowColor = '#ff2d78'; x.shadowBlur = 16;
    x.fillText('MAME·SIM', 160, 92);

    // 闪烁 INSERT COIN
    x.shadowBlur = 10;
    if (Math.floor(t * 1.6) % 2 === 0) {
      x.fillStyle = '#ffd257';
      x.shadowColor = '#ffd257';
      x.font = 'bold 19px monospace';
      x.fillText('INSERT COIN', 160, 148);
    }

    x.shadowBlur = 0;
    x.fillStyle = 'rgba(255,255,255,0.55)';
    x.font = '12px monospace';
    x.fillText('DROP .ZIP ROM TO PLAY', 160, 196);
    x.fillStyle = 'rgba(255,255,255,0.28)';
    x.fillText('1UP  KEYBOARD / CLICK CABINET', 160, 216);

    this.idleTex.needsUpdate = true;
  }
}
