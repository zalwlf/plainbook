# -*- coding: utf-8 -*-
"""一次性验证：重命名家庭后，当前家庭卡 / 统计页 chip / 记一笔页 chip 全部同步刷新。"""
import json
import subprocess
import time
import urllib.request

import websocket

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
BASE = "http://localhost:8080"
PORT = 9229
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
            "--user-data-dir=C:\\Users\\PC\\AppData\\Local\\Temp\\jianji-probe-profile",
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

    def close(self):
        try:
            self.ws.close()
        finally:
            self.proc.terminate()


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

        # 读取改名前的三个展示点
        before = b.js("""
          JSON.stringify({
            homeCard: (document.querySelector('#homeSub') || {}).textContent || '',
            chip: (document.getElementById('familyChip') || {}).textContent || '',
            addChip: (document.getElementById('addFamilyChip') || {}).textContent || '',
            famName: (document.getElementById('famName') || {}).textContent || ''
          })
        """)
        before = json.loads(before) if isinstance(before, str) else {}
        old_name = before.get("chip") or before.get("famName") or ""
        check("读取当前家庭名", bool(old_name), json.dumps(before, ensure_ascii=False))

        # 走真实 UI 链路：当前家庭卡 → 重命名 → 保存（与用户操作完全一致）
        new_name = "改名验证家庭XYZ"
        r = b.js("""
          (async () => {
            const card = document.getElementById('currentFamCard');
            if (!card) return 'no-card';
            card.click();
            await new Promise(r => setTimeout(r, 500));
            const rn = document.querySelector('#renameFam');
            if (!rn) return 'no-rename-btn';
            rn.click();
            await new Promise(r => setTimeout(r, 500));
            const input = document.getElementById('famNewName');
            if (!input) return 'no-input';
            input.value = '%s';
            const save = document.getElementById('doRename');
            if (!save) return 'no-save';
            save.click();
            await new Promise(r => setTimeout(r, 1200));
            return 'ok';
          })()
        """ % new_name)
        check("重命名成功", r == "ok", str(r))
        time.sleep(1.0)

        after = b.js("""
          JSON.stringify({
            chip: (document.getElementById('familyChip') || {}).textContent || '',
            addChip: (document.getElementById('addFamilyChip') || {}).textContent || '',
            famName: (document.getElementById('famName') || {}).textContent || '',
            model: (Auth.family() || {}).name || ''
          })
        """)
        after = json.loads(after) if isinstance(after, str) else {}
        check("统计页 chip 已同步", after.get("chip") == new_name, str(after.get("chip")))
        check("记一笔页 chip 已同步", after.get("addChip") == new_name, str(after.get("addChip")))
        check("账户页家庭名已同步", after.get("famName") == new_name, str(after.get("famName")))
        check("缓存对象已更新", after.get("model") == new_name, str(after.get("model")))
        check("无页面错误", b.js("JSON.stringify(window.__errs || [])") == "[]",
              str(b.js("JSON.stringify(window.__errs || [])")))

        # 还原名称（同一条 UI 链路）
        r = b.js("""
          (async () => {
            document.getElementById('currentFamCard').click();
            await new Promise(r => setTimeout(r, 500));
            const rn = document.querySelector('#renameFam');
            if (!rn) return 'no-rename-btn';
            rn.click();
            await new Promise(r => setTimeout(r, 500));
            document.getElementById('famNewName').value = %s;
            document.getElementById('doRename').click();
            await new Promise(r => setTimeout(r, 1200));
            return 'ok';
          })()
        """ % json.dumps(old_name, ensure_ascii=False))
        check("还原家庭名", r == "ok", str(r))
    finally:
        b.close()

    print("\n%d passed, %d failed" % (PASS, len(FAIL)))
    if FAIL:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
