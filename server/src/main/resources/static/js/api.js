/* ==========================================================
   简记 v2 · 传输层 api.js
   只负责「把 HTTP 变成 Promise，把错误变成 ApiError」：
   接口地址解析、Bearer 注入、401 自动续期、超时与网络错误归一。

   令牌存在 localStorage：accessToken 2 小时，refreshToken 30 天。
   续期是单飞的 —— 页面初始化会并发发出多个请求，同时过期只换一次。
   ========================================================== */
(function (global) {
  'use strict';

  var TOKEN_KEY = 'jianji.tokens.v2';
  var BASE_KEY = 'jianji.apiBase.v1';
  var REFRESH_MARGIN = 60 * 1000;   /* 到期前 60 秒就提前换，避免卡在临界点上 */
  var TIMEOUT = 15000;

  /* ---------- 接口地址 ----------
     默认与页面同源：前端打包在 jar 里、与接口同一个服务，
     无论直连 8080 还是经 nginx 80/443 反代，同源地址都正确。
     页面从文件系统直接打开时回落本机 8080；线上要指向别的后端时，
     写 localStorage['jianji.apiBase.v1'] 覆盖。 */
  function resolveBase() {
    var override = null;
    try { override = localStorage.getItem(BASE_KEY); } catch (e) {}
    if (override) return override.replace(/\/+$/, '');

    var loc = global.location || {}, protocol = loc.protocol || '';
    if (protocol === 'http:' || protocol === 'https:') {
      return loc.origin + '/api/v1';
    }
    return 'http://localhost:8080/api/v1';
  }

  /* ---------- 错误 ---------- */
  function ApiError(status, code, message, details) {
    var err = Error.call(this, message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.message = message;
    this.details = details || [];
    this.stack = err.stack;
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;

  function statusText(status) {
    if (status === 0) return '网络连接失败，请稍后重试';
    if (status === 400) return '提交的内容不合法';
    if (status === 401) return '登录状态已失效，请重新登录';
    if (status === 403) return '没有权限执行这个操作';
    if (status === 404) return '内容不存在或已被删除';
    if (status === 409) return '操作与现有数据冲突';
    if (status >= 500) return '服务异常，请稍后重试';
    return '请求失败，请稍后重试';
  }

  /* ---------- 会话 ---------- */
  var session = { accessToken: null, refreshToken: null, expiresAt: 0 };
  var listeners = [];

  try {
    var saved = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
    if (saved && saved.accessToken) session = saved;
  } catch (e) { /* 存储损坏就当未登录 */ }

  function persist() {
    try { localStorage.setItem(TOKEN_KEY, JSON.stringify(session)); } catch (e) {}
  }
  function emit(kind) {
    listeners.forEach(function (fn) { try { fn(kind, session); } catch (e) {} });
  }

  function adopt(auth) {
    if (!auth || !auth.accessToken) return;
    session.accessToken = auth.accessToken;
    session.refreshToken = auth.refreshToken;
    session.expiresAt = Date.now() + (Number(auth.expiresIn) || 7200) * 1000;
    persist();
  }

  function clear() {
    session = { accessToken: null, refreshToken: null, expiresAt: 0 };
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
    emit('clear');
  }

  /* ---------- 单次请求 ---------- */
  function send(method, path, body, token) {
    var headers = { Accept: 'application/json' };
    if (body !== undefined && body !== null) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;

    var options = {
      method: method,
      headers: headers,
      body: body === undefined || body === null ? undefined : JSON.stringify(body)
    };
    var timer = null, controller = null;
    if (global.AbortController) {
      controller = new global.AbortController();
      options.signal = controller.signal;
      timer = setTimeout(function () { controller.abort(); }, TIMEOUT);
    }

    return fetch(resolveBase() + path, options).then(function (res) {
      if (timer) clearTimeout(timer);
      if (res.status === 204) return null;
      return res.text().then(function (text) {
        var data = null;
        if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
        if (res.ok) return data;
        throw new ApiError(res.status,
          data && data.code,
          (data && data.message) || statusText(res.status),
          data && data.details);
      });
    }, function (err) {
      if (timer) clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new ApiError(0, 'TIMEOUT', '请求超时，请稍后重试');
      throw new ApiError(0, 'NETWORK', statusText(0));
    });
  }

  /* ---------- 续期（单飞） ---------- */
  var renewing = null;
  function renew() {
    if (renewing) return renewing;
    if (!session.refreshToken) {
      return Promise.reject(new ApiError(401, 'NO_REFRESH', statusText(401)));
    }
    renewing = send('POST', '/auth/refresh', { refreshToken: session.refreshToken }, null)
      .then(function (auth) { adopt(auth); emit('renew'); return auth; })
      .catch(function (err) { clear(); throw err; })
      .then(function (value) { renewing = null; return value; },
            function (err) { renewing = null; throw err; });
    return renewing;
  }

  function ready() {
    if (!session.accessToken) return Promise.resolve();
    if (Date.now() < session.expiresAt - REFRESH_MARGIN) return Promise.resolve();
    if (!session.refreshToken) return Promise.resolve();
    /* 提前续期失败不在这里报错，让请求自己撞 401 后再走一次兜底逻辑 */
    return renew().then(function () {}, function () {});
  }

  function request(method, path, body, retried) {
    return ready().then(function () {
      return send(method, path, body, session.accessToken);
    }).catch(function (err) {
      if (err instanceof ApiError && err.status === 401 && !retried && session.refreshToken) {
        return renew().then(function () { return request(method, path, body, true); });
      }
      throw err;
    });
  }

  global.Api = {
    ApiError: ApiError,
    baseURL: resolveBase,
    configure: function (base) {
      if (base) localStorage.setItem(BASE_KEY, String(base));
      else localStorage.removeItem(BASE_KEY);
    },
    get: function (path) { return request('GET', path); },
    post: function (path, body) { return request('POST', path, body); },
    patch: function (path, body) { return request('PATCH', path, body); },
    del: function (path) { return request('DELETE', path); },
    send: send,
    /* 登录成功后由 store 调用：写入令牌并广播，刷新令牌时也会触发 */
    adopt: function (auth) { adopt(auth); emit('login'); },
    clear: clear,
    onChange: function (fn) { listeners.push(fn); },
    accessToken: function () { return session.accessToken; },
    refreshToken: function () { return session.refreshToken; },
    hasSession: function () { return !!session.refreshToken; }
  };
})(window);
