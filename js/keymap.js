/* ═══════════════════════════════════════════════════════════
   MAME·SIM — 按键映射
   双层设计：
   - 模拟器层：EmulatorJS 默认键位（发给核心的 keyCode，固定）
   - 物理层：用户实际按的键（可配置，存 localStorage）
   3D 按钮点击永远发模拟器层键码；物理键盘经映射表转换。
   ═══════════════════════════════════════════════════════════ */

const LS_KEY = 'mame-sim-keymap';

/* 模拟器层固定键位（EmulatorJS 默认 Player1） */
const K = (key, code, keyCode) => ({ key, code, keyCode });

export const ACTIONS = [
  { id: 'up',     label: '方向 ↑',   kind: 'dir', emu: K('ArrowUp', 'ArrowUp', 38) },
  { id: 'down',   label: '方向 ↓',   kind: 'dir', emu: K('ArrowDown', 'ArrowDown', 40) },
  { id: 'left',   label: '方向 ←',   kind: 'dir', emu: K('ArrowLeft', 'ArrowLeft', 37) },
  { id: 'right',  label: '方向 →',   kind: 'dir', emu: K('ArrowRight', 'ArrowRight', 39) },
  { id: 'btn1',   label: '按钮 1',   kind: 'btn', emu: K('x', 'KeyX', 88) },
  { id: 'btn2',   label: '按钮 2',   kind: 'btn', emu: K('z', 'KeyZ', 90) },
  { id: 'btn3',   label: '按钮 3',   kind: 'btn', emu: K('e', 'KeyE', 69) },
  { id: 'btn4',   label: '按钮 4',   kind: 'btn', emu: K('s', 'KeyS', 83) },
  { id: 'btn5',   label: '按钮 5',   kind: 'btn', emu: K('a', 'KeyA', 65) },
  { id: 'btn6',   label: '按钮 6',   kind: 'btn', emu: K('q', 'KeyQ', 81) },
  { id: 'coin',   label: '投币',     kind: 'sys', emu: K('v', 'KeyV', 86) },
  { id: 'start',  label: '开始',     kind: 'sys', emu: K('Enter', 'Enter', 13) },
];

const DEFAULT_BINDINGS = Object.fromEntries(
  ACTIONS.map(a => [a.id, { keyCode: a.emu.keyCode, label: a.emu.key.length === 1 ? a.emu.key.toUpperCase() : a.emu.key }])
);

function loadBindings() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // 合并默认值兜底（新增 action 时旧配置也能用）
      return { ...structuredClone(DEFAULT_BINDINGS), ...parsed };
    }
  } catch { /* ignore */ }
  return structuredClone(DEFAULT_BINDINGS);
}

class Keymap {
  constructor() {
    this.bindings = loadBindings();
    this.capturing = false;
    this._panel = null;
  }

  emuKey(actionId) {
    return ACTIONS.find(a => a.id === actionId)?.emu || null;
  }

  binding(actionId) {
    return this.bindings[actionId];
  }

  actionForPhysical(keyCode) {
    for (const a of ACTIONS) {
      if (this.bindings[a.id]?.keyCode === keyCode) return a;
    }
    return null;
  }

  reset() {
    this.bindings = structuredClone(DEFAULT_BINDINGS);
    this._save();
    this._renderRows();
  }

  _save() {
    localStorage.setItem(LS_KEY, JSON.stringify(this.bindings));
  }

  /* ── 配置面板 ── */
  openPanel() {
    if (this._panel) { this._panel.classList.add('show'); this._renderRows(); return; }
    const panel = document.createElement('div');
    panel.id = 'keymap-panel';
    panel.innerHTML = `
      <div class="km-box">
        <div class="km-head">
          <span>按键映射</span>
          <button class="km-close" title="关闭">×</button>
        </div>
        <div class="km-rows"></div>
        <div class="km-foot">
          <button class="km-reset">恢复默认</button>
          <span class="km-tip">点「修改」后按下新按键 · Esc 取消</span>
        </div>
      </div>`;
    document.body.appendChild(panel);
    this._panel = panel;

    panel.querySelector('.km-close').addEventListener('click', () => this.closePanel());
    panel.querySelector('.km-reset').addEventListener('click', () => this.reset());
    panel.addEventListener('click', (e) => {
      if (e.target === panel) this.closePanel();
    });
    this._renderRows();
    requestAnimationFrame(() => panel.classList.add('show'));
  }

  closePanel() {
    this._panel?.classList.remove('show');
    this.capturing = false;
  }

  _renderRows() {
    const rows = this._panel.querySelector('.km-rows');
    rows.innerHTML = '';
    for (const a of ACTIONS) {
      const b = this.bindings[a.id];
      const row = document.createElement('div');
      row.className = 'km-row';
      row.innerHTML = `
        <span class="km-label">${a.label}</span>
        <span class="km-key ${this.capturing === a.id ? 'capturing' : ''}">${
          this.capturing === a.id ? '按任意键…' : (b?.label || '?')
        }</span>
        <button class="km-rebind">${this.capturing === a.id ? '取消' : '修改'}</button>`;
      row.querySelector('.km-rebind').addEventListener('click', () => {
        this.capturing = this.capturing === a.id ? false : a.id;
        this._renderRows();
      });
      rows.appendChild(row);
    }
  }

  /* main.js 的 keydown 捕获入口；返回 true 表示事件已被配置流程吃掉 */
  handleCaptureKeydown(e) {
    if (!this.capturing) return false;
    e.preventDefault();
    e.stopPropagation();
    if (e.key !== 'Escape') {
      const label = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      // 冲突检查：同一物理键只绑一个动作
      for (const a of ACTIONS) {
        if (a.id !== this.capturing && this.bindings[a.id]?.keyCode === e.keyCode) {
          this.bindings[a.id] = { keyCode: -1, label: '—' };
        }
      }
      this.bindings[this.capturing] = { keyCode: e.keyCode, label };
      this._save();
    }
    this.capturing = false;
    this._renderRows();
    return true;
  }
}

export const keymap = new Keymap();
