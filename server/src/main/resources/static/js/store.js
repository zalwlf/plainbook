/* ==========================================================
   简记 v2 · 数据层 store.js
   数据来自 Java 后端（js/api.js），本文件只做两件事：
   1) 缓存：把「当前账号 + 家庭 + 成员 + 标签 + 账目」装进内存，
      页面照旧同步读取，渲染逻辑一行不用改；
   2) 门面：Model / Auth / Query / U 的对外签名保持不变，
      写操作改成发请求，返回 Promise<{ ok, msg, data }>。
   接口地址、令牌、401 续期都在 api.js 里，这里不碰 HTTP。
   ========================================================== */
(function (global) {
  'use strict';

  var Api = global.Api;

  var PROFILE_KEY = 'jianji.profile.v2';
  var FAM_KEY = 'jianji.family.v2';
  var INVITE_KEY = 'jianji.pendingInvite.v2';
  var MAX_FAMILIES = 5;
  var INVITE_LEN = 8;
  var PAGE_SIZE = 500;

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function dateStr(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function monthStr(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
  function shiftMonth(d, n) { return new Date(d.getFullYear(), d.getMonth() + n, 1); }
  function shiftDay(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function cleanCode(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 9); }

  /* ---------------- 会话 ---------------- */
  var profile = readProfile();

  function readProfile() {
    try {
      var p = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
      return p && p.id ? p : null;
    } catch (e) { return null; }
  }
  /* 后端字段 displayName → 页面统一用 name */
  function adoptUser(u) {
    if (!u || !u.id) return null;
    profile = {
      id: u.id,
      username: u.username,
      name: u.displayName || u.username,
      createdAt: u.createdAt || null
    };
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch (e) {}
    return profile;
  }
  function adoptSession(auth) {
    Api.adopt(auth);
    return adoptUser(auth && auth.user);
  }

  /* ---------------- 缓存 ---------------- */
  var cache = { families: [], family: null, members: [], tags: [], records: [] };

  function resetCache() {
    cache = { families: [], family: null, members: [], tags: [], records: [] };
  }

  function nf(f) {
    return {
      id: f.id, name: f.name, ownerId: f.ownerId, ownerName: f.ownerName || '',
      inviteCode: f.inviteCode, memberCount: f.memberCount || 0,
      recordCount: f.recordCount || 0, myRole: f.myRole || null, createdAt: f.createdAt
    };
  }
  function nm(m) {
    return {
      id: m.id, familyId: m.familyId, userId: m.userId,
      name: m.displayName || '成员', role: m.role, joinedAt: m.joinedAt
    };
  }
  function nt(t) {
    return {
      id: t.id, familyId: t.familyId, type: t.type, name: t.name,
      icon: t.icon || '🏷️', color: t.color || '#8E8E93', preset: !!t.preset,
      usageCount: t.usageCount == null ? 0 : Number(t.usageCount)
    };
  }
  function nr(r) {
    return {
      id: r.id, familyId: r.familyId, memberId: r.memberId, memberName: r.memberName || '',
      tagId: r.tagId, type: r.type, amount: Number(r.amount) || 0,
      date: r.date, note: r.note || '', images: r.images || [],
      transferGroupId: r.transferGroupId || null,
      createdAt: r.createdAt ? Date.parse(r.createdAt) || Date.now() : Date.now()
    };
  }
  /* 与后端一致：日期倒序，同日按创建时间倒序 */
  function byNewest(a, b) { return b.date.localeCompare(a.date) || b.createdAt - a.createdAt; }

  function upsertFamily(f) {
    var i = cache.families.findIndex(function (x) { return x.id === f.id; });
    if (i >= 0) cache.families[i] = f; else cache.families.push(f);
    if (cache.family && cache.family.id === f.id) cache.family = f;
  }
  function bumpRecordCount(familyId, delta) {
    cache.families.forEach(function (f) { if (f.id === familyId) f.recordCount = Math.max(0, f.recordCount + delta); });
    if (cache.family && cache.family.id === familyId) cache.family.recordCount = Math.max(0, cache.family.recordCount + delta);
  }

  /* ---------------- 拉取 ---------------- */
  function fail(err) {
    return { ok: false, msg: (err && err.message) || '操作失败', status: (err && err.status) || 0 };
  }

  function enc(v) { return encodeURIComponent(v); }
  function num(v) { return v == null ? 0 : Number(v); }

  /* 界面筛选对象 → 查询串。字段与后端 RecordFilter 一一对应，'all' 表示不限。 */
  function filterQS(f) {
    f = f || {};
    var parts = [];
    function add(k, v) {
      if (v === undefined || v === null || v === '' || v === 'all') return;
      parts.push(k + '=' + enc(v));
    }
    add('type', f.type);
    add('memberId', f.memberId);
    add('tagId', f.tagId);
    add('range', f.range);
    if (f.range === 'monthpick') add('month', f.month);
    if (f.range === 'yearpick') add('year', f.year);
    if (f.range === 'custom') { add('from', f.from); add('to', f.to); }
    add('keyword', f.keyword);
    return parts.length ? '?' + parts.join('&') : '';
  }

  function ntag(t) {
    return {
      tagId: t.tagId, name: t.name, icon: t.icon || '🏷️', color: t.color || '#8E8E93',
      value: num(t.value), ratio: num(t.ratio), count: num(t.count)
    };
  }
  function nmem(m) {
    return {
      member: { id: m.memberId, name: m.displayName || '已移除成员', role: m.role },
      income: num(m.income), expense: num(m.expense), net: num(m.net), count: num(m.count)
    };
  }
  function nmonth(m) {
    return { month: m.month, income: num(m.income), expense: num(m.expense), net: num(m.net) };
  }
  function nsum(s) {
    s = s || {};
    return { income: num(s.income), expense: num(s.expense), net: num(s.net), count: num(s.count) };
  }
  /* 成员 × 标签行，字段名与页面一致 */
  function ntagRow(t) {
    return {
      memberId: t.memberId, tagId: t.tagId, name: t.name, icon: t.icon || '🏷️',
      color: t.color || '#8E8E93', income: num(t.income), expense: num(t.expense),
      net: num(t.net), value: num(t.value), count: num(t.count)
    };
  }

  /* 把拉回来的账目并进按 id 去重的缓存，供详情弹层按 id 回查 */
  function mergeRecords(list) {
    var seen = {};
    cache.records.forEach(function (r) { seen[r.id] = true; });
    list.forEach(function (r) { if (!seen[r.id]) cache.records.push(r); });
    cache.records.sort(byNewest);
    return cache.records;
  }

  var Store = {
    /* 校验本地令牌是否仍然有效；无效则清空会话，返回 false */
    boot: function () {
      if (!Api.hasSession()) return Promise.resolve(false);
      return Api.get('/auth/me').then(function (u) {
        adoptUser(u);
        return true;
      }).catch(function (err) {
        if (err.status === 401 || err.status === 404) { Api.clear(); return false; }
        throw err;
      });
    },

    /* 统计接口按页面功能拆分，口径全部在服务端：每个区块各取各的接口 */
    summary: function (familyId, filter) {
      return Api.get('/families/' + enc(familyId) + '/statistics/summary' + filterQS(filter)).then(nsum);
    },

    /* 收支构成：支出侧 / 收入侧各一份按标签聚合列表（环形图数据源） */
    composition: function (familyId, filter) {
      return Api.get('/families/' + enc(familyId) + '/statistics/composition' + filterQS(filter))
        .then(function (res) {
          res = res || {};
          return { expense: (res.expense || []).map(ntag), income: (res.income || []).map(ntag) };
        });
    },

    /* 支出/收入排行榜：单侧列表，服务端按金额降序，limit 可截断 */
    rank: function (familyId, filter, type, limit) {
      var qs = filterQS(filter);
      qs += (qs ? '&' : '?') + 'type=' + enc(type || 'expense');
      if (limit) qs += '&limit=' + limit;
      return Api.get('/families/' + enc(familyId) + '/statistics/rank' + qs)
        .then(function (list) { return (list || []).map(ntag); });
    },

    /* 按家庭成员汇总 */
    members: function (familyId, filter) {
      return Api.get('/families/' + enc(familyId) + '/statistics/members' + filterQS(filter))
        .then(function (list) { return (list || []).map(nmem); });
    },

    /* 月度趋势：按筛选区间自然月分桶 */
    trend: function (familyId, filter) {
      return Api.get('/families/' + enc(familyId) + '/statistics/trend' + filterQS(filter))
        .then(function (list) { return (list || []).map(nmonth); });
    },

    /* 家庭净资产：全部时间，不受筛选影响 */
    netWorth: function (familyId) {
      return Api.get('/families/' + enc(familyId) + '/statistics/net-worth').then(nsum);
    },

    /* 成员 × 标签明细，供「成员统计」页按成员分组 */
    memberTags: function (familyId, filter) {
      return Api.get('/families/' + enc(familyId) + '/statistics/member-tags' + filterQS(filter))
        .then(function (list) { return (list || []).map(ntagRow); });
    },

    /* 分页取明细 */
    page: function (familyId, filter, page, size) {
      var qs = filterQS(filter);
      return Api.get('/families/' + enc(familyId) + '/records' + qs +
        (qs ? '&' : '?') + 'page=' + (page || 1) + '&size=' + (size || 20))
        .then(function (res) {
          var items = ((res && res.items) || []).map(nr);
          mergeRecords(items);
          return {
            items: items, page: num(res.page) || 1, size: num(res.size) || size,
            total: num(res.total), totalPages: num(res.totalPages)
          };
        });
    },

    /* 按筛选取全量（导出用）：逐页拉，前端不常驻整本账 */
    allRecords: function (familyId, filter) {
      var all = [];
      function step(n) {
        return Store.page(familyId, filter, n, PAGE_SIZE).then(function (pg) {
          all = all.concat(pg.items);
          if (pg.totalPages && n < pg.totalPages) return step(n + 1);
          return all;
        });
      }
      return step(1);
    },

    /* 日历打点：{ 'yyyy-MM-dd': 笔数 }，一天一行，与账目总量无关 */
    calendar: function (familyId) {
      return Api.get('/families/' + enc(familyId) + '/records/calendar').then(function (rows) {
        var map = {};
        (rows || []).forEach(function (r) { map[r.date] = num(r.count); });
        return map;
      });
    },

    /* 单笔详情：详情弹层直接问服务端，不再只依赖列表捎带的数据 */
    record: function (id) {
      return Api.get('/records/' + enc(id)).then(function (r) {
        var normalized = nr(r);
        mergeRecords([normalized]);
        return normalized;
      });
    },

    /* 重新拉标签：标签管理里的用量会随记账变化，打开时取一次最新的 */
    reloadTags: function (familyId) {
      return Api.get('/families/' + enc(familyId) + '/tags').then(function (list) {
        cache.tags = (list || []).map(nt);
        return cache.tags;
      });
    },

    loadFamilies: function () {
      return Api.get('/families').then(function (list) {
        cache.families = (list || []).map(nf);
        return cache.families;
      });
    },

    /* 取某个家庭的成员与标签；账目按需分页拉，不再整本下载 */
    loadFamily: function (familyId) {
      if (!familyId) return Promise.resolve(false);
      var known = cache.families.find(function (f) { return f.id === familyId; });
      return Promise.all([
        known ? Promise.resolve(known) : Api.get('/families/' + encodeURIComponent(familyId)).then(nf),
        Api.get('/families/' + encodeURIComponent(familyId) + '/members'),
        Api.get('/families/' + encodeURIComponent(familyId) + '/tags')
      ]).then(function (res) {
        cache.family = res[0];
        upsertFamily(res[0]);
        cache.members = res[1].map(nm);
        cache.tags = res[2].map(nt);
        cache.records = [];   /* 账目按需分页拉，切家庭即清空 */
        return true;
      });
    },

    /* 当前工作集是哪个家庭（用于判断是否需要重新拉取） */
    loadedFamilyId: function () { return cache.family ? cache.family.id : null; }
  };

  /* ---------------- 实体读取（同步，走缓存） ---------------- */
  var Model = {
    limit: MAX_FAMILIES,
    inviteLen: INVITE_LEN,
    cleanInvite: cleanCode,

    families: function () { return cache.families; },
    ownedFamilies: function (userId) {
      return cache.families.filter(function (f) { return f.ownerId === userId; });
    },
    familiesOf: function () { return cache.families; },
    family: function (id) {
      if (!id) return null;
      if (cache.family && cache.family.id === id) return cache.family;
      return cache.families.find(function (f) { return f.id === id; }) || null;
    },
    user: function (id) { return profile && profile.id === id ? profile : null; },

    members: function (familyId) {
      if (familyId && (!cache.family || cache.family.id !== familyId)) return [];
      return cache.members;
    },
    member: function (id) { return cache.members.find(function (m) { return m.id === id; }) || null; },
    memberOf: function (familyId, userId) {
      return cache.members.find(function (m) { return m.familyId === familyId && m.userId === userId; }) || null;
    },

    tags: function (familyId, type) {
      return cache.tags.filter(function (t) {
        return (!familyId || t.familyId === familyId) && (!type || t.type === type);
      });
    },
    tag: function (id) { return cache.tags.find(function (t) { return t.id === id; }) || null; },

    records: function (familyId) {
      if (familyId && (!cache.family || cache.family.id !== familyId)) return [];
      return cache.records;
    },
    record: function (id) { return cache.records.find(function (r) { return r.id === id; }) || null; },

    /* ---- 用户 ---- */
    addUser: function (username, password, name) {
      return Api.post('/auth/register', {
        username: String(username || '').trim(),
        password: password,
        displayName: String(name || '').trim()
      }).then(function (auth) {
        return { ok: true, data: adoptSession(auth) };
      }).catch(fail);
    },

    /* ---- 家庭 ---- */
    addFamily: function (userId, name) {
      return Api.post('/families', { name: String(name || '').trim() })
        .then(function (f) {
          var created = nf(f);
          upsertFamily(created);
          return { ok: true, data: created };
        }).catch(fail);
    },
    renameFamily: function (id, name) {
      return Api.patch('/families/' + encodeURIComponent(id), { name: String(name || '').trim() })
        .then(function (f) {
          upsertFamily(nf(f));
          return { ok: true, data: Model.family(id) };
        }).catch(fail);
    },
    removeFamily: function (id, userId) {
      return Api.del('/families/' + encodeURIComponent(id)).then(function () {
        cache.families = cache.families.filter(function (f) { return f.id !== id; });
        if (cache.family && cache.family.id === id) {
          cache.family = null; cache.members = []; cache.tags = []; cache.records = [];
        }
        return { ok: true };
      }).catch(fail);
    },
    /* 轮换邀请码：旧码在客户端先记下来，用于提示 */
    refreshInviteCode: function (familyId, userId) {
      var old = (Model.family(familyId) || {}).inviteCode;
      return Api.post('/families/' + encodeURIComponent(familyId) + '/invite/rotate')
        .then(function (f) {
          upsertFamily(nf(f));
          return { ok: true, data: Model.family(familyId), oldCode: old };
        }).catch(fail);
    },
    /* 修改密码：服务端验证原密码并吊销全部刷新令牌，改完需重新登录 */
    changePassword: function (currentPassword, newPassword) {
      return Api.post('/auth/change-password', { currentPassword: currentPassword, newPassword: newPassword })
        .then(function () { return { ok: true }; })
        .catch(fail);
    },

    joinFamily: function (userId, code) {
      var clean = cleanCode(code);
      if (!/^[A-Z0-9]{6,9}$/.test(clean)) {
        return Promise.resolve({ ok: false, msg: '邀请码格式不正确（6–9 位字母或数字）' });
      }
      return Api.post('/families/join', { inviteCode: clean }).then(function (f) {
        var joined = nf(f);
        upsertFamily(joined);
        return Store.loadFamilies().then(function () {
          return Store.loadFamily(joined.id);
        }).then(function () {
          return {
            ok: true,
            data: { family: Model.family(joined.id), member: Model.memberOf(joined.id, userId) }
          };
        });
      }).catch(fail);
    },
    removeMember: function (id, operatorId) {
      var m = Model.member(id);
      if (!m) return Promise.resolve({ ok: false, msg: '成员不存在' });
      return Api.del('/families/' + encodeURIComponent(m.familyId) + '/members/' + encodeURIComponent(id))
        .then(function () { return Store.loadFamily(m.familyId); })
        .then(function () { return { ok: true }; })
        .catch(fail);
    },

    /* ---- 标签 ---- */
    addTag: function (familyId, type, name, icon, color) {
      return Api.post('/families/' + encodeURIComponent(familyId) + '/tags', {
        type: type, name: String(name || '').trim(), icon: icon, color: color
      }).then(function (t) {
        var created = nt(t);
        cache.tags.push(created);
        return { ok: true, data: created };
      }).catch(fail);
    },
    updateTag: function (id, patch) {
      var body = {};
      if (patch && patch.name != null) body.name = String(patch.name).trim();
      if (patch && patch.icon) body.icon = patch.icon;
      if (patch && patch.color) body.color = patch.color;
      return Api.patch('/tags/' + encodeURIComponent(id), body).then(function (t) {
        var updated = nt(t);
        cache.tags = cache.tags.map(function (x) { return x.id === id ? updated : x; });
        return { ok: true, data: updated };
      }).catch(fail);
    },
    removeTag: function (id) {
      return Api.del('/tags/' + encodeURIComponent(id)).then(function () {
        cache.tags = cache.tags.filter(function (t) { return t.id !== id; });
        return { ok: true };
      }).catch(fail);
    },
    restorePreset: function (familyId) {
      return Api.post('/families/' + encodeURIComponent(familyId) + '/tags/restore-preset')
        .then(function (res) {
          return Api.get('/families/' + encodeURIComponent(familyId) + '/tags').then(function (tags) {
            cache.tags = tags.map(nt);
            return { ok: true, added: (res && res.added) || 0 };
          });
        }).catch(fail);
    },

    /* ---- 账目 ---- */
    addRecord: function (rec) {
      var body = {
        memberId: rec.memberId, tagId: rec.tagId, type: rec.type,
        amount: Number(rec.amount), date: rec.date || dateStr(),
        note: rec.note || '', images: rec.images || []
      };
      return Api.post('/families/' + encodeURIComponent(rec.familyId) + '/records', body)
        .then(function (r) {
          var created = nr(r);
          cache.records.unshift(created);
          cache.records.sort(byNewest);
          bumpRecordCount(rec.familyId, 1);
          return { ok: true, data: created };
        }).catch(fail);
    },
    /* 内部转账：服务端一次生成两条账目（本人出账 + 对方入账），全部并入缓存 */
    addTransfer: function (tr) {
      var body = {
        toMemberId: tr.toMemberId, amount: Number(tr.amount),
        date: tr.date || dateStr(), note: tr.note || '', images: tr.images || []
      };
      return Api.post('/families/' + encodeURIComponent(tr.familyId) + '/transfers', body)
        .then(function (list) {
          var created = (list || []).map(nr);
          created.forEach(function (r) {
            if (r.familyId === tr.familyId) cache.records.unshift(r);
          });
          cache.records.sort(byNewest);
          bumpRecordCount(tr.familyId, created.length);
          return { ok: true, data: created };
        }).catch(fail);
    },
    removeRecord: function (id) {
      var r = Model.record(id);
      return Api.del('/records/' + encodeURIComponent(id)).then(function () {
        cache.records = cache.records.filter(function (x) { return x.id !== id; });
        if (r) bumpRecordCount(r.familyId, -1);
        return { ok: true };
      }).catch(fail);
    },
    /* 编辑账目：PATCH 只传改过的字段，成功后用服务端返回值同步缓存 */
    updateRecord: function (id, patch) {
      var body = {};
      if (patch && patch.memberId) body.memberId = patch.memberId;
      if (patch && patch.tagId) body.tagId = patch.tagId;
      if (patch && patch.type) body.type = patch.type;
      if (patch && patch.amount != null) body.amount = Number(patch.amount);
      if (patch && patch.date) body.date = patch.date;
      if (patch && patch.note != null) body.note = patch.note;
      if (patch && patch.images) body.images = patch.images;
      return Api.patch('/records/' + encodeURIComponent(id), body).then(function (r) {
        var updated = nr(r);
        cache.records = cache.records.map(function (x) { return x.id === id ? updated : x; });
        if (!cache.records.some(function (x) { return x.id === id; })) cache.records.push(updated);
        cache.records.sort(byNewest);
        return { ok: true, data: updated };
      }).catch(fail);
    }
  };

  /* ---------------- 鉴权 / 会话 ---------------- */
  /* 当前家庭按「用户」维度记住，属于界面偏好，不入库 */
  function famKey(userId) { return FAM_KEY + '.' + userId; }

  var Auth = {
    login: function (u, p) {
      return Api.post('/auth/login', { username: String(u || '').trim(), password: p })
        .then(function (auth) {
          var me = adoptSession(auth);
          return { ok: true, data: me };
        }).catch(fail);
    },

    user: function () { return profile; },

    logout: function () {
      var refreshToken = Api.refreshToken();
      var mine = Api.accessToken();
      var revoke = refreshToken
        ? Api.post('/auth/logout', { refreshToken: refreshToken }).then(function () {}, function () {})
        : Promise.resolve();
      return revoke.then(function () {
        /* 请求期间如果已经重新登录，就不要把新会话清掉 */
        if (Api.accessToken() !== mine) return;
        clearSession();
        Api.clear();   /* 广播一次，让其它标签页也退出 */
      });
    },

    family: function () {
      var u = Auth.user(); if (!u) return null;
      var id = null;
      try { id = localStorage.getItem(famKey(u.id)); } catch (e) {}
      if (id) {
        var hit = Model.family(id);
        if (hit) return hit;
      }
      return cache.families[0] || null;
    },
    setFamily: function (id) {
      var u = Auth.user(); if (!u) return;
      try { localStorage.setItem(famKey(u.id), id); } catch (e) {}
    },
    clearFamily: function () {
      var u = Auth.user();
      if (u) { try { localStorage.removeItem(famKey(u.id)); } catch (e) {} }
    },

    setPendingInvite: function (p) { try { sessionStorage.setItem(INVITE_KEY, JSON.stringify(p)); } catch (e) {} },
    takePendingInvite: function () {
      try {
        var s = sessionStorage.getItem(INVITE_KEY);
        sessionStorage.removeItem(INVITE_KEY);
        return s ? JSON.parse(s) : null;
      } catch (e) { return null; }
    }
  };

  /* 只清本地状态，不碰令牌 —— 令牌由 Api 负责，避免两边互相清引发递归 */
  function clearSession() {
    Auth.clearFamily();
    profile = null;
    try { localStorage.removeItem(PROFILE_KEY); } catch (e) {}
    resetCache();
  }

  /* 令牌失效（刷新失败、被服务端吊销）时，统一清掉本地状态 */
  Api.onChange(function (kind) { if (kind === 'clear') clearSession(); });

  /* ---------------- 工具函数 ----------------
     注意：这里没有任何统计 / 聚合逻辑 —— 所有口径（汇总、构成、排行、趋势）
     都由服务端接口返回，前端只负责展示与格式化，保证全站同一套数字。 */

  var Util = {
    uid: function (p) { return (p || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); },
    dateStr: dateStr, monthStr: monthStr, shiftMonth: shiftMonth, shiftDay: shiftDay,
    money: function (n, sign) {
      n = Number(n) || 0;
      var s = Math.abs(n).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return (sign ? (n >= 0 ? '+' : '-') : (n < 0 ? '-' : '')) + '¥' + s;
    },
    plainMoney: function (n) {
      return (Number(n) || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },
    shortMoney: function (n) {
      n = Number(n) || 0;
      if (Math.abs(n) >= 10000) return (n / 10000).toFixed(1) + '万';
      if (Math.abs(n) >= 1000) return (n / 1000).toFixed(1) + 'k';
      return n.toFixed(0);
    },
    dateCN: function (s) { return s ? Number(s.slice(5, 7)) + '月' + Number(s.slice(8, 10)) + '日' : ''; },
    monthCN: function (s) { return s ? Number(s.slice(5, 7)) + '月' : ''; },
    esc: function (s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    },
    rangeText: function (f) {
      f = f || {};
      if (f.range === 'custom') {
        if (f.from && f.to) return f.from.slice(5).replace('-', '/') + '–' + f.to.slice(5).replace('-', '/');
        return '自定义';
      }
      if (f.range === 'monthpick') return f.month ? f.month.slice(0, 4) + '年' + Number(f.month.slice(5)) + '月' : '按月';
      if (f.range === 'yearpick') return (f.year || '') + '年';
      var m = { month: '本月', quarter: '近3个月', year: '本年', all: '全部时间' };
      return m[f.range] || '近3个月';
    },
    typeText: function (t) { return { all: '总览', income: '收入', expense: '支出' }[t] || '总览'; },
    defaultFilter: function () { return { type: 'all', range: 'quarter', memberId: 'all', month: monthStr(), year: String(new Date().getFullYear()), from: '', to: '' }; }
  };

  /* 维护入口：重新拉取家庭列表（切换账号后归位用） */
  global.Store = Store;
  global.Model = Model;
  global.Auth = Auth;
  global.U = Util;
})(window);
