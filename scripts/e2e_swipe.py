# -*- coding: utf-8 -*-
"""浏览器 E2E：底部弹层（sheet）下滑手势关闭。
快速下滑 → 关闭；缓慢短距下滑 → 回弹保留。
依赖：headless Chrome + websocket-client，用 Python 3.12 运行。
"""
import json
import subprocess
import time
import urllib.request

import websocket

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
BASE = "http://localhost:8080"
PORT = 9231
PASS = 0
FAIL = []


def check(name, cond, detail=""):
    global PASS
    if cond:
        PASS += 1
        print("  ok  %s" % name)
    else:
        FAIL.append(name)
        print("FAIL  %s  %s" % (name, detail))


class Browser:
    def __init__(self):
        self.proc = subprocess.Popen([
            CHROME, "--headless=new", "--remote-debugging-port=%d" % PORT,
            "--user-data-dir=C:\\Users\\PC\\AppData\\Local\\Temp\\jianji-e2e-swipe",
            "--no-first-run", "--window-size=430,900", "about:blank"
        ])
        ws_url = None
        for _ in range(40):
            try:
                with urllib.request.urlopen("http://127.0.0.1:%d/json/version" % PORT) as r:
                    ws_url = json.loads(r.read())["webSocketDebuggerUrl"]
                break
            except Exception:
                time.sleep(0.3)
        self.ws = websocket.create_connection(ws_url, timeout=15)
        self.mid = 0
        self.session_id = None
        target_id = self.send("Target.createTarget", url="about:blank")["targetId"]
        self.session_id = self.send("Target.attachToTarget", targetId=target_id, flatten=True)["sessionId"]

    def send(self, method, **params):
        self.mid += 1
        payload = {"id": self.mid, "method": method, "params": params}
        if self.session_id:
            payload["sessionId"] = self.session_id
        self.ws.send(json.dumps(payload))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == self.mid:
                if "error" in msg:
                    raise RuntimeError("%s: %s" % (method, msg["error"]))
                return msg.get("result", {})

    def nav(self, url):
        self.send("Page.enable")
        self.send("Page.navigate", url=url)
        time.sleep(2.2)
        self.send("Runtime.enable")
        self.js("(function(){ window.__errs=[]; window.addEventListener('error',function(e){__errs.push(String(e.message))}); })()")

    def js(self, expr):
        r = self.send("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
        if "exceptionDetails" in r:
            return {"__error": r["exceptionDetails"].get("exception", {}).get("description", "js error")}
        return r.get("result", {}).get("value")

    def touch(self, points):
        """points: [(type, x, y, dt)] 依序派发真实触摸事件"""
        for typ, x, y, dt in points:
            if dt:
                time.sleep(dt / 1000.0)
            self.send("Input.dispatchTouchEvent", type=typ, touchPoints=[
                {"x": x, "y": y, "id": 1}])

    def close(self):
        try:
            self.ws.close()
        finally:
            self.proc.terminate()


def swipe(browser, x, y0, y1, ms, steps=8):
    """模拟一次下滑：touchStart → 匀速 touchMove → touchEnd"""
    pts = [("touchStart", x, y0, 0)]
    for i in range(1, steps + 1):
        y = y0 + (y1 - y0) * i / steps
        pts.append(("touchMove", x, y, ms / steps))
    pts.append(("touchEnd", x, y1, 30))
    browser.touch(pts)


def main():
    b = Browser()
    try:
        b.nav(BASE + "/index.html")
        r = b.js("""
          (async () => {
            const res = await fetch('/api/v1/auth/login', {
              method: 'POST', headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({username:'demo', password:'123456'})
            });
            if (!res.ok) return 'login-fail';
            const auth = await res.json();
            localStorage.setItem('jianji.tokens.v2', JSON.stringify({
              accessToken: auth.accessToken, refreshToken: auth.refreshToken,
              expiresAt: Date.now() + (auth.expiresIn || 7200) * 1000
            }));
            return 'ok';
          })()
        """)
        check("登录写入令牌", r == "ok", str(r))
        b.nav(BASE + "/h5.html")
        time.sleep(1.5)

        # ---------- 打开详情弹层（第一行），确认 sheet 弹出 ----------
        r = b.js("""
          (async () => {
            const row = document.querySelector('#detailList .list-row[data-id]');
            if (!row) return 'no-row';
            row.click();
            await new Promise(r => setTimeout(r, 800));
            const sheet = document.getElementById('sheet');
            const rect = sheet.getBoundingClientRect();
            return JSON.stringify({shown: sheet.classList.contains('show'),
              top: Math.round(rect.top), h: Math.round(rect.height)});
          })()
        """)
        d = json.loads(r) if isinstance(r, str) and r.startswith("{") else {}
        check("详情弹层打开", d.get("shown") is True, str(r))
        top = d.get("top", 0)

        # ---------- 快速大幅下滑 → 关闭 ----------
        swipe(b, 215, top + 20, top + 380, 180)
        time.sleep(0.8)
        r = b.js("""
          (() => {
            const sheet = document.getElementById('sheet');
            return JSON.stringify({shown: sheet.classList.contains('show'),
              display: sheet.style.display || ''});
          })()
        """)
        d = json.loads(r) if isinstance(r, str) and r.startswith("{") else {}
        check("快速下滑关闭弹层", d.get("shown") is False, str(r))

        # ---------- 再次打开，缓慢短距下滑 → 回弹保留 ----------
        r = b.js("""
          (async () => {
            const row = document.querySelector('#detailList .list-row[data-id]');
            if (!row) return 'no-row';
            row.click();
            await new Promise(r => setTimeout(r, 800));
            return document.getElementById('sheet').classList.contains('show');
          })()
        """)
        check("弹层再次打开", r is True, str(r))
        r = b.js("JSON.stringify(document.getElementById('sheet').getBoundingClientRect().top)")
        top = json.loads(r)
        swipe(b, 215, top + 20, top + 45, 600)   # 25px 慢滑：低于位移阈值且速度慢
        time.sleep(0.9)
        r = b.js("""
          (() => {
            const sheet = document.getElementById('sheet');
            return JSON.stringify({shown: sheet.classList.contains('show'),
              transform: sheet.style.transform || ''});
          })()
        """)
        d = json.loads(r) if isinstance(r, str) and r.startswith("{") else {}
        check("慢速短距下滑回弹保留", d.get("shown") is True and d.get("transform") == "", str(r))

        # ---------- 拖拽中途掩层变淡、松手后恢复 ----------
        # （前面关过一次再开，直接做一次 150px 中速拖拽后松手，应关闭且 mask 无残留内联样式）
        r = b.js("JSON.stringify(document.getElementById('sheet').getBoundingClientRect().top)")
        top = json.loads(r)
        swipe(b, 215, top + 20, top + 170, 240)
        time.sleep(0.8)
        r = b.js("""
          (() => {
            const sheet = document.getElementById('sheet');
            const mask = document.getElementById('mask');
            return JSON.stringify({shown: sheet.classList.contains('show'),
              maskOpacity: mask.style.opacity || ''});
          })()
        """)
        d = json.loads(r) if isinstance(r, str) and r.startswith("{") else {}
        check("中速下滑关闭", d.get("shown") is False, str(r))
        check("掩层透明度无残留", d.get("maskOpacity") == "", str(r))

        errs = b.js("window.__errs || []") or []
        check("无页面错误", len(errs) == 0, str(errs))

        print("\n%d passed, %d failed" % (PASS, len(FAIL)))
        if FAIL:
            for f in FAIL:
                print("  FAILED:", f)
            raise SystemExit(1)
    finally:
        b.close()


if __name__ == "__main__":
    main()
