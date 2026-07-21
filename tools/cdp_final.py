# 终验：无 autoplay 特权下，用 CDP Input 真实手势唤醒音频并验证游戏运行
import json, subprocess, time, base64, requests, websocket, random, os

URL = os.environ.get('CDP_URL', 'http://localhost:8000/?rom=kof97.zip')
PORT = random.randint(9400, 9999)
OUT = r'C:\Users\ndh\AppData\Local\Temp'

edge = subprocess.Popen([
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    '--headless=new', '--enable-unsafe-swiftshader',
    f'--remote-debugging-port={PORT}', '--remote-allow-origins=*',
    f'--user-data-dir=C:\\Users\\ndh\\AppData\\Local\\Temp\\edgefinal_{int(time.time())}',
    '--no-first-run', '--window-size=1280,800', 'about:blank',
], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def main():
    ws_url = None
    for i in range(120):
        try:
            tabs = requests.get(f'http://127.0.0.1:{PORT}/json', timeout=2).json()
            page = [t for t in tabs if t['type'] == 'page']
            if page:
                ws_url = page[0]['webSocketDebuggerUrl']; break
        except Exception as e:
            if i % 20 == 19: print('waiting CDP...', i, type(e).__name__)
        if edge.poll() is not None:
            print('edge exited early:', edge.returncode); break
        time.sleep(0.5)

    ws = websocket.create_connection(ws_url, timeout=10, suppress_origin=True)
    mid = [0]; results = {}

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

    def real_key(key, code, vk):
        """CDP Input 域真实按键（带手势激活）"""
        for t in ['keyDown', 'keyUp']:
            send('Input.dispatchKeyEvent', {
                'type': t, 'key': key, 'code': code,
                'windowsVirtualKeyCode': vk, 'nativeVirtualKeyCode': vk,
            })
            pump(0.35)

    def frame_num():
        return evaluate("(()=>{try{return EJS_emulator.gameManager.functions.getFrameNum()}catch(e){return 'err'}})()")

    send('Runtime.enable'); send('Page.enable')
    send('Page.navigate', {'url': URL})

    for i in range(40):
        pump(5)
        st = evaluate("typeof EJS_emulator!=='undefined' ? (EJS_emulator.started?'started':'booting') : null")
        if st == 'started': break
    print('资源来源:', evaluate("JSON.stringify(performance.getEntriesByType('resource').map(r=>r.name).filter(n=>/ejs|wasm|emulator/.test(n)).map(n=>n.replace(location.origin,'LOCAL')))"))
    print('started. 等待游戏加载（无手势，应冻结）…')
    pump(25)
    print('冻结帧数:', frame_num(), '| audio:', evaluate("JSON.stringify(window.__audioContexts.map(a=>a.state))"))
    grab('final_frozen')

    print('--- 真实手势：按 V（投币） ---')
    real_key('v', 'KeyV', 86)
    pump(10)
    print('唤醒后帧数:', frame_num(), '| audio:', evaluate("JSON.stringify(window.__audioContexts.map(a=>a.state))"))
    pump(25)
    print('25s 后帧数:', frame_num())
    grab('final_running')

    print('--- 真实手势：Enter（开始） ---')
    real_key('Enter', 'Enter', 13)
    pump(20)
    print('最终帧数:', frame_num())
    grab('final_play')

    # 整页截图
    rid = send('Page.captureScreenshot', {'format': 'png'})
    results[rid] = None
    t0 = time.time()
    while results[rid] is None and time.time() - t0 < 15: pump(0.5)
    msg = results.pop(rid, None)
    if msg and 'result' in msg:
        open(OUT + r'\final_page.png', 'wb').write(base64.b64decode(msg['result']['data']))
        print('page shot saved')

try:
    main()
finally:
    subprocess.run(['taskkill', '/F', '/T', '/PID', str(edge.pid)], capture_output=True)
