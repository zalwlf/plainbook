# -*- coding: utf-8 -*-
"""探针 2：登录拦截遮罩 + 扫码能力（本地 localhost，安全上下文）。
1) 未登录访问 h5.html → 跳登录页；
2) 注册后进入 h5 → booting 遮罩移除、界面可见；
3) 账户页点「扫码加入」→ 打开摄像头 sheet（假设备），不再报「不支持」；
4) jsQR 对邀请链接二维码解码 round-trip。
"""
import json
import subprocess
import time
import urllib.request

import websocket

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
BASE = "http://localhost:8080"
PORT = 9232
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
            "--no-proxy-server", "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            "--user-data-dir=C:\\Users\\PC\\AppData\\Local\\Temp\\jianji-probe-gate",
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
        self.console = []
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
                return msg.get("result", {})
            if msg.get("method") == "Runtime.exceptionThrown":
                self.console.append(json.dumps(msg["params"]["exceptionDetails"].get("exception", {}).get("description", ""), ensure_ascii=False)[:200])

    def goto(self, url):
        self.send("Page.enable")
        self.send("Runtime.enable")
        self.send("Page.navigate", url=url)
        time.sleep(1)

    def ev(self, expr, await_promise=False):
        r = self.send("Runtime.evaluate", expression=expr, awaitPromise=await_promise, returnByValue=True)
        res = r.get("result", {})
        if res.get("subtype") == "error" or r.get("exceptionDetails"):
            return "EVAL_ERROR: " + json.dumps(r.get("exceptionDetails", {}).get("exception", {}).get("description", res.get("description", "")), ensure_ascii=False)[:150]
        return res.get("value")

    def url(self):
        return self.ev("location.href")

    def close(self):
        try:
            self.proc.terminate()
        except Exception:
            pass


b = Browser()
try:
    # 1) 全新访客
    b.goto(BASE + "/h5.html")
    b.ev("localStorage.clear(); sessionStorage.clear();")
    b.goto(BASE + "/h5.html")
    time.sleep(2.5)
    check("未登录访问 h5.html 跳到登录页", "index.html" in str(b.url()), "停留: " + str(b.url()))

    # 2) 注册探针账号并进入 h5
    reg = b.ev("""
      (function(){
        return fetch('/api/v1/auth/register', {method:'POST', headers:{'Content-Type':'application/json'},
          body: JSON.stringify({username:'gate2_%d', password:'probe123456', displayName:'拦截探针二'})})
          .then(function(r){return r.json();})
          .then(function(d){
            localStorage.setItem('jianji.tokens.v2', JSON.stringify({accessToken:d.accessToken, refreshToken:d.refreshToken}));
            return 'registered';
          });
      })()
    """ % int(time.time()), await_promise=True)
    check("注册探针账号成功", reg == "registered", str(reg))
    b.goto(BASE + "/h5.html")
    time.sleep(4)
    check("已登录正常停留 h5", "h5.html" in str(b.url()), "停留: " + str(b.url()))
    hidden = b.ev("document.documentElement.classList.contains('booting')")
    check("booting 遮罩已移除", hidden is False, str(hidden))
    vis = b.ev("getComputedStyle(document.querySelector('.app')).visibility")
    check("应用界面可见", vis == "visible", str(vis))

    # 3) 扫码入口：账户页 → 加入家庭 → 扫码加入
    b.ev("(function(){var b=document.querySelector('#manageLinks [data-link=\"join\"]'); if(b) b.click(); return b?'clicked':'no_btn';})()")
    time.sleep(0.6)
    has_join = b.ev("!!document.querySelector('#joinCode')")
    check("加入家庭 sheet 打开", has_join is True, str(has_join))
    b.ev("(function(){var b=document.querySelector('#openScan'); if(b) b.click(); return b?'scan_clicked':'no_scan_btn';})()")
    time.sleep(1.5)
    tip = b.ev("(function(){var t=document.querySelector('#scanTip'); return t?t.textContent:'NO_TIP';})()")
    print("  扫码提示:", repr(tip))
    check("不再提示「当前浏览器不支持」", "不支持" not in str(tip), str(tip))
    check("摄像头已启动或给出明确原因", ("识别中" in str(tip)) or ("摄像头" in str(tip)), str(tip))
    has_video = b.ev("!!document.querySelector('#scanV')")
    check("取景框 video 存在", has_video is True, str(has_video))

    # 4) jsQR round-trip：生成邀请链接二维码 → 解码
    dec = b.ev("""
      (function(){
        return new Promise(function(resolve){
          var q = qrcode(0, 'M');
          q.addData('http://localhost:8080/index.html?invite=AB12CD34&fn=%E6%8E%A2%E9%92%88%E5%AE%B6');
          q.make();
          var holder = document.createElement('div');
          holder.innerHTML = q.createSvgTag({cellSize: 6, margin: 2, scalable: false});
          var svg = holder.querySelector('svg');
          var xml = new XMLSerializer().serializeToString(svg);
          var img = new Image();
          img.onload = function(){
            var c = document.createElement('canvas');
            c.width = img.width; c.height = img.height;
            c.getContext('2d').drawImage(img, 0, 0);
            var d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
            var r = window.jsQR(d.data, d.width, d.height, {inversionAttempts:'dontInvert'});
            resolve(r ? r.data : 'DECODE_FAIL');
          };
          img.onerror = function(){ resolve('IMG_FAIL'); };
          img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
        });
      })()
    """, await_promise=True)
    print("  jsQR 解码结果:", repr(dec))
    check("jsQR 成功解码邀请链接", "invite=AB12CD34" in str(dec), str(dec))

    check("无 JS 异常", len(b.console) == 0, "; ".join(b.console[:3]))
finally:
    b.close()

print("\n结果: %d ok, %d fail" % (PASS, len(FAIL)))
