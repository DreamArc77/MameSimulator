# CDP 深度调试：抓核心日志 + 直接截取 EmulatorJS canvas + 注入按键
import json, subprocess, time, sys, base64, requests, websocket

import os
URL = os.environ.get('CDP_URL', 'http://localhost:8000/?rom=kof97.zip')
import random
PORT = random.randint(9400, 9999)
OUT = r'C:\Users\ndh\AppData\Local\Temp'

edge = subprocess.Popen([
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    '--headless=new', '--enable-unsafe-swiftshader',
    f'--remote-debugging-port={PORT}', '--remote-allow-origins=*',
    f'--user-data-dir=C:\\Users\\ndh\\AppData\\Local\\Temp\\edgecdp_{int(time.time())}',
    '--no-first-run', '--window-size=1280,800', 'about:blank',
], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def main():
    ws_url = None
    for _ in range(30):
        try:
            tabs = requests.get(f'http://127.0.0.1:{PORT}/json').json()
            page = [t for t in tabs if t['type'] == 'page']
            if page:
                ws_url = page[0]['webSocketDebuggerUrl']; break
        except Exception:
            pass
        time.sleep(0.5)

    ws = websocket.create_connection(ws_url, timeout=10, suppress_origin=True)
    mid = [0]
    results = {}
    logs = []

    def send(method, params=None):
        mid[0] += 1
        ws.send(json.dumps({'id': mid[0], 'method': method, 'params': params or {}}))
        return mid[0]

    def pump(seconds):
        end = time.time() + seconds
        ws.settimeout(2)
        while time.time() < end:
            try:
                msg = json.loads(ws.recv())
            except websocket.WebSocketTimeoutException:
                continue
            m = msg.get('method')
            if m == 'Runtime.consoleAPICalled':
                args = [a.get('value', a.get('description', '')) for a in msg['params']['args']]
                logs.append(f"[{msg['params']['type']}] " + ' '.join(str(a) for a in args))
            elif m == 'Runtime.exceptionThrown':
                d = msg['params']['exceptionDetails']
                logs.append('[EXC] ' + str(d.get('exception', {}).get('description', d.get('text', '')))[:500])
            if msg.get('id') in results:
                results[msg['id']] = msg

    def evaluate(expr):
        rid = send('Runtime.evaluate', {'expression': expr, 'returnByValue': True, 'awaitPromise': True})
        results[rid] = None
        t0 = time.time()
        while results[rid] is None and time.time() - t0 < 15:
            pump(0.5)
        msg = results.pop(rid, None)
        if msg and 'result' in msg:
            return msg['result'].get('result', {}).get('value')
        return None

    def grab_canvas(name):
        data = evaluate("(()=>{const c=document.querySelector('#emulator canvas');return c?c.toDataURL('image/png'):null})()")
        if data:
            png = data.split(',', 1)[1]
            path = f'{OUT}\\{name}.png'
            open(path, 'wb').write(base64.b64decode(png))
            print('canvas saved:', path)

    send('Runtime.enable'); send('Page.enable')
    send('Page.navigate', {'url': URL})

    print('--- waiting for EJS_emulator + started (max 180s) ---')
    for i in range(36):
        pump(5)
        st = evaluate("(typeof EJS_emulator!=='undefined' ? (EJS_emulator.started?'started':'booting') : 'no-ejs') + ' | EJS_core=' + (window.EJS_core||'?') + ' | ls=' + localStorage.getItem('mame-sim-core')")
        print(f'  [{i*5+5}s]', st)
        if st.startswith('started'):
            break
    pump(10)   # 让游戏渲染一会儿
    print('state:', evaluate("""JSON.stringify({
        started: typeof EJS_emulator!=='undefined' ? EJS_emulator.started : null,
        fileName: typeof EJS_emulator!=='undefined' ? EJS_emulator.fileName : null,
        failed: typeof EJS_emulator!=='undefined' ? EJS_emulator.failedToStart : null,
    })"""))
    grab_canvas('kof_boot')

    # 注入按键：down/up 间隔 0.4s，保证跨帧（核心按帧轮询输入）
    def key(kc, key, code):
        for type in ['keydown', 'keyup']:
            evaluate(f"""(()=>{{
                const t = document.querySelector('#emulator');
                const ev = new KeyboardEvent('{type}', {{key:'{key}', code:'{code}', bubbles:true}});
                Object.defineProperty(ev, 'keyCode', {{get:()=>{kc}}});
                Object.defineProperty(ev, 'which', {{get:()=>{kc}}});
                t.dispatchEvent(ev);
                return true;
            }})()""")
            pump(0.4)

    print('--- dismiss disclaimer (Left/Right = OK) ---')
    pump(20)   # 等游戏自检到警告屏
    key(37, 'ArrowLeft', 'ArrowLeft'); pump(2)
    key(39, 'ArrowRight', 'ArrowRight'); pump(6)
    grab_canvas('kof_after_ok')
    print('--- coin + start ---')
    key(86, 'v', 'KeyV'); pump(2)
    key(13, 'Enter', 'Enter'); pump(20)
    grab_canvas('kof_late')
    # 整页合成截图（不受 preserveDrawingBuffer 影响）
    rid = send('Page.captureScreenshot', {'format': 'png'})
    results[rid] = None
    t0 = time.time()
    while results[rid] is None and time.time() - t0 < 15:
        pump(0.5)
    msg = results.pop(rid, None)
    if msg and 'result' in msg:
        open(OUT + r'\kof_page.png', 'wb').write(base64.b64decode(msg['result']['data']))
        print('page shot saved')

    st2 = evaluate("JSON.stringify({paused: EJS_emulator.paused, isFastForward: EJS_emulator.isFastForward, muted: EJS_emulator.muted, volume: EJS_emulator.volume})")
    print('emulator state:', st2)
    evaluate('EJS_emulator.paused ? (EJS_emulator.play(), "resumed") : "not paused"')
    pump(8)
    grab_canvas('kof_final')
    # ── 同 profile 二次加载：skip_disclaimer 已持久化，应直达标题 ──
    print('--- second load (settings persisted) ---')
    send('Page.navigate', {'url': URL})
    for i in range(24):
        pump(5)
        st = evaluate("typeof EJS_emulator!=='undefined' ? (EJS_emulator.started?'started':'booting') : null")
        if st == 'started':
            break
    pump(25)
    grab_canvas('kof_boot2')
    key(86, 'v', 'KeyV'); pump(2)
    key(13, 'Enter', 'Enter'); pump(18)
    grab_canvas('kof_play2')
    print('--- FS root ---')
    print(evaluate("(()=>{try{return JSON.stringify(EJS_emulator.gameManager.FS.readdir('/'))}catch(e){return 'err '+e}})()"))
    open(r'C:/Users/ndh/AppData/Local/Temp/kof_all_logs.txt', 'w', encoding='utf-8').write(chr(10).join(logs))
    print('total logs:', len(logs))

try:
    main()
finally:
    subprocess.run(['taskkill', '/F', '/T', '/PID', str(edge.pid)],
                   capture_output=True)
