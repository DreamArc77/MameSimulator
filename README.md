# MAME·SIM — 3D Arcade Simulator

一台活在浏览器里的 3D 街机，旁边立着游戏柜。纯代码建模的机柜：弧形 CRT 屏
（扫描线/荫罩/曲面畸变）、霓虹 marquee、可点击的摇杆与按钮、投币口。
从游戏柜上**取卡带**即可开玩，也可以拖入自己的街机 ROM（.zip）——
画面实时渲染在机柜的 CRT 屏幕上。

灵感与架构致敬 [walkman-2026](https://github.com/GordenSun/walkman-2026)。

## 玩法

| 操作 | 方式 |
| --- | --- |
| 旋转 / 缩放视角 | 拖拽 / 滚轮 |
| 载入游戏 | **点击游戏柜上的卡带**（内置游戏库），或拖放 .zip / 点 `+ DROP ROM` |
| 切换核心 | 右上角下拉（MAME 2003-Plus / FinalBurn Neo），切换后自动带 ROM 重启 |
| 按键映射 | 右上角 `⌨ KEYS`：方向/6 键/投币/开始全部可重绑定，自动保存 |
| 方向 | 键盘方向键，或**鼠标拖动 1P 摇杆**（支持斜向） |
| 按钮 1–6 | 键盘 `X Z E`（下排）/ `S A Q`（上排），或直接点击机柜按钮 |
| 投币 | 键盘 `V`，或点击机身投币口 |
| 开始 | 键盘 `Enter`，或点击 START 钮 |

物理键盘按下时，机柜上对应的按钮/摇杆会同步动作（双向联动）。

> **首次载入后如果画面定格不动**：浏览器自动播放策略把音频上下文挂起了
> （RetroArch 音频阻塞会连带冻结主循环），点一下页面任意处即可恢复——
> 页面会在状态栏给出提示。

## 游戏库

`games/` 目录即游戏库。加游戏两步：

1. 把 zip 拷进 `games/`
2. 在 `js/games.js` 里加一条记录（标题、文件名、封面颜色、推荐核心）

刷新后游戏柜上就会出现新卡带。

## 部署（Vercel）

零配置，开箱即用——EmulatorJS 运行时与核心 wasm 已内置于 `vendor/ejs/`
（~15MB，含 MAME 2003-Plus / FinalBurn Neo），**无需任何外部 CDN**：

```bash
npx vercel          # 项目目录下，框架选 Other，无构建命令
npx vercel --prod
```

或在 Vercel 网页端直接 Import 本仓库，push 即自动部署。

## 局域网部署

```bash
python -m http.server 8000   # 默认已绑定 0.0.0.0
```

局域网其他设备访问 `http://<本机IP>:8000`（本机 IP 用 `ipconfig` 查）。
若无法访问，用管理员 PowerShell 放行端口：

```powershell
netsh advfirewall firewall add rule name="MameSim8000" dir=in action=allow protocol=TCP localport=8000
```

> 注意：模拟器核心 wasm 运行时从 `cdn.emulatorjs.org` 按需下载，
> 访问设备也需要能联网（仅首次）。Three.js 与全部自研代码完全本地化。

## 技术

- **Three.js 0.164**（本地 vendor，无 CDN 依赖）— PMREM 环境反射、PCF 软阴影
- **机柜 100% 代码建模**：侧剖面 `Shape` → `ExtrudeGeometry` 拉出整机，
  摇杆/按钮/投币口全部基础几何体拼装；marquee、侧面彩绘、投币门均为 Canvas 自绘贴图
- **CRT 屏幕**：抛物线弯曲的屏面 + 自定义 shader（桶形畸变、扫描线、RGB 荫罩、
  暗角、色差、闪烁噪点）；无 ROM 时播放自绘 "INSERT COIN" 待机动画
- **EmulatorJS**（RetroArch wasm 核心：MAME 2003-Plus / FinalBurn Neo）在屏外容器运行，
  游戏 canvas 作为 `CanvasTexture` 逐帧贴到 CRT 上
- **街机 ROM 适配**（`js/zippatch.js`）：MAME 2003-Plus 的 NeoGeo 驱动按旧命名找 BIOS
  （`sfix.sfx`/`mame.sm1`/`mamelo.lo`），现代 ROM set 是新命名——载入时在浏览器端
  自动给 zip 补旧命名条目（共享压缩数据，零依赖零解压）
- **音频防冻结**：钩子收集页面 AudioContext，任意手势统一 resume
  （否则核心在自动播放策略下只出几帧就定格）
- **输入**：3D 按钮/摇杆/投币 → 向模拟器容器派发合成 `KeyboardEvent`（含遗留 `keyCode`）；
  物理键盘统一在窗口级转发，互不依赖焦点
- 切换 ROM / 核心：IndexedDB 暂存后刷新重建，稳定无残留
- 零构建、零依赖安装，`index.html` 即全部入口

### 调试入口

- `?rom=<同源路径.zip>` 自动载入 ROM（配合 `tools/` 下的 CDP 脚本做无头验证）
- `&core=fbneo` 强制指定核心
- `tools/cdp_*.py`：headless Edge 调试脚本（抓核心日志、游戏 canvas 帧、注入按键）

## 本地运行

ES Module 需要 HTTP 环境：

```bash
python -m http.server 8000
# 打开 http://localhost:8000
```

> 注意：模拟器核心 wasm 运行时从 `cdn.emulatorjs.org` 按需下载（几十 MB 级别），
> 首次加载需联网；Three.js 与全部自研代码完全本地化。

## ROM 说明

仓库不含任何 ROM。请只使用你有权使用的 ROM 文件，拖入页面后仅在浏览器本地
运行（`Blob URL`），不会上传到任何服务器。兼容性以 CPS1/CPS2/NeoGeo 等 2D 基板为佳。

## License

MIT
