import subprocess, time, requests, random
PORT = random.randint(9400, 9999)
print('port', PORT)
prof = 'C:\\Users\\ndh\\AppData\\Local\\Temp\\edgetest_' + str(int(time.time()))
edge = subprocess.Popen([
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    '--headless=new', '--enable-unsafe-swiftshader',
    f'--remote-debugging-port={PORT}', '--remote-allow-origins=*',
    '--user-data-dir=' + prof,
    '--no-first-run', '--window-size=1280,800', 'about:blank',
])
for i in range(20):
    time.sleep(1)
    try:
        r = requests.get(f'http://127.0.0.1:{PORT}/json', timeout=2)
        print(i, r.status_code, r.text[:200])
        break
    except Exception as e:
        print(i, type(e).__name__, str(e)[:80])
print('poll:', edge.poll())
subprocess.run(['taskkill', '/F', '/T', '/PID', str(edge.pid)], capture_output=True)
