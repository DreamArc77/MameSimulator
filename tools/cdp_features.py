# 新功能验证：货架渲染 / 点卡带加载 / 按键面板 / 重绑定
import json, subprocess, time, base64, requests, websocket, random

URL = 'http://localhost:8000/'
PORT = random.randint(9400, 9999)
OUT = r'C:\Users\ndh\AppData\Local\Temp'

edge = subprocess.Popen([
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    '--headless=new', '--enable-unsafe-swiftshader',
    f'--remote-debugging-port={PORT}', '--remote-allow-origins=*',
    f'--user-data-dir=C:\\Users\\ndh\\AppData\\Local\\Temp\\edgefeat_{int(time.time())}',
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
        except Exception:
            pass
        if edge.poll() is not None:
            print('edge exited'); break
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

    def page_shot(name):
        rid = send('Page.captureScreenshot', {'format': 'png'})
        results[rid] = None
        t0 = time.time()
        while results[rid] is None and time.time() - t0 < 15: pump(0.5)
        msg = results.pop(rid, None)
        if msg and 'result' in msg:
            open(f'{OUT}\\{name}.png', 'wb').write(base64.b64decode(msg['result']['data']))
            print('saved', name)

    def grab_canvas(name):
        data = evaluate("(()=>{const c=document.querySelector('#emulator canvas');return c?c.toDataURL('image/png'):null})()")
        if data:
            open(f'{OUT}\\{name}.png', 'wb').write(base64.b64decode(data.split(',', 1)[1]))
            print('saved', name)

    def real_key(key, code, vk):
        for t in ['keyDown', 'keyUp']:
            send('Input.dispatchKeyEvent', {
                'type': t, 'key': key, 'code': code,
                'windowsVirtualKeyCode': vk, 'nativeVirtualKeyCode': vk})
            pump(0.3)

    def real_click(x, y):
        for t in ['mousePressed', 'mouseReleased']:
            send('Input.dispatchMouseEvent', {'type': t, 'x': x, 'y': y,
                                              'button': 'left', 'clickCount': 1})
            pump(0.15)

    send('Runtime.enable'); send('Page.enable')
    send('Page.navigate', {'url': URL})
    pump(12)
    page_shot('feat_scene')

    # 1) 卡带屏幕坐标 → 真实点击
    pos = evaluate("""(()=>{
        // 从场景里找第一个卡带（gameshelf 的 interactives 挂在 userData.type='game'）
        // 通过 THREE 场景遍历：货架 group 在 x≈1.85
        let found = null;
        window.__scene TraversePlaceholder
        return null;
    })()""")
    # 上一步无法直接访问 scene（模块作用域），改用投影计算：
    pos = evaluate("""(()=>{
        // 货架位置硬编码自 gameshelf.js：group.position(1.85,0,-0.55) rotation.y=-0.28
        // 第一个卡带局部坐标 (-0.33, 0.265, 0.05)；计算世界坐标再投影
        const THREE_V = {x:1.85, y:0, z:-0.55, ry:-0.28};
        const lx=-0.33, ly=0.265, lz=0.05;
        const cos=Math.cos(THREE_V.ry), sin=Math.sin(THREE_V.ry);
        const wx = THREE_V.x + lx*cos + lz*sin;
        const wz = THREE_V.z - lx*sin + lz*cos;
        const wy = ly;
        // 相机硬编码自 main.js：fov45 pos(1.7,2.2,4.4) target(0,1.7,0)
        // 直接用 DOM canvas + 投影矩阵太复杂 —— 退而求其次：返回世界坐标，由调用方用相机算
        return JSON.stringify([wx, wy, wz]);
    })()""")
    print('cart world pos:', pos)

    # 简化：直接调内部 raycast —— 通过暴露？没有暴露。
    # 退而求其次：用 OrbitControls 相机参数在页面里重新构建投影（import three 模块）
    xy = evaluate("""(async()=>{
        const THREE = await import('./vendor/three.module.min.js');
        const [wx, wy, wz] = %s;
        const cam = new THREE.PerspectiveCamera(45, innerWidth/innerHeight, 0.1, 60);
        cam.position.set(1.7, 2.2, 4.4);
        cam.lookAt(0, 1.7, 0);
        cam.updateMatrixWorld();
        const v = new THREE.Vector3(wx, wy, wz).project(cam);
        return JSON.stringify([(v.x+1)/2*innerWidth, (1-v.y)/2*innerHeight]);
    })()""" % pos)
    x, y = json.loads(xy)
    print('click at', x, y)
    real_click(int(x), int(y))
    pump(3)
    print('status after click:', evaluate("document.getElementById('status').textContent"))

    # 2) 等待游戏启动
    for i in range(40):
        pump(5)
        st = evaluate("typeof EJS_emulator!=='undefined' ? (EJS_emulator.started?'started':'booting') : null")
        if st == 'started': break
    print('emulator:', st)
    pump(20)
    real_key('v', 'KeyV', 86)   # 手势唤醒音频 + 投币
    pump(30)
    grab_canvas('feat_game')

    # 3) 按键面板
    evaluate("document.getElementById('keymap-btn').click()")
    pump(2)
    page_shot('feat_keymap')

    # 4) 重绑定测试：点第一个「修改」，按 J
    evaluate("document.querySelectorAll('.km-rebind')[4].click()")  # btn1 行
    pump(1)
    real_key('j', 'KeyJ', 74)
    pump(1)
    print('btn1 binding now:', evaluate("JSON.parse(localStorage.getItem('mame-sim-keymap')).btn1.label"))
    page_shot('feat_keymap2')

try:
    main()
finally:
    subprocess.run(['taskkill', '/F', '/T', '/PID', str(edge.pid)], capture_output=True)
