# CDP 驱动 headless Edge：载入页面，收集 console，结束时评估状态并截图
import json, subprocess, time, sys, base64, requests, websocket

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000/?rom=kof97.zip'
WAIT = int(sys.argv[2]) if len(sys.argv) > 2 else 45
SHOT = sys.argv[3] if len(sys.argv) > 3 else r'C:\Users\ndh\AppData\Local\Temp\cdp_shot.png'
PORT = 9333

edge = subprocess.Popen([
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    '--headless=new', '--enable-unsafe-swiftshader',
    f'--remote-debugging-port={PORT}', '--remote-allow-origins=*',
    r'--user-data-dir=C:\Users\ndh\AppData\Local\Temp\edgecdp',
    '--no-first-run', '--window-size=1280,800', 'about:blank',
], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

try:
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
    if not ws_url:
        print('FATAL: no CDP target'); sys.exit(1)

    ws = websocket.create_connection(ws_url, timeout=30, suppress_origin=True)
    mid = [0]
    pending = {}
    def send(method, params=None):
        mid[0] += 1
        ws.send(json.dumps({'id': mid[0], 'method': method, 'params': params or {}}))
        return mid[0]

    logs = []
    send('Runtime.enable'); send('Page.enable'); send('Log.enable')
    send('Page.navigate', {'url': URL})

    eval_id = shot_id = None
    end = time.time() + WAIT
    ws.settimeout(5)
    while True:
        if not eval_id and time.time() > end:
            expr = """JSON.stringify({
                ejsLoaded: typeof EJS_emulator !== 'undefined',
                started: typeof EJS_emulator !== 'undefined' ? EJS_emulator.started : null,
                gameName: typeof EJS_emulator !== 'undefined' ? (EJS_emulator.config||{}).gameName : null,
                core: typeof EJS_emulator !== 'undefined' ? (EJS_emulator.config||{}).core : null,
                canvases: [...document.querySelectorAll('#emulator canvas')].map(c => c.width + 'x' + c.height),
                status: document.getElementById('status').textContent,
            })"""
            eval_id = send('Runtime.evaluate', {'expression': expr, 'returnByValue': True})
        if shot_id and time.time() > end + 10:
            break
        try:
            msg = json.loads(ws.recv())
        except websocket.WebSocketTimeoutException:
            continue
        m = msg.get('method')
        if m == 'Runtime.consoleAPICalled':
            args = [a.get('value', a.get('description', '')) for a in msg['params']['args']]
            logs.append(f"[console.{msg['params']['type']}] " + ' '.join(str(a) for a in args))
        elif m == 'Runtime.exceptionThrown':
            d = msg['params']['exceptionDetails']
            txt = d.get('exception', {}).get('description', d.get('text', ''))
            logs.append('[EXCEPTION] ' + str(txt)[:600])
        elif m == 'Log.entryAdded':
            e = msg['params']['entry']
            logs.append(f"[log.{e['level']}] {e.get('text','')[:300]}")
        elif eval_id and msg.get('id') == eval_id:
            print('--- STATE ---')
            print(json.dumps(json.loads(msg['result']['result']['value']), indent=2, ensure_ascii=False))
            shot_id = send('Page.captureScreenshot', {'format': 'png'})
        elif shot_id and msg.get('id') == shot_id:
            open(SHOT, 'wb').write(base64.b64decode(msg['result']['data']))
            print('screenshot saved:', SHOT)
            break

    print('--- CONSOLE OUTPUT (last 60) ---')
    for l in logs[-60:]:
        print(l)
finally:
    edge.terminate()
