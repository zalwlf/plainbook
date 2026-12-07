# -*- coding: utf-8 -*-
"""浏览器 E2E：记一笔「内部转账」全链路。
转账模式切换 → 转账人选择 → 保存生成两条账目 → 列表可见 → 清理。
依赖：headless Chrome + websocket-client，用 Python 3.12 运行。
"""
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
            "--user-data-dir=C:\\Users\\PC\\AppData\\Local\\Temp\\jianji-e2e-transfer",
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
        # ---------- 登录（demo 家庭有多名成员，可测转账） ----------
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

        # ---------- 进入记一笔，切到转账 ----------
        b.js("document.querySelector('.tab[data-view=add]').click()")
        time.sleep(0.6)
        r = b.js("""
          (async () => {
            document.querySelector('#addType [data-type=transfer]').click();
            await new Promise(r => setTimeout(r, 300));
            return JSON.stringify({
              transferShown: !document.getElementById('transferCard').classList.contains('hide'),
              tagHidden: document.getElementById('tagCard').classList.contains('hide'),
              chips: Array.from(document.querySelectorAll('#transferMembers .chip')).map(c => c.textContent),
              selected: (document.querySelector('#transferMembers .chip.on') || {}).textContent || null
            });
          })()
        """)
        d = json.loads(r) if isinstance(r, str) and str(r).startswith("{") else {}
        check("转账卡片出现", d.get("transferShown") is True, str(r))
        check("标签卡片隐藏", d.get("tagHidden") is True, str(r))
        check("转账人排除自己", d.get("chips") and "演示用户" not in d["chips"] and len(d["chips"]) >= 1, str(r))
        check("默认选中第一人", d.get("selected") in d.get("chips", []), str(r))

        # ---------- 切回支出：卡片状态还原 ----------
        r = b.js("""
          (async () => {
            document.querySelector('#addType [data-type=expense]').click();
            await new Promise(r => setTimeout(r, 300));
            return JSON.stringify({
              transferHidden: document.getElementById('transferCard').classList.contains('hide'),
              tagShown: !document.getElementById('tagCard').classList.contains('hide')
            });
          })()
        """)
        d = json.loads(r) if isinstance(r, str) and str(r).startswith("{") else {}
        check("切回支出：转账卡隐藏", d.get("transferHidden") is True, str(r))
        check("切回支出：标签卡显示", d.get("tagShown") is True, str(r))

        # ---------- 转账保存 ----------
        b.js("document.querySelector('#addType [data-type=transfer]').click()")
        time.sleep(0.3)
        r = b.js("""
          (async () => {
            const amt = document.getElementById('amount');
            amt.value = '66.60';
            amt.dispatchEvent(new Event('input'));
            document.getElementById('saveBtn').click();
            await new Promise(r => setTimeout(r, 1500));
            return document.getElementById('toast').textContent;
          })()
        """)
        check("转账保存成功提示", "两条账目已生成" in str(r), str(r))

        # ---------- 服务端校验：两条成对账目 ----------
        r = b.js("""
          (async () => {
            const recs = await Store.page(Auth.family().id, {range:'all'}, 1, 200);
            const groups = {};
            recs.items.forEach(x => {
              if (x.transferGroupId) {
                groups[x.transferGroupId] = groups[x.transferGroupId] || [];
                groups[x.transferGroupId].push({type: x.type, amount: x.amount, note: x.note, id: x.id, memberName: x.memberName});
              }
            });
            const keys = Object.keys(groups);
            if (!keys.length) return 'none';
            const pair = groups[keys[0]].sort((a, b) => a.type.localeCompare(b.type));
            window.__pair = groups[keys[0]].map(x => x.id);
            return JSON.stringify({n: keys.length, pair: pair});
          })()
        """)
        d = json.loads(r) if isinstance(r, str) and str(r).startswith("{") else {}
        check("列表出现成对转账账目", d.get("n", 0) >= 1 and len(d.get("pair", [])) == 2, str(r))
        pair = d.get("pair", [])
        out_r = next((x for x in pair if x["type"] == "expense"), None)
        in_r = next((x for x in pair if x["type"] == "income"), None)
        check("出账 66.60 含转账给", out_r and abs(out_r["amount"] - 66.6) < 0.01 and "转账给" in out_r["note"], str(out_r))
        check("入账 66.60 含收到", in_r and abs(in_r["amount"] - 66.6) < 0.01 and "收到" in in_r["note"], str(in_r))

        # ---------- 清理（入账属于对方成员，用 taitai 令牌删） ----------
        r = b.js("""
          (async () => {
            const tokens = JSON.parse(localStorage.getItem('jianji.tokens.v2'));
            for (const id of window.__pair) {
              let res = await fetch('/api/v1/records/' + id, {
                method: 'DELETE',
                headers: {'Authorization': 'Bearer ' + tokens.accessToken}
              });
              if (res.status === 403) {
                const l = await fetch('/api/v1/auth/login', {
                  method: 'POST', headers: {'Content-Type': 'application/json'},
                  body: JSON.stringify({username:'taitai', password:'123456'})
                });
                if (l.ok) {
                  const a = await l.json();
                  res = await fetch('/api/v1/records/' + id, {
                    method: 'DELETE',
                    headers: {'Authorization': 'Bearer ' + a.accessToken}
                  });
                }
              }
              if (res.status !== 204) return 'del-fail-' + res.status;
            }
            return 'cleaned';
          })()
        """)
        check("测试转账清理完成", r == "cleaned", str(r))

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
