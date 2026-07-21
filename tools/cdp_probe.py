# 输入链路探针：keyChange 计数 + 守卫状态 + simulateInput 直达
import json, subprocess, time, base64, requests, websocket, random, os

URL = os.environ.get('CDP_URL', 'http://localhost:8000/?rom=kof97.zip')
PORT = random.randint(9400, 9999)
OUT = r'C:\Users\ndh\AppData\Local\Temp'

edge = subprocess.Popen([
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    '--headless=new', '--enable-unsafe-swiftshader',
    f'--remote-debugging-port={PORT}', '--remote-allow-origins=*',
    f'--user-data-dir=C:\\Users\\ndh\\AppData\\Local\\Temp\\edgeprobe_{int(time.time())}',
    '--no-first-run', '--window-size=1280,800', 'about:blank',
], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def main():
    ws_url = None
    for _ in range(40):
        try:
            tabs = requests.get(f'http://127.0.0.1:{PORT}/json').json()
            page = [t for t in tabs if t['type'] == 'page']
            if page:
                ws_url = page[0]['webSocketDebuggerUrl']; break
        except Exception:
            pass
        time.sleep(0.5)

    ws = websocket.create_connection(ws_url, timeout=10, suppress_origin=True)
    mid = [0]; results = {}; logs = []

    def send(method, params=None):
        mid[0] += 1
        ws.send(json.dumps({'id': mid[0], 'method': method, 'params': params or {}}))
        return mid[0]

    def pump(seconds):
        end = time.time() + seconds
        ws.settimeout(2)
        while time.time() < end:
            try: msg = json.loads(ws.recv())
            except websocket.WebSocketTimeoutException: continue
            if msg.get('method') == 'Runtime.consoleAPICalled':
                args = [a.get('value', a.get('description', '')) for a in msg['params']['args']]
                logs.append(' '.join(str(a) for a in args))
            if msg.get('id') in results: results[msg['id']] = msg

    def evaluate(expr):
        rid = send('Runtime.evaluate', {'expression': expr, 'returnByValue': True, 'awaitPromise': True})
        results[rid] = None
        t0 = time.time()
        while results[rid] is None and time.time() - t0 < 15: pump(0.5)
        msg = results.pop(rid, None)
        return msg['result'].get('result', {}).get('value') if msg and 'result' in msg else None

    def grab(name):
        data = evaluate("(()=>{const c=document.querySelector('#emulator canvas');return c?c.toDataURL('image/png'):null})()")
        if data:
            open(f'{OUT}\\{name}.png', 'wb').write(base64.b64decode(data.split(',', 1)[1]))
            print('saved', name)

    send('Runtime.enable'); send('Page.enable')
    send('Page.navigate', {'url': URL})

    # 等启动
    for i in range(40):
        pump(5)
        st = evaluate("typeof EJS_emulator!=='undefined' ? (EJS_emulator.started?'started':'booting') : null")
        if st == 'started': break
    print('started.')
    pump(15)

    # 1) 装探针：包装 gameManager.simulateInput（keyChange 会动态调用它）
    print(evaluate("""(()=>{
        const E = EJS_emulator;
        window.__calls = [];
        const orig = E.gameManager.simulateInput.bind(E.gameManager);
        E.gameManager.simulateInput = (player, idx, val) => {
            window.__calls.push([player, idx, val]);
            return orig(player, idx, val);
        };
        window.__guards = JSON.stringify({
            menuDisplay: E.settingsMenu ? E.settingsMenu.style.display : '?',
            popup: E.isPopupOpen(), started: E.started,
        });
        return 'probe installed';
    })()"""))
    print('guards:', evaluate('window.__guards'))

    # 2) 派发合成 Left/Right/V/Enter
    for kc, key, code in [(37,'ArrowLeft','ArrowLeft'), (39,'ArrowRight','ArrowRight'),
                          (86,'v','KeyV'), (13,'Enter','Enter')]:
        for type in ['keydown', 'keyup']:
            evaluate(f"""(()=>{{
                const t = document.querySelector('#emulator');
                const ev = new KeyboardEvent('{type}', {{key:'{key}', code:'{code}', bubbles:true, cancelable:true}});
                Object.defineProperty(ev, 'keyCode', {{get:()=>{kc}}});
                Object.defineProperty(ev, 'which', {{get:()=>{kc}}});
                t.dispatchEvent(ev); return true;
            }})()""")
            pump(0.4)
        pump(1.5)

    print('simulateInput calls from keyboard:', evaluate('JSON.stringify(window.__calls)'))

    # 0) 读取核心 .opt 文件内容，确认注入是否生效
    print('getCoreSettings():', evaluate('JSON.stringify(EJS_emulator.getCoreSettings())'))
    print('wrapped?', evaluate('EJS_emulator.getCoreSettings.toString().includes("mame2003-plus_skip_disclaimer")'))
    print('--- opt file ---')
    print(evaluate("""(()=>{
        try {
          const p = '/home/web_user/retroarch/userdata/config/MAME 2003-Plus/MAME 2003-Plus.opt';
          return new TextDecoder().decode(EJS_emulator.gameManager.FS.readFile(p));
        } catch(e) { return 'ERR ' + e; }
    })()"""))
    # 3) 设置 skip_disclaimer 并重启核心
    print('restart with skip:', evaluate("""(()=>{
        EJS_emulator.changeSettingOption('mame2003-plus_skip_disclaimer', 'enabled');
        EJS_emulator.changeSettingOption('mame2003-plus_skip_warnings', 'enabled');
        EJS_emulator.gameManager.restart();
        return 'restarted';
    })()"""))
    pump(25)
    grab('probe_after_restart')
    # 重启后投币+开始
    for kc, key, code in [(86,'v','KeyV'), (13,'Enter','Enter')]:
        for type in ['keydown', 'keyup']:
            evaluate(f"""(()=>{{
                const t = document.querySelector('#emulator');
                const ev = new KeyboardEvent('{type}', {{key:'{key}', code:'{code}', bubbles:true, cancelable:true}});
                Object.defineProperty(ev, 'keyCode', {{get:()=>{kc}}});
                Object.defineProperty(ev, 'which', {{get:()=>{kc}}});
                t.dispatchEvent(ev); return true;
            }})()""")
            pump(0.4)
        pump(2)
    pump(15)
    grab('probe_play')

try:
    main()
finally:
    subprocess.run(['taskkill', '/F', '/T', '/PID', str(edge.pid)], capture_output=True)
