# 干净启动验证：skip 选项已在 .opt，等待并连续抓帧看进度
import json, subprocess, time, base64, requests, websocket, random, os

URL = os.environ.get('CDP_URL', 'http://localhost:8000/?rom=kof97.zip')
PORT = random.randint(9400, 9999)
OUT = r'C:\Users\ndh\AppData\Local\Temp'

edge = subprocess.Popen([
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    '--headless=new', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required',
    f'--remote-debugging-port={PORT}', '--remote-allow-origins=*',
    f'--user-data-dir=C:\\Users\\ndh\\AppData\\Local\\Temp\\edgeclean_{int(time.time())}',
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

    def key(kc, key, code):
        for type in ['keydown', 'keyup']:
            evaluate(f"""(()=>{{
                const t = document.querySelector('#emulator');
                const ev = new KeyboardEvent('{type}', {{key:'{key}', code:'{code}', bubbles:true, cancelable:true}});
                Object.defineProperty(ev, 'keyCode', {{get:()=>{kc}}});
                Object.defineProperty(ev, 'which', {{get:()=>{kc}}});
                t.dispatchEvent(ev); return true;
            }})()""")
            pump(0.4)

    send('Runtime.enable'); send('Page.enable')
    send('Page.addScriptToEvaluateOnNewDocument', {'source': '''
        window.__acs = [];
        const AC = window.AudioContext || window.webkitAudioContext;
        window.AudioContext = function(...a) {
            const c = new AC(...a);
            window.__acs.push(c);
            return c;
        };
        window.AudioContext.prototype = AC.prototype;
    '''})
    send('Page.navigate', {'url': URL})

    for i in range(40):
        pump(5)
        st = evaluate("typeof EJS_emulator!=='undefined' ? (EJS_emulator.started?'started':'booting') : null")
        if st == 'started': break
    print('started. opt:', evaluate('JSON.stringify(EJS_emulator.getCoreSettings())'))

    pump(15)
    fn0 = evaluate("(()=>{try{return EJS_emulator.gameManager.functions.getFrameNum()}catch(e){return 'err'}})()")
    print('frame before:', fn0)
    # 枚举音频上下文状态
    print('audio state:', evaluate("JSON.stringify(window.__acs.map(a=>a.state))"))
    print('resume:', evaluate("(async()=>{const r=[]; for(const a of window.__acs){ try{ await a.resume(); r.push(a.state);}catch(e){ r.push('err'); } } return JSON.stringify(r);})()"))
    for i in range(3):
        pump(15)
        fn = evaluate("(()=>{try{return EJS_emulator.gameManager.functions.getFrameNum()}catch(e){return 'err'}})()")
        print(f'[{(i+1)*15}s] frame:', fn)
        grab(f'clean_{(i+1)*15}s')

    print('--- coin + start ---')
    key(86, 'v', 'KeyV'); pump(2)
    key(13, 'Enter', 'Enter')
    pump(20)
    grab('clean_play')
    fn = evaluate("(()=>{try{return EJS_emulator.gameManager.functions.getFrameNum()}catch(e){return 'err'}})()")
    print('final frame:', fn)

try:
    main()
finally:
    subprocess.run(['taskkill', '/F', '/T', '/PID', str(edge.pid)], capture_output=True)
