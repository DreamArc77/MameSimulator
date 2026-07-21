/* ═══════════════════════════════════════════════════════════
   MAME·SIM — EmulatorJS 集成
   - 核心 wasm 从官方 CDN 按需加载
   - ROM 拖放 → Blob URL → 隐藏容器内启动
   - 游戏 canvas 交给 CRT 屏幕显示
   - 换 ROM/换核心：IndexedDB 暂存后刷新重启（最可靠的重建方式）
   ═══════════════════════════════════════════════════════════ */

/* 核心与运行时完全本地化（vendor/ejs/），离线/部署开箱即用；
   个别缺失文件 EmulatorJS 会自动回退到官方 CDN */
const EJS_DATA = './vendor/ejs/';

import { patchNeoGeoBios } from './zippatch.js';

/* ── AudioContext 钩子（在 loader 注入前安装，收集页面全部音频上下文） ──
   背景：RA 的同步音频驱动在 AudioContext suspended 时会阻塞主循环
   （游戏只出几帧就"卡死"）。核心 wasm 下载完才创建 context，此时
   拖放 ROM 的手势已过期 → 浏览器自动播放策略将其挂起。
   收集后，在用户下一次点击/按键时统一 resume。 */
window.__audioContexts = window.__audioContexts || [];
(function hookAudioContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || window.__acHooked) return;
  window.__acHooked = true;
  const proto = AC.prototype;
  window.AudioContext = function (...args) {
    const ctx = new AC(...args);
    window.__audioContexts.push(ctx);
    return ctx;
  };
  window.AudioContext.prototype = proto;
})();

/* 用户手势内调用：唤醒全部音频上下文（幂等） */
export function resumeAllAudio() {
  for (const ctx of window.__audioContexts) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
}

/* 是否存在被挂起的音频上下文（用于 HUD 提示） */
export function hasSuspendedAudio() {
  return window.__audioContexts.some(c => c.state === 'suspended');
}

/* ── IndexedDB：跨刷新传递 ROM ── */
const DB_NAME = 'mame-sim';
const STORE = 'kv';

function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbSet(key, value) {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
  });
}
async function idbTake(key) {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    const g = tx.objectStore(STORE).get(key);
    tx.objectStore(STORE).delete(key);
    g.onsuccess = () => res(g.result);
    g.onerror = () => rej(g.error);
  });
}

export class ArcadeEmulator {
  /**
   * @param {{onStatus:(msg:string,kind?:string)=>void, onCanvas:(c:HTMLCanvasElement)=>void}} hooks
   */
  constructor({ onStatus, onCanvas }) {
    this.onStatus = onStatus;
    this.onCanvas = onCanvas;
    this.booted = false;
    this.lastRom = null;
    // MAME 2003-Plus 默认（实测画面输出稳定）；NeoGeo BIOS 命名差异由 zippatch 自动修补
    this.core = localStorage.getItem('mame-sim-core') || 'mame2003_plus';
  }

  /* 页面加载时调用：检查是否有刷新前暂存的 ROM */
  async init() {
    let pending = null;
    try { pending = await idbTake('pendingRom'); } catch { /* ignore */ }
    if (pending?.file) {
      this.core = pending.core || this.core;
      this.onStatus(`载入 ${pending.name} …`, '');
      this._boot(pending.file, pending.name);
    }
  }

  /* 用户拖入 / 选择 ROM */
  async loadRom(file) {
    if (!file) return;
    if (!/\.(zip|7z|rar|bin|rom)$/i.test(file.name)) {
      this.onStatus('不支持的文件：请拖入街机 ROM（.zip）', 'error');
      return;
    }
    if (this.booted) {
      // 已有实例：暂存后刷新重建
      this.onStatus('正在切换 ROM …', '');
      try {
        await idbSet('pendingRom', { file, name: file.name, core: this.core });
        location.reload();
      } catch {
        this.onStatus('切换失败，请手动刷新后再拖入', 'error');
      }
      return;
    }
    this._boot(file, file.name);
  }

  /* 切换核心；若游戏已在运行则带 ROM 重启 */
  async setCore(core) {
    if (core === this.core) return;
    this.core = core;
    localStorage.setItem('mame-sim-core', core);
    if (this.booted && this.lastRom) {
      this.onStatus('正在切换核心并重启 …', '');
      try {
        await idbSet('pendingRom', { file: this.lastRom.file, name: this.lastRom.name, core });
        location.reload();
      } catch {
        this.onStatus('核心切换失败，请刷新页面', 'error');
      }
    }
  }

  async _boot(file, name) {
    this.booted = true;

    // NeoGeo BIOS 命名自动修补（MAME2003 需要 sfix.sfx/mame.sm1/mamelo.lo 旧命名）
    if (this.core === 'mame2003_plus' && /\.zip$/i.test(name)) {
      this.onStatus('检查 ROM 兼容性 …', '');
      file = await patchNeoGeoBios(file);
    }
    this.lastRom = { file, name };

    window.EJS_player = '#emulator';
    window.EJS_core = this.core;
    // 关键：直接传 File 对象而非 blob URL ——
    // EmulatorJS 会以真实文件名（kof97.zip）写入 wasm FS，
    // MAME/FBNeo 靠 zip 文件名匹配驱动，blob 名会导致载入失败掉回 RA 菜单
    window.EJS_gameUrl = file;
    window.EJS_gameName = name.replace(/\.[^.]+$/, '');
    window.EJS_pathtodata = EJS_DATA;
    window.EJS_startOnLoaded = true;
    window.EJS_backgroundColor = '#000000';

    // 跳过 MAME 版权/警告屏（直上标题画面）。
    // 注意 EJS_defaultOptions 只在读取存档设置时合并进 .opt，首启来不及；
    // 这里在 ready 时包装 getCoreSettings，保证写入核心配置文件前就带上选项。
    const CORE_OPTS = {
      'mame2003-plus_skip_disclaimer': 'enabled',
      'mame2003-plus_skip_warnings': 'enabled',
    };
    window.EJS_ready = () => {
      const E = window.EJS_emulator;
      if (E) {
        const orig = E.getCoreSettings.bind(E);
        E.getCoreSettings = () => {
          let s = orig();
          for (const [k, v] of Object.entries(CORE_OPTS)) {
            if (!s.includes(k)) s += `${k} = "${v}"\n`;
          }
          return s;
        };
      }
      this._onReady();
    };
    window.EJS_onGameStart = () => this.onStatus(`${name} · 运行中`, 'ok');

    this.onStatus(`加载核心 ${this.core}（首次需下载 wasm，请稍候）…`, '');

    const s = document.createElement('script');
    s.src = EJS_DATA + 'loader.js';
    s.onerror = () => this.onStatus('模拟器加载失败：请检查网络（核心来自 cdn.emulatorjs.org）', 'error');
    document.head.appendChild(s);
  }

  /* EmulatorJS 就绪：轮询找到真正的游戏 canvas 交给屏幕；
     同时监视启动失败（核心内屏外显示，用户看不到，必须镜像到 HUD） */
  _onReady() {
    const tryFind = (n) => {
      // 失败检测：EJS 会在屏外容器显示错误文本
      const ej = window.EJS_emulator;
      if (ej?.failedToStart) {
        const errText = document.querySelector('#emulator .ejs_loading_text')?.innerText || '启动失败';
        this.onStatus(`${errText} — 试试切换核心（右上角）`, 'error');
        return;
      }
      const c = document.querySelector('#emulator canvas');
      if (c && c.width > 0) {
        this.onCanvas(c);
        // canvas 出现后仍可能启动失败（如 ROM 缺文件掉进 RetroArch 菜单）
        setTimeout(() => {
          if (window.EJS_emulator?.failedToStart) {
            this.onStatus('ROM 载入失败 — 可能是该核心不兼容此 ROM set，请切换核心重试', 'error');
          }
        }, 15000);
        return;
      }
      if (n < 240) setTimeout(() => tryFind(n + 1), 500);
      else this.onStatus('启动超时 — 请检查网络后刷新重试', 'error');
    };
    tryFind(0);
  }

  /* 向模拟器容器派发合成按键（EmulatorJS 绑定在容器上，读 keyCode） */
  sendKey(keyInfo, down) {
    if (!this.booted) return;
    const target = document.querySelector('#emulator');
    if (!target) return;
    const ev = new KeyboardEvent(down ? 'keydown' : 'keyup', {
      key: keyInfo.key, code: keyInfo.code, bubbles: true, cancelable: true,
    });
    // EmulatorJS 读取遗留 keyCode，构造参数未必生效，强制写入；
    // _sim 标记防止 main.js 的窗口级监听器重复转发（回环）
    Object.defineProperty(ev, 'keyCode', { get: () => keyInfo.keyCode });
    Object.defineProperty(ev, 'which', { get: () => keyInfo.keyCode });
    Object.defineProperty(ev, '_sim', { get: () => true });
    target.dispatchEvent(ev);
  }
}
