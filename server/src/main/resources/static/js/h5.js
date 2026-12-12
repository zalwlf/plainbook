/* ==========================================================
   简记 v2 · 移动端 H5 逻辑 h5.js
   三页：统计 / 记一笔 / 账户    +   独立筛选的统计详情页
   ========================================================== */
(function () {
  'use strict';
  var esc = U.esc;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- 会话与当前家庭：由文件末尾的 boot() 异步填充 ---------- */
  var user = null, family = null, me = null;

  var state = {
    filter: U.defaultFilter(),
    dFilter: null,
    mFilter: null,
    mExpanded: {},
    dots: {},                       /* { 'yyyy-MM-dd': 笔数 }，日历打点用 */
    add: { type: 'expense', tagId: null, toMemberId: null, images: [] },
    draft: null,
    tagMgr: { type: 'expense', icon: '🏷️', color: '#007AFF' }
  };
  var mask = $('mask'), drawer = $('drawer'), sheet = $('sheet');
  var scanStream = null;

  function members() { return family ? Model.members(family.id) : []; }
  function memberName(id) { var m = Model.member(id); return m ? m.name : '未知成员'; }
  function tagOf(id) { return Model.tag(id) || { name: '已删除标签', icon: '📦', color: '#8E8E93' }; }
  function tint(hex, a) { return (hex || '#8E8E93') + (a || '1F'); }
  /* 当前家庭 id，异步回调里用来判断结果是否还属于当前家庭 */
  function fid() { return family ? family.id : null; }

  /* 渲染序号：连续改筛选时只认最后一次请求的结果，避免旧响应盖掉新数据 */
  var seq = { home: 0, detail: 0, mem: 0, me: 0 };
  function newer(key) { seq[key] += 1; return seq[key]; }
  function isCurrent(key, token) { return seq[key] === token; }

  function closeOverlays() {
    UI.closeSheet();
    UI.closeModal();
    drawer.classList.remove('show');
    if (window.Cal) window.Cal.close();
    stopScan();
  }
  function stopScan() {
    if (scanStream) { try { scanStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} scanStream = null; }
  }

  /* ============================================================
     通用筛选控件：类型 / 时间(快捷+按月+按年+自定义) / 成员
     抽屉与统计详情共用同一套渲染与事件逻辑
     ============================================================ */
  var RANGE_LABELS = [
    ['month', '本月'], ['quarter', '近3月'], ['year', '本年'], ['all', '全部'],
    ['monthpick', '按月选'], ['yearpick', '按年选'], ['custom', '自定义']
  ];
  function rangeSegHTML(f, id) {
    return '<div class="seg seg-wrap" id="' + id + '" data-dim="range">' + RANGE_LABELS.map(function (x) {
      return '<button data-v="' + x[0] + '"' + (f.range === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>';
    }).join('') + '</div>';
  }
  function typeSegHTML(f, id) {
    return '<div class="seg" id="' + id + '" data-dim="type">' +
      ['all', 'income', 'expense'].map(function (v) {
        return '<button data-v="' + v + '"' + (f.type === v ? ' class="on"' : '') + '>' + U.typeText(v) + '</button>';
      }).join('') + '</div>';
  }
  function memberButtonsHTML(f) {
    return '<button class="chip ' + (f.memberId === 'all' ? 'on' : '') + '" data-m="all">👨‍👩‍👧 全家</button>' +
      members().map(function (m) {
        return '<button class="chip ' + (f.memberId === m.id ? 'on' : '') + '" data-m="' + m.id + '">' + esc(m.name) + '</button>';
      }).join('');
  }
  function memberChipsHTML(f, id) {
    return '<div class="chips" id="' + id + '">' + memberButtonsHTML(f) + '</div>';
  }
  /* 有账目的日期 → 日历上的小圆点（服务端按日汇总，一天一行） */
  function recordDots() { return state.dots || {}; }
  function refreshDots() {
    if (!family) { state.dots = {}; return Promise.resolve({}); }
    var target = family.id;
    return Store.calendar(target).then(function (map) {
      if (fid() === target) state.dots = map;
      return map;
    }, function () { return state.dots; });
  }
  function monthBig(v) {
    var p = (v || U.monthStr()).split('-');
    return Number(p[0]) + ' 年 ' + Number(p[1]) + ' 月';
  }
  function isoCN(s) {
    return s ? Number(s.slice(0, 4)) + '年' + Number(s.slice(5, 7)) + '月' + Number(s.slice(8, 10)) + '日' : '不限';
  }
  function triggerHTML(tp, label, value, icon, empty) {
    return '<button class="cal-trigger' + (empty ? ' empty' : '') + '" data-tp="' + tp + '">' +
      '<span class="ct-ico">' + icon + '</span>' +
      '<span class="ct-main"><span class="ct-label">' + label + '</span>' +
      '<span class="ct-value">' + esc(value) + '</span></span>' +
      '<span class="chev">›</span></button>';
  }
  function extraHTML(f) {
    var nowY = String(new Date().getFullYear()), nowM = U.monthStr();
    if (f.range === 'monthpick') {
      return '<div class="time-extra"><div class="te-title">选择统计月份</div>' +
        triggerHTML('month', '统计月份', monthBig(f.month), '🗓️', false) +
        '<div class="cal-pager">' +
        '<button data-tp="mprev">‹ 上月</button>' +
        '<button data-tp="mnow" class="' + ((f.month || nowM) === nowM ? 'on' : '') + '">本月</button>' +
        '<button data-tp="mnext">下月 ›</button></div></div>';
    }
    if (f.range === 'yearpick') {
      return '<div class="time-extra"><div class="te-title">选择统计年份</div>' +
        triggerHTML('year', '统计年份', (f.year || nowY) + ' 年', '📆', false) +
        '<div class="cal-pager">' +
        '<button data-tp="yprev">‹ 上一年</button>' +
        '<button data-tp="ynow" class="' + ((f.year || nowY) === nowY ? 'on' : '') + '">今年</button>' +
        '<button data-tp="ynext">下一年 ›</button></div></div>';
    }
    if (f.range === 'custom') {
      return '<div class="time-extra"><div class="te-title">自定义日期范围</div>' +
        '<div class="cal-stack">' +
        triggerHTML('range', '开始日期', f.from ? isoCN(f.from) : '不限', '📅', !f.from) +
        triggerHTML('range', '结束日期', f.to ? isoCN(f.to) : '不限', '🏁', !f.to) +
        '</div>' +
        '<div class="cal-pager">' +
        '<button data-tp="q7">近7天</button><button data-tp="qmonth">本月</button>' +
        '<button data-tp="qlastm">上月</button><button data-tp="clear">清除</button></div></div>';
    }
    return '';
  }
  /* 覆盖式绑定，避免重复渲染导致事件累积 */
  function bindFilterControls(root, getF, refresh) {
    root.onclick = function (e) {
      var f = getF();
      var v = e.target.closest('button[data-v]');
      if (v) {
        var dim = v.closest('[data-dim]');
        var key = dim ? dim.getAttribute('data-dim') : '';
        if (key === 'type') {
          f.type = v.getAttribute('data-v');
          /* 切换收支后，之前选中的另一类标签会完全没有数据，直接回到全部标签 */
          if (f.tagId && f.tagId !== 'all' && f.type !== 'all') {
            var tg = Model.tag(f.tagId);
            if (tg && tg.type !== f.type) f.tagId = 'all';
          }
        }
        else if (key === 'range') f.range = v.getAttribute('data-v');
        else return;
        refresh(); return;
      }
      var m = e.target.closest('button[data-m]');
      if (m) { f.memberId = m.getAttribute('data-m'); refresh(); return; }
      /* 标签维度（仅成员统计页使用）：点入口打开底部选择面板 */
      var tagPick = e.target.closest('[data-tagpick]');
      if (tagPick) { openTagPicker(f, refresh); return; }
      var tp = e.target.closest('[data-tp]');
      if (!tp) return;
      var act = tp.getAttribute('data-tp'), now = new Date(), dots = recordDots();

      if (act === 'mprev' || act === 'mnext' || act === 'mnow') {
        if (act === 'mnow') f.month = U.monthStr();
        else {
          var d = new Date((f.month || U.monthStr()) + '-01T00:00:00');
          f.month = U.monthStr(U.shiftMonth(d, act === 'mprev' ? -1 : 1));
        }
        refresh(); return;
      }
      if (act === 'yprev' || act === 'ynext' || act === 'ynow') {
        f.year = act === 'ynow' ? String(now.getFullYear())
          : String(Number(f.year || now.getFullYear()) + (act === 'yprev' ? -1 : 1));
        refresh(); return;
      }
      if (act === 'month') {
        Cal.pickMonth({ value: f.month || U.monthStr(), dots: dots, title: '选择统计月份',
          onDone: function (val) { f.month = val; refresh(); } });
        return;
      }
      if (act === 'year') {
        Cal.pickYear({ value: f.year || String(now.getFullYear()), title: '选择统计年份',
          onDone: function (val) { f.year = val; refresh(); } });
        return;
      }
      if (act === 'range') {
        Cal.pickRange({ from: f.from || '', to: f.to || '', dots: dots,
          onDone: function (val) { f.from = val.from; f.to = val.to; refresh(); } });
        return;
      }
      if (act === 'clear') { f.from = ''; f.to = ''; refresh(); return; }
      if (act === 'q7' || act === 'qmonth' || act === 'qlastm') {
        if (act === 'q7') {
          f.from = U.dateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6));
          f.to = U.dateStr(now);
        } else {
          var d1 = new Date(now.getFullYear(), now.getMonth() + (act === 'qmonth' ? 0 : -1), 1);
          var d2 = new Date(d1.getFullYear(), d1.getMonth() + 1, 0);
          f.from = U.dateStr(d1); f.to = U.dateStr(d2);
        }
        refresh(); return;
      }
    };
  }

  /* ================= 首页 · 统计 ================= */
  /* 三段条件统一为「可点击胶囊」：视觉完全一致，语义色只由左侧小圆点表达。
     避免「第一块蓝色像能点、后两块灰色像禁用」的歧义 —— 三块都能点，且都能定位到对应抽屉分组。 */
  function filterSumHTML() {
    var f = state.filter;
    var mName = f.memberId === 'all' ? '全家' : memberName(f.memberId);
    var dot = f.type === 'income' ? 'var(--green)' : f.type === 'expense' ? 'var(--red)' : 'var(--blue)';
    function chip(dim, label, color) {
      return '<button type="button" class="fs-chip" data-dim="' + dim + '">' +
        (color ? '<i class="fs-dot" style="background:' + color + '"></i>' : '') +
        '<span>' + esc(label) + '</span><span class="fs-caret">⌄</span></button>';
    }
    return chip('type', U.typeText(f.type), dot) +
      chip('range', U.rangeText(f)) + chip('member', mName);
  }
  function badgeHTML() {
    var f = state.filter, n = 0;
    if (f.type !== 'all') n++;
    if (f.range !== 'quarter') n++;
    if (f.memberId !== 'all') n++;
    var b = $('filterBadge');
    b.textContent = n; b.classList.toggle('hide', n === 0);
  }
  function rowHTML(r) {
    var t = tagOf(r.tagId);
    var sub = [memberName(r.memberId), U.dateCN(r.date)].concat(r.note ? [r.note] : []).join(' · ');
    /* 内部转账成对账目不计入收支统计：金额用中性色，并挂「不计入」徽标 */
    var nc = !!r.transferGroupId;
    return '<div class="list-row" data-id="' + r.id + '">' +
      '<div class="icon-badge" style="background:' + tint(t.color) + '">' + esc(t.icon) + '</div>' +
      '<div class="row-main"><div class="row-title">' + esc(t.name) + '</div>' +
      '<div class="row-sub">' + esc(sub) + '</div></div>' +
      '<div style="text-align:right">' +
      '<div class="row-amount ' + (nc ? 'amt-flat' : r.type === 'income' ? 'amt-in' : 'amt-out') + '">' +
      (r.type === 'income' ? '+' : '-') + U.money(r.amount) + '</div>' +
      (nc ? '<span class="row-nc">不计入</span>' : '') +
      '</div>' +
      '<span class="chev">›</span></div>';
  }

  /* 当前家庭是全局状态：统计页与记一笔页右上角标签、账户页卡片与列表同源 */
  function renderFamilyChips() {
    var name = family ? family.name : '未加入家庭';
    ['familyChip', 'addFamilyChip'].forEach(function (id) { if ($(id)) $(id).textContent = name; });
  }
  function renderHome() {
    renderFamilyChips();
    $('filterSum').innerHTML = filterSumHTML();
    badgeHTML();
    if (!family) {
      $('homeSub').textContent = '请先创建或加入一个家庭';
      $('donutCard').innerHTML = '<div class="empty"><div class="e-icon">🏠</div><p>还没有家庭账本</p></div>' +
        '<button class="btn btn-primary btn-block" id="goCreate">创建 / 加入家庭</button>';
      $('goCreate').onclick = function () { switchView('me'); openCreateFamily(); };
      $('detailList').innerHTML = '<div class="empty"><p>暂无账目</p></div>';
      $('rankCard').innerHTML = '<div class="empty"><p>暂无数据</p></div>';
      $('memSummary').innerHTML = '<div class="empty"><p>暂无数据</p></div>';
      $('detailCount').textContent = '(0)';
      $('viewAll').classList.add('hide');
      return;
    }
    var target = family.id, filter = state.filter, token = newer('home');
    /* 每个区块各取各的接口：KPI、收支构成、排行榜、成员汇总；明细只取最新 5 笔 */
    var rankType = filter.type === 'income' ? 'income' : 'expense';
    Promise.all([
      Store.summary(target, filter),
      Store.composition(target, filter),
      Store.rank(target, filter, rankType, 6),
      Store.members(target, filter)
    ]).then(function (res) {
      if (fid() !== target || !isCurrent('home', token)) return;
      paintHomeStats({
        summary: res[0],
        expense: res[1].expense,
        income: res[1].income,
        rank: res[2],
        members: res[3]
      });
    }).catch(function (err) { UI.toast((err && err.message) || '统计加载失败'); });

    Store.page(target, filter, 1, 5).then(function (pg) {
      if (fid() !== target || !isCurrent('home', token)) return;
      $('detailCount').textContent = '(' + pg.total + ')';
      $('viewAll').classList.toggle('hide', !pg.total);
      $('detailList').innerHTML = pg.items.length
        ? pg.items.map(rowHTML).join('')
        : '<div class="empty"><div class="e-icon">🧾</div><p>当前筛选下还没有账目</p></div>';
    }).catch(function () {});
  }

  /* 首页统计区：KPI + 环形图 + 排行榜 + 成员汇总 */
  function paintHomeStats(st) {
    var sm = st.summary;
    $('homeSub').textContent = '共 ' + sm.count + ' 笔 · ' + U.rangeText(state.filter);

    var segs, centerK, centerV, legend;
    if (state.filter.type === 'all') {
      segs = [
        { value: sm.income, color: '#34C759', label: '收入' },
        { value: sm.expense, color: '#FF3B30', label: '支出' }
      ];
      centerK = '净结余'; centerV = U.money(sm.net);
      legend = segs.map(function (s) {
        return '<span class="legend-item"><i style="background:' + s.color + '"></i>' + s.label + ' ' + U.money(s.value) + '</span>';
      }).join('');
    } else {
      var list = state.filter.type === 'income' ? st.income : st.expense;
      var top = list.slice(0, 6), rest = list.slice(6);
      segs = top.map(function (t) { return { value: t.value, color: t.color, label: t.name }; });
      if (rest.length) segs.push({ value: rest.reduce(function (s, x) { return s + x.value; }, 0), color: '#C7C7CC', label: '其他' });
      centerK = state.filter.type === 'income' ? '总收入' : '总支出';
      centerV = U.money(state.filter.type === 'income' ? sm.income : sm.expense);
      legend = segs.map(function (s) {
        return '<span class="legend-item"><i style="background:' + s.color + '"></i>' + esc(s.label) + '</span>';
      }).join('');
    }
    if (!sm.income && !sm.expense) segs = [];
    var center = '<div class="donut-center-k">' + centerK + '</div>' +
      '<div class="donut-center-v" style="color:' + (sm.net < 0 ? 'var(--red)' : 'var(--text)') + '">' + centerV + '</div>' +
      '<div class="donut-center-s">共 ' + sm.count + ' 笔</div>';
    $('donutCard').innerHTML =
      '<div class="card-head"><h3 class="card-title">收支构成</h3><span class="card-sub">' + esc(U.rangeText(state.filter)) + ' · ' + U.typeText(state.filter.type) + '</span></div>' +
      UI.donut(segs, center, { size: 186, stroke: 20 }) +
      '<div class="stat-two">' +
        '<div class="stat-cell"><span class="sc-dot" style="background:var(--green)"></span><div><div class="sc-k">总收入</div><div class="sc-v" style="color:var(--green)">' + U.money(sm.income) + '</div></div></div>' +
        '<div class="stat-cell"><span class="sc-dot" style="background:var(--red)"></span><div><div class="sc-k">总支出</div><div class="sc-v" style="color:var(--red)">' + U.money(sm.expense) + '</div></div></div>' +
      '</div>' + '<div class="legend">' + legend + '</div>' +
      '<div class="donut-more">完整统计详情 ›</div>';

    var rankType = state.filter.type === 'income' ? 'income' : 'expense';
    $('rankTitle').textContent = (rankType === 'income' ? '收入' : '支出') + '排行榜';
    $('rankCard').innerHTML = UI.rankHTML(st.rank, { limit: 6 });

    renderMemSummary(st.members);
  }

  /* 楼层 5：按家庭成员汇总（跟随首页筛选，点卡片直达该成员详情） */
  function renderMemSummary(members) {
    var list = members.filter(function (x) { return x.count > 0; });
    $('memMore').classList.toggle('hide', !list.length);
    if (!list.length) {
      $('memSummary').innerHTML = '<div class="empty"><p>当前筛选下还没有成员的账目</p></div>';
      return;
    }
    var rankType = state.filter.type === 'income' ? 'income' : 'expense';
    list.sort(function (a, b) {
      return (state.filter.type === 'all' ? b.expense - a.expense : b[rankType] - a[rankType]);
    });
    $('memSummary').innerHTML = '<div class="mem-grid">' + list.map(function (x) {
      var main = rankType === 'income' ? x.income : x.expense;
      return '<button class="mem-cell" data-memopen="' + x.member.id + '">' +
        '<div class="mc-h"><span class="mc-av">' + esc(x.member.name.slice(0, 1)) + '</span>' +
        '<span class="mc-name">' + esc(x.member.name) + '</span></div>' +
        '<div class="mc-v ' + (rankType === 'income' ? 'amt-in' : 'amt-out') + '">' + U.money(main) + '</div>' +
        '<div class="mc-sub"><span>' + x.count + ' 笔</span><span class="mc-net">结余 ' + U.money(x.net) + '</span></div></button>';
    }).join('') + '</div>';
  }

  /* ---------- 账目详情弹层 ----------
     先查列表捎带来的缓存，没有就单独问服务端（GET /records/{id}），
     保证弹层展示的永远是服务端的最新值。 */
  function openDetail(id, back) {
    var r = Model.record(id);
    if (r) { paintDetailSheet(r, back); return; }
    Store.record(id).then(function (fresh) {
      if (fid() && fresh.familyId === fid()) paintDetailSheet(fresh, back);
    }).catch(function (err) { UI.toast((err && err.message) || '加载失败'); });
  }
  function paintDetailSheet(r, back) {
    var t = tagOf(r.tagId);
    /* 内部转账成对账目：金额中性色 + 明确告知不计入收支统计 */
    var nc = !!r.transferGroupId;
    var html = '<div class="detail-hero">' +
      '<div class="detail-amt ' + (nc ? 'amt-flat' : r.type === 'income' ? 'amt-in' : 'amt-out') + '">' +
      (r.type === 'income' ? '+' : '-') + U.money(r.amount) + '</div>' +
      '<div class="detail-tag">' + esc(t.icon) + ' ' + esc(t.name) + ' · ' + (r.type === 'income' ? '收入' : '支出') +
      (nc ? ' · <b>不计入收支统计</b>' : '') + '</div>' +
      (nc ? '<div class="tiny muted" style="margin-top:6px">内部转账，家庭内部资金挪动，不计入收入与支出</div>' : '') + '</div>' +
      '<div class="detail-grid">' +
        '<div class="detail-cell"><div class="k">家庭成员</div><div class="v">' + esc(memberName(r.memberId)) + '</div></div>' +
        '<div class="detail-cell"><div class="k">记账日期</div><div class="v">' + esc(r.date) + '</div></div>' +
        '<div class="detail-cell"><div class="k">所属家庭</div><div class="v">' + esc(family ? family.name : '—') + '</div></div>' +
        '<div class="detail-cell"><div class="k">账目编号</div><div class="v">' + esc(r.id.slice(-8)) + '</div></div>' +
      '</div>' +
      (r.note ? '<div class="detail-note">' + esc(r.note) + '</div>' : '') +
      ((r.images && r.images.length) ? '<div class="detail-imgs">' + r.images.map(function (src) {
        return '<img src="' + esc(src) + '" alt="凭证" data-viewimg="' + esc(src) + '">';
      }).join('') + '</div>' : '') +
      '<div style="display:flex;gap:8px"><button class="btn btn-block" data-act="close">关闭</button>' +
      (me && me.id && r.memberId === me.id
        ? '<button class="btn btn-block btn-primary" data-act="edit">编辑</button>' +
          '<button class="btn btn-block btn-danger" data-act="del">删除</button>'
        : '') +
      '</div>' +
      (me && me.id && r.memberId === me.id ? '' :
        '<div class="tiny muted" style="text-align:center;margin-top:10px">由 ' + esc(memberName(r.memberId)) +
        ' 记录，仅本人可编辑或删除</div>');
    UI.sheet(html, function (el) {
      el.querySelector('[data-act=close]').onclick = function () {
        closeOverlays();
        if (back) setTimeout(back, 250);
      };
      var editBtn = el.querySelector('[data-act=edit]');
      if (editBtn) editBtn.onclick = function () { openEditForm(r, back); };
      var delBtn = el.querySelector('[data-act=del]');
      if (delBtn) delBtn.onclick = function () {
        closeOverlays();
        UI.confirm('删除账目', '删除后无法恢复，确定删除这笔 ' + U.money(r.amount) + ' 的记录吗？', function () {
          Model.removeRecord(r.id).then(function (res) {
            if (!res.ok) { UI.toast(res.msg); return; }
            UI.toast('已删除'); renderHome(); refreshDots();
            if ($('detailView').classList.contains('show')) renderDetail();
            if ($('memView').classList.contains('show')) renderMem();
            if (back) setTimeout(back, 250);
          });
        });
      };
      el.querySelectorAll('[data-viewimg]').forEach(function (img) {
        img.onclick = function () {
          UI.sheet('<div style="text-align:center"><img src="' + img.src + '" style="width:100%;border-radius:14px"></div>' +
            '<button class="btn btn-block" style="margin-top:14px" id="closeBig">关闭</button>', function (x) {
              x.querySelector('#closeBig').onclick = closeOverlays;
            });
        };
      });
    });
  }

  /* ---------- 编辑账目 ----------
     与「记一笔」同一套控件：类型决定标签池，改类型后重选标签。
     保存后走 PATCH，成功即刷新所有受影响视图与日历圆点。 */
  function openEditForm(r, back) {
    if (!family) { UI.toast('请先创建或加入家庭'); return; }
    var ed = {
      type: r.type === 'income' ? 'income' : 'expense',
      tagId: r.tagId, memberId: r.memberId,
      date: r.date, note: r.note || '',
      images: (r.images || []).slice()
    };
    UI.sheet(
      '<div class="sheet-sec-title">编辑账目</div>' +
      '<div class="seg" id="edType"><button data-t="expense"' + (ed.type === 'expense' ? ' class="on"' : '') + '>支出</button>' +
      '<button data-t="income"' + (ed.type === 'income' ? ' class="on"' : '') + '>收入</button></div>' +
      '<div class="field" style="margin-top:16px"><div class="field-label">金额</div>' +
      '<div class="money-row"><span class="money-cur">¥</span><input class="input-money mono-num" id="edAmount" type="text" inputmode="decimal" placeholder="0.00" autocomplete="off"></div></div>' +
      '<div class="field" style="margin-top:10px"><div class="field-label">标签</div><div class="tag-grid" id="edTagGrid"></div></div>' +
      '<div class="field" style="margin-top:10px"><label class="field-label">日期</label><input type="hidden" id="edDate">' +
      '<button type="button" class="cal-trigger" id="edDateBtn"></button></div>' +
      '<div class="field" style="margin-top:10px"><label class="field-label">备注</label>' +
      '<textarea class="textarea" id="edNote" maxlength="200" placeholder="写点什么，方便以后想起来…"></textarea></div>' +
      '<div class="field" style="margin-top:10px"><label class="field-label">图片凭证（可选，最多 3 张）</label>' +
      '<div class="img-grid" id="edImgGrid"></div>' +
      '<input type="file" id="edImgInput" accept="image/*" multiple style="display:none"></div>' +
      '<button class="btn btn-primary btn-block btn-lg" id="edSave" style="margin-top:14px">保存修改</button>' +
      '<button class="btn btn-block" style="margin-top:8px" id="edCancel">取消</button>',
      function () {
        $('edAmount').value = String(r.amount);
        $('edNote').value = ed.note;

        function drawTags() {
          var tags = Model.tags(family.id, ed.type);
          if (!tags.some(function (t) { return t.id === ed.tagId; })) ed.tagId = tags.length ? tags[0].id : null;
          $('edTagGrid').innerHTML = tags.map(function (t) {
            return '<button class="tag-item ' + (ed.tagId === t.id ? 'on' : '') + '" data-edtag="' + t.id + '">' +
              '<span class="ti" style="background:' + tint(t.color, '28') + '">' + esc(t.icon) + '</span>' +
              '<span class="tn">' + esc(t.name) + '</span></button>';
          }).join('') || '<div class="tiny muted" style="grid-column:1/-1">该类型下还没有标签，请到「账户 → 标签管理」添加</div>';
        }
        function drawDateBtn() {
          var today = U.dateStr();
          $('edDateBtn').innerHTML =
            '<span class="ct-ico">📅</span>' +
            '<span class="ct-main"><span class="ct-label">记账日期</span>' +
            '<span class="ct-value">' + esc(isoCN(ed.date)) + '</span></span>' +
            (ed.date === today ? '<span class="ct-tag">今天</span>' : '') +
            '<span class="chev">›</span>';
        }
        function drawImgs() {
          var html = ed.images.slice(0, 3).map(function (src, i) {
            return '<div class="img-thumb"><img src="' + esc(src) + '" alt="凭证"><span class="del" data-edrm="' + i + '">×</span></div>';
          }).join('');
          if (ed.images.length < 3) html += '<button class="img-add" id="edAddImg">＋<small>上传</small></button>';
          $('edImgGrid').innerHTML = html;
          var add = $('edAddImg');
          if (add) add.onclick = function () { $('edImgInput').click(); };
          $('edImgGrid').querySelectorAll('[data-edrm]').forEach(function (b) {
            b.onclick = function () { ed.images.splice(Number(b.getAttribute('data-edrm')), 1); drawImgs(); };
          });
        }
        drawTags(); drawDateBtn(); drawImgs();

        $('edType').querySelectorAll('button').forEach(function (b) {
          b.onclick = function () {
            ed.type = b.getAttribute('data-t');
            $('edType').querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
            drawTags();   /* 换类型后标签池随之切换，重新选中 */
          };
        });
        $('edTagGrid').addEventListener('click', function (e) {
          var btn = e.target.closest('[data-edtag]'); if (!btn) return;
          ed.tagId = btn.getAttribute('data-edtag'); drawTags();
        });
        $('edDateBtn').onclick = function () {
          Cal.pickDay({ value: ed.date, dots: recordDots(), title: '选择记账日期',
            onDone: function (v) { ed.date = v; drawDateBtn(); } });
        };
        $('edImgInput').addEventListener('change', function () {
          var files = Array.prototype.slice.call(this.files || []), room = 3 - ed.images.length;
          files.slice(0, room).forEach(function (f) {
            UI.readImage(f, function (src) { if (src) { ed.images.push(src); drawImgs(); } });
          });
          this.value = '';
        });
        $('edCancel').onclick = closeOverlays;
        $('edSave').onclick = function () {
          var btn = this;
          if (btn.disabled) return;
          var v = $('edAmount').value.trim().replace(/,/g, ''), amount = Number(v);
          if (!v || isNaN(amount) || amount <= 0) { UI.toast('请输入有效金额'); return; }
          if (!ed.tagId) { UI.toast('请选择标签'); return; }
          btn.disabled = true;
          Model.updateRecord(r.id, {
            type: ed.type, tagId: ed.tagId, memberId: ed.memberId,
            amount: amount, date: ed.date,
            note: $('edNote').value.trim(), images: ed.images.slice()
          }).then(function (res) {
            btn.disabled = false;
            if (!res.ok) { UI.toast(res.msg); return; }
            closeOverlays();
            UI.toast('已保存修改');
            /* 编辑可能影响统计、明细、日历打点，全部重新向服务端取 */
            renderHome(); refreshDots();
            if ($('detailView').classList.contains('show') && state.dFilter) renderDetail();
            if ($('memView').classList.contains('show') && state.mFilter) renderMem();
            if (back) setTimeout(back, 250);
          });
        };
      });
  }

  var LIST_PAGE = 50;
  /* 全部明细：服务端分页，点「加载更多」续拉，不一次性灌进页面 */
  function openAllList() {
    if (!family) return;
    var target = fid(), filter = Object.assign({}, state.filter);
    var rows = [], pageNo = 1, totalPages = 1;

    UI.sheet('<div class="all-list-head"><h3>全部账目明细</h3><span class="card-sub" id="allCount">—</span></div>' +
      '<div class="sheet-scroll"><div class="list" id="allList"><div class="empty"><p>加载中…</p></div></div></div>' +
      '<button class="btn btn-block hide" style="margin-top:14px" id="allMore">加载更多</button>' +
      '<button class="btn btn-block" style="margin-top:10px" id="closeAll">关闭</button>',
      function (el) {
        var listEl = el.querySelector('#allList'), more = el.querySelector('#allMore');
        el.querySelector('#closeAll').onclick = closeOverlays;

        function load(no) {
          return Store.page(target, filter, no, LIST_PAGE).then(function (pg) {
            if (fid() !== target) return;
            rows = rows.concat(pg.items);
            pageNo = pg.page; totalPages = pg.totalPages;
            listEl.innerHTML = rows.length ? rows.map(rowHTML).join('') : '<div class="empty"><p>暂无账目</p></div>';
            el.querySelector('#allCount').textContent = '共 ' + pg.total + ' 笔';
            more.classList.toggle('hide', pageNo >= totalPages);
          });
        }
        more.onclick = function () {
          more.disabled = true;
          load(pageNo + 1).then(function () { more.disabled = false; },
            function (err) { more.disabled = false; UI.toast((err && err.message) || '加载失败'); });
        };
        load(1);
      });
  }

  /* ================= 统计详情（独立筛选） ================= */
  function openStatDetail() {
    if (!family) { UI.toast('请先创建或加入家庭'); return; }
    state.dFilter = Object.assign({}, state.filter);   /* 默认继承外层筛选 */
    $('detailView').classList.add('show');
    $('dvBody').scrollTop = 0;
    renderDetail();
  }
  function closeStatDetail() { $('detailView').classList.remove('show'); }

  function renderDFilter() {
    var f = state.dFilter;
    $('dFilterBox').innerHTML =
      '<h4>账目类型（独立于首页）</h4>' + typeSegHTML(f, 'dType') +
      '<h4>时间范围</h4>' + rangeSegHTML(f, 'dRange') +
      '<div id="dExtra">' + extraHTML(f) + '</div>' +
      '<h4>家庭成员</h4>' + memberChipsHTML(f, 'dMembers') +
      '<div class="dv-sum">📌 当前统计：' + esc(U.typeText(f.type)) + ' · ' + esc(U.rangeText(f)) +
      ' · ' + esc(f.memberId === 'all' ? '全家' : memberName(f.memberId)) + '</div>';
    bindFilterControls($('dFilterBox'), function () { return state.dFilter; }, renderDetail);
  }

  function renderDetail() {
    if (!state.dFilter) return;
    renderDFilter();
    var target = family.id, filter = Object.assign({}, state.dFilter), token = newer('detail');
    /* KPI / 收支构成 / 成员汇总各取各的接口 */
    Promise.all([
      Store.summary(target, filter),
      Store.composition(target, filter),
      Store.members(target, filter)
    ]).then(function (res) {
      if (fid() !== target || !isCurrent('detail', token)) return;
      paintDetail({
        summary: res[0],
        expense: res[1].expense,
        income: res[1].income,
        members: res[2]
      }, filter);
    }).catch(function (err) { UI.toast((err && err.message) || '统计加载失败'); });
  }

  function paintDetail(st, filter) {
    var sm = st.summary, out = st.expense, inn = st.income, memRows = st.members;

    var kpi = '<div class="dv-kpis">' +
      '<div class="dv-kpi"><div class="k">总收入</div><div class="v" style="color:var(--green)">' + U.money(sm.income) + '</div></div>' +
      '<div class="dv-kpi"><div class="k">总支出</div><div class="v" style="color:var(--red)">' + U.money(sm.expense) + '</div></div>' +
      '<div class="dv-kpi"><div class="k">净结余</div><div class="v" style="color:' + (sm.net < 0 ? 'var(--red)' : 'var(--text)') + '">' + U.money(sm.net) + '</div></div>' +
      '<div class="dv-kpi"><div class="k">账目笔数</div><div class="v">' + sm.count + ' <span style="font-size:11px;color:var(--text-3)">笔</span></div></div>' +
      '</div>';

    function composeBlock(title, list, color) {
      var total = list.reduce(function (s, x) { return s + x.value; }, 0);
      var segs = list.slice(0, 6).map(function (t) { return { value: t.value, color: t.color, label: t.name }; });
      if (list.length > 6) segs.push({ value: list.slice(6).reduce(function (s, x) { return s + x.value; }, 0), color: '#C7C7CC', label: '其他' });
      var center = '<div class="donut-center-k">' + title + '合计</div>' +
        '<div class="donut-center-v" style="color:' + color + ';font-size:19px">' + U.money(total) + '</div>' +
        '<div class="donut-center-s">' + list.length + ' 个标签</div>';
      return '<div class="dv-block"><div class="card-head"><h3 class="card-title">' + title + '</h3>' +
        '<span class="card-sub">' + esc(U.rangeText(filter)) + '</span></div>' +
        (list.length ? UI.donut(segs, center, { size: 168, stroke: 18 }) + '<div style="margin-top:12px">' + UI.rankHTML(list, { limit: 20 }) + '</div>'
          : '<div class="empty"><div class="e-icon">📊</div><p>当前筛选下暂无' + title + '数据</p></div>') + '</div>';
    }

    var memHTML = memRows.length ? memRows.map(function (x) {
      return '<div class="dv-mem" data-dvmem="' + x.member.id + '"><div class="av">' + esc(x.member.name.slice(0, 1)) + '</div>' +
        '<div class="mm"><div class="mn">' + esc(x.member.name) + (x.member.role === 'owner' ? '<span class="mini-pill">创建者</span>' : '') + '</div>' +
        '<div class="ms">' + x.count + ' 笔 · 支出 ' + U.money(x.expense) + '</div></div>' +
        '<div class="mv"><b style="color:' + (x.net < 0 ? 'var(--red)' : 'var(--green)') + '">' + U.money(x.net) + '</b><span>净额</span></div>' +
        '<span class="chev" style="font-size:15px;color:var(--text-3)">›</span></div>';
    }).join('') : '<div class="empty"><p>暂无成员</p></div>';

    $('dContent').innerHTML = kpi +
      composeBlock('支出构成', out, 'var(--red)') +
      composeBlock('收入构成', inn, 'var(--green)') +
      '<div class="dv-block"><div class="card-head"><h3 class="card-title">按家庭成员汇总</h3><span class="card-sub">共 ' + memRows.length + ' 人</span></div>' + memHTML + '</div>';
  }

  /* ================= 成员统计（成员 / 时间 / 类型 / 标签 独立筛选） ================= */

  function openMemView(memberId, base) {
    if (!family) { UI.toast('请先创建或加入家庭'); return; }
    state.mFilter = Object.assign({}, base || state.filter, { tagId: 'all' });
    state.mExpanded = {};
    if (memberId) state.mFilter.memberId = memberId;
    $('memView').classList.add('show');
    $('memBody').scrollTop = 0;
    renderMem();
  }
  function closeMemView() { $('memView').classList.remove('show'); }

  /* 标签筛选：面板里只留一个入口，点开再从底部按支出/收入分组选，避免 20 个标签撑高页面 */
  function tagPickHTML(f) {
    var cur = (f.tagId && f.tagId !== 'all') ? tagOf(f.tagId) : null;
    return '<button class="cal-trigger tag-pick" data-tagpick="1">' +
      '<span class="ct-ico">🏷️</span>' +
      '<span class="ct-main"><span class="ct-label">标签</span>' +
      '<span class="ct-value">' + (cur ? esc(cur.icon + ' ' + cur.name) : '全部标签') + '</span></span>' +
      '<span class="chev">›</span></button>';
  }
  function openTagPicker(f, refresh) {
    function group(type, label) {
      var tags = Model.tags(family.id, type);
      if (!tags.length) return '';
      return '<div class="tp-group"><div class="tp-label">' + label + '</div><div class="chips">' +
        tags.map(function (t) {
          return '<button class="chip chip-mini ' + (f.tagId === t.id ? 'on' : '') + '" data-pick="' + t.id + '">' +
            esc(t.icon) + ' ' + esc(t.name) + '</button>';
        }).join('') + '</div></div>';
    }
    UI.sheet('<div class="sheet-sec-title">按标签筛选</div>' +
      '<div class="chips"><button class="chip ' + ((!f.tagId || f.tagId === 'all') ? 'on' : '') + '" data-pick="all">全部标签</button></div>' +
      (f.type !== 'income' ? group('expense', '支出') : '') +
      (f.type !== 'expense' ? group('income', '收入') : '') +
      '<button class="btn btn-block" style="margin-top:18px" id="tpCancel">取消</button>',
      function (el) {
        el.querySelector('#tpCancel').onclick = closeOverlays;
        el.querySelectorAll('[data-pick]').forEach(function (btn) {
          btn.onclick = function () {
            f.tagId = btn.getAttribute('data-pick');
            closeOverlays();
            refresh();
          };
        });
      });
  }

  function renderMFilter() {
    var f = state.mFilter;
    $('mFilterBox').innerHTML =
      '<h4>账目类型</h4>' + typeSegHTML(f, 'mType') +
      '<h4>时间范围</h4>' + rangeSegHTML(f, 'mRange') +
      '<div id="mExtra">' + extraHTML(f) + '</div>' +
      '<h4>家庭成员</h4>' + memberChipsHTML(f, 'mMembers') +
      '<h4>标签</h4>' + tagPickHTML(f) +
      '<div class="dv-sum">' + esc(U.typeText(f.type)) + ' · ' + esc(U.rangeText(f)) + ' · ' +
        esc(f.memberId === 'all' ? '全家' : memberName(f.memberId)) + '</div>';
    bindFilterControls($('mFilterBox'), function () { return state.mFilter; }, renderMem);
  }

  function renderMem() {
    if (!state.mFilter) return;
    renderMFilter();
    var target = family.id, f = Object.assign({}, state.mFilter), token = newer('mem');
    Promise.all([
      Store.summary(target, f),
      Store.members(target, f),
      Store.memberTags(target, f)
    ]).then(function (res) {
      if (fid() !== target || !isCurrent('mem', token)) return;
      paintMem({ summary: res[0], members: res[1] }, res[2], f);
    }).catch(function (err) { UI.toast((err && err.message) || '统计加载失败'); });
  }

  function paintMem(st, tagRows, f) {
    var sm = st.summary;

    var kpi = '<div class="dv-kpis">' +
      '<div class="dv-kpi"><div class="k">总收入</div><div class="v" style="color:var(--green)">' + U.money(sm.income) + '</div></div>' +
      '<div class="dv-kpi"><div class="k">总支出</div><div class="v" style="color:var(--red)">' + U.money(sm.expense) + '</div></div>' +
      '<div class="dv-kpi"><div class="k">净结余</div><div class="v" style="color:' + (sm.net < 0 ? 'var(--red)' : 'var(--text)') + '">' + U.money(sm.net) + '</div></div>' +
      '<div class="dv-kpi"><div class="k">账目笔数</div><div class="v">' + sm.count + ' <span style="font-size:11px;color:var(--text-3)">笔</span></div></div>' +
      '</div>';

    /* 服务端给的是 (成员, 标签) 行，按成员分组成卡片 */
    var tagsOf = {};
    tagRows.forEach(function (t) { (tagsOf[t.memberId] = tagsOf[t.memberId] || []).push(t); });

    var mems = st.members.filter(function (x) { return x.count > 0; });
    var rankType = f.type === 'income' ? 'income' : 'expense';
    mems.sort(function (a, b) {
      return (f.type === 'all' ? b.expense - a.expense : b[rankType] - a[rankType]);
    });

    var cards = mems.map(function (x) {
      var tags = (tagsOf[x.member.id] || []).slice().sort(function (a, b) { return b.value - a.value; });
      var expanded = !!state.mExpanded[x.member.id];
      var shown = expanded ? tags : tags.slice(0, 6);
      var rows = shown.map(function (t) {
        /* 一个标签只属于收入或支出其中一类，取有值的一边 */
        var isIn = t.income > 0 && t.expense === 0;
        var amt = isIn ? t.income : t.expense;
        return '<button class="mt-row" data-mt="' + x.member.id + '|' + t.tagId + '">' +
          '<span class="mt-ico" style="background:' + tint(t.color) + '">' + esc(t.icon) + '</span>' +
          '<span class="mt-name">' + esc(t.name) +
          (t.transfer ? '<span class="mini-pill" style="color:var(--text-3)">含转账</span>' : '') +
          '<i>' + t.count + ' 笔</i></span>' +
          '<span class="mt-amt ' + (isIn ? 'amt-in' : 'amt-out') + '">' + (isIn ? '+' : '-') + U.money(amt) + '</span>' +
          '<span class="chev">›</span></button>';
      }).join('');
      if (tags.length > 6 && !expanded) {
        rows += '<button class="mt-more" data-mexp="' + x.member.id + '">展开其余 ' + (tags.length - 6) + ' 项</button>';
      }
      return '<div class="mt-card">' +
        '<div class="mt-head" data-mtall="' + x.member.id + '">' +
          '<span class="mt-av">' + esc(x.member.name.slice(0, 1)) + '</span>' +
          '<span class="mt-mm"><span class="mt-mn">' + esc(x.member.name) +
            (x.member.role === 'owner' ? '<span class="mini-pill">创建者</span>' : '') + '</span>' +
          '<span class="mt-ms"><i>' + x.count + ' 笔</i><span class="ms-d"> · 收入 ' + U.money(x.income) + ' · 支出 ' + U.money(x.expense) + '</span></span></span>' +
          '<span class="mt-net"><b style="color:' + (x.net < 0 ? 'var(--red)' : 'var(--green)') + '">' + U.money(x.net) + '</b><span>结余</span></span>' +
          '<span class="chev mt-chev">›</span>' +
        '</div>' +
        '<div class="mt-rows">' + rows + '</div></div>';
    }).join('');

    $('mContent').innerHTML = kpi + (mems.length ? cards :
      '<div class="dv-block"><div class="empty"><div class="e-icon">🧾</div><p>当前筛选下还没有账目</p></div></div>');
  }

  /* 某个成员 + 某个标签（all = 全部）的账目明细 */
  function openMemRecords(memberId, tagId) {
    if (!state.mFilter) return;
    var target = fid();
    var f = Object.assign({}, state.mFilter, { memberId: memberId, tagId: tagId });
    var tg = (!tagId || tagId === 'all') ? null : tagOf(tagId);
    var title = (memberId === 'all' ? '全家' : memberName(memberId)) + (tg ? ' · ' + tg.name : ' · 全部标签');
    var back = function () { openMemRecords(memberId, tagId); };
    var rows = [], pageNo = 1, totalPages = 1, totalCount = 0, net = 0;

    UI.sheet('<div class="all-list-head"><h3>' + esc(title) + '</h3>' +
      '<span class="card-sub" id="memListSum">—</span></div>' +
      '<div class="sheet-scroll" id="memListScroll"><div class="list" id="memListBox"><div class="empty"><p>加载中…</p></div></div></div>' +
      '<button class="btn btn-block hide" style="margin-top:14px" id="memMore">加载更多</button>' +
      '<button class="btn btn-block" style="margin-top:10px" id="closeMemList">关闭</button>',
      function (el) {
        var box = el.querySelector('#memListBox'), more = el.querySelector('#memMore');
        el.querySelector('#closeMemList').onclick = closeOverlays;
        /* 行点击在这里处理：关闭账目详情后回到这份列表 */
        el.querySelector('#memListScroll').addEventListener('click', function (ev) {
          var row = ev.target.closest('.list-row[data-id]');
          if (!row) return;
          ev.stopPropagation();
          openDetail(row.getAttribute('data-id'), back);
        });

        function load(no) {
          return Store.page(target, f, no, LIST_PAGE).then(function (pg) {
            if (fid() !== target) return;
            rows = rows.concat(pg.items);
            pageNo = pg.page; totalPages = pg.totalPages; totalCount = pg.total;
            pg.items.forEach(function (r) { net += (r.type === 'income' ? r.amount : -r.amount); });
            box.innerHTML = rows.length ? rows.map(rowHTML).join('') : '<div class="empty"><p>暂无账目</p></div>';
            el.querySelector('#memListSum').textContent = '共 ' + totalCount + ' 笔 · 结余 ' + U.money(net);
            more.classList.toggle('hide', pageNo >= totalPages);
          });
        }
        more.onclick = function () {
          more.disabled = true;
          load(pageNo + 1).then(function () { more.disabled = false; },
            function (err) { more.disabled = false; UI.toast((err && err.message) || '加载失败'); });
        };
        load(1);
      });
  }

  /* ================= 筛选抽屉 ================= */
  function syncDrawerUI() {
    ['fType', 'fRange'].forEach(function (gid) {
      var key = gid === 'fType' ? 'type' : 'range';
      $(gid).querySelectorAll('button[data-v]').forEach(function (b) {
        b.classList.toggle('on', b.getAttribute('data-v') === state.draft[key]);
      });
    });
    $('fMembers').innerHTML = memberButtonsHTML(state.draft);
    $('fExtra').innerHTML = extraHTML(state.draft);
  }
  /* 点顶部条件胶囊 → 打开抽屉并滚到 / 高亮对应分组，用户立刻知道去哪儿改 */
  var focusTimer = null;
  function focusDrawerSec(dim) {
    var sec = drawer.querySelector('[data-sec="' + dim + '"]');
    if (!sec) return;
    var body = drawer.querySelector('.drawer-body');
    drawer.querySelectorAll('.drawer-sec').forEach(function (x) { x.classList.remove('focus-sec'); });
    sec.classList.add('focus-sec');
    /* 抽屉刚展开时布局/过渡未稳定，scrollTop 会被 clamp 回 0，故布局稳定后补设一次 */
    if (body) {
      var top = Math.max(0, sec.offsetTop - body.offsetTop - 12);
      body.scrollTop = top;
      setTimeout(function () { body.scrollTop = top; }, 90);
    }
    clearTimeout(focusTimer);
    focusTimer = setTimeout(function () { sec.classList.remove('focus-sec'); }, 2200);
  }
  function openDrawer(dim) {
    state.draft = Object.assign({}, state.filter);
    syncDrawerUI();
    bindFilterControls($('drawer'), function () { return state.draft; }, syncDrawerUI);
    mask.classList.add('show'); drawer.classList.add('show');
    if (typeof dim === 'string') focusDrawerSec(dim);
  }

  /* ================= 记一笔 ================= */
  function renderTags() {
    var isTransfer = state.add.type === 'transfer';
    $('transferCard').classList.toggle('hide', !isTransfer);
    $('tagCard').classList.toggle('hide', isTransfer);
    if (isTransfer) { renderTransferMembers(); return; }
    var tags = family ? Model.tags(family.id, state.add.type) : [];
    $('tagHint').textContent = state.add.type === 'income' ? '收入' : '支出';
    $('addSub').textContent = family ? '记入「' + family.name + '」· ' + (me ? me.name : '') : '请先创建或加入家庭';
    if (!state.add.tagId || !tags.some(function (t) { return t.id === state.add.tagId; })) {
      state.add.tagId = tags.length ? tags[0].id : null;
    }
    $('tagGrid').innerHTML = tags.map(function (t) {
      return '<button class="tag-item ' + (state.add.tagId === t.id ? 'on' : '') + '" data-tag="' + t.id + '">' +
        '<span class="ti" style="background:' + tint(t.color, '28') + '">' + esc(t.icon) + '</span>' +
        '<span class="tn">' + esc(t.name) + '</span></button>';
    }).join('') || '<div class="tiny muted" style="grid-column:1/-1">该家庭还没有标签，请到「账户 → 标签管理」添加</div>';
  }
  /* 转账人选择：家庭内除自己以外的成员 */
  function renderTransferMembers() {
    var others = members().filter(function (m) { return me && m.id !== me.id; });
    if (!state.add.toMemberId || !others.some(function (m) { return m.id === state.add.toMemberId; })) {
      state.add.toMemberId = others.length ? others[0].id : null;
    }
    $('transferMembers').innerHTML = others.map(function (m) {
      return '<button class="chip ' + (state.add.toMemberId === m.id ? 'on' : '') + '" data-to="' + m.id + '">' + esc(m.name) + '</button>';
    }).join('') || '<span class="tiny muted">家庭里还没有其他成员，先邀请一位吧</span>';
  }
  function renderImages() {
    var html = state.add.images.map(function (src, i) {
      return '<div class="img-thumb"><img src="' + esc(src) + '" alt="凭证"><span class="del" data-rm="' + i + '">×</span></div>';
    }).join('');
    if (state.add.images.length < 3) html += '<button class="img-add" id="addImg">＋<small>上传</small></button>';
    $('imgGrid').innerHTML = html;
    var add = $('addImg'); if (add) add.onclick = function () { $('imgInput').click(); };
    $('imgGrid').querySelectorAll('[data-rm]').forEach(function (b) {
      b.onclick = function () { state.add.images.splice(Number(b.getAttribute('data-rm')), 1); renderImages(); };
    });
  }
  function renderRecDateBtn() {
    var v = $('recDate').value || U.dateStr(), today = U.dateStr();
    $('recDateBtn').innerHTML =
      '<span class="ct-ico">📅</span>' +
      '<span class="ct-main"><span class="ct-label">记账日期</span>' +
      '<span class="ct-value">' + esc(isoCN(v)) + '</span></span>' +
      (v === today ? '<span class="ct-tag">今天</span>' : '') +
      '<span class="chev">›</span>';
  }
  function setRecDate(v) { $('recDate').value = v || U.dateStr(); renderRecDateBtn(); }
  function resetAddForm() {
    $('amount').value = ''; $('recNote').value = ''; setRecDate(U.dateStr());
    state.add.images = []; state.add.tagId = null; state.add.toMemberId = null;
    renderTags(); renderImages();
  }
  var saving = false;
  function saveRecord() {
    if (!family || !me) { UI.toast('请先创建或加入家庭'); return; }
    var v = $('amount').value.trim().replace(/,/g, ''), amount = Number(v);
    if (!v || isNaN(amount) || amount <= 0) { UI.toast('请输入有效金额'); $('amount').focus(); return; }
    if (state.add.type === 'transfer') {
      if (!state.add.toMemberId) { UI.toast('请选择转账人'); return; }
      if (saving) return;
      saving = true;
      $('saveBtn').disabled = true;
      Model.addTransfer({
        familyId: family.id, toMemberId: state.add.toMemberId,
        amount: amount, date: $('recDate').value || U.dateStr(),
        note: $('recNote').value.trim(), images: state.add.images.slice()
      }).then(function (res) {
        saving = false;
        $('saveBtn').disabled = false;
        if (!res.ok) { UI.toast(res.msg); return; }
        var toName = memberName(state.add.toMemberId);
        UI.toast('已转给 ' + toName + ' ' + U.money(amount) + '，两条账目已生成');
        resetAddForm(); switchView('home');
        refreshDots();   /* 日历圆点跟着更新 */
      });
      return;
    }
    if (!state.add.tagId) { UI.toast('请选择标签'); return; }
    saving = true;
    $('saveBtn').disabled = true;
    Model.addRecord({
      familyId: family.id, memberId: me.id, type: state.add.type, tagId: state.add.tagId,
      amount: amount, date: $('recDate').value || U.dateStr(),
      note: $('recNote').value.trim(), images: state.add.images.slice()
    }).then(function (res) {
      saving = false;
      $('saveBtn').disabled = false;
      if (!res.ok) { UI.toast(res.msg); return; }
      UI.toast('已记下 ' + U.money(amount));
      resetAddForm(); switchView('home');
      refreshDots();   /* 日历圆点跟着更新 */
    });
  }

  /* ================= 账户 ================= */
  function renderMe() {
    $('meAv').textContent = user.name.slice(0, 1);
    $('meName').textContent = user.name;
    $('meSub').textContent = '账号 ' + user.username;
    $('assetLabel').textContent = (family ? family.name : '家庭') + '净资产';
    if (family) {
      var target = family.id, token = newer('me');
      /* 净资产专用接口：全部时间口径，服务端固定计算，不受任何筛选影响 */
      Store.netWorth(target).then(function (s) {
        if (fid() !== target || !isCurrent('me', token)) return;
        $('assetValue').textContent = U.money(s.net);
        $('assetSub').textContent = '共 ' + s.count + ' 笔账目';
      }).catch(function () {});
    } else {
      $('assetValue').textContent = U.money(0);
      $('assetSub').textContent = '共 0 笔账目';
    }

    var owned = Model.ownedFamilies(user.id).length;
    $('familyCount').textContent = '已创建 ' + owned + ' / ' + Model.limit;
    $('famName').textContent = family ? family.name : '还没有家庭';
    $('famMeta').textContent = family
      ? '邀请码 ' + family.inviteCode + ' · ' + members().length + ' 位成员 · ' + Model.tags(family.id).length + ' 个标签'
      : '创建或加入一个家庭开始记账';
    $('famRole').textContent = family ? (family.ownerId === user.id ? '创建者' : '成员') : '—';

    var list = Model.familiesOf(user.id);
    $('familyList').innerHTML = list.length ? list.map(function (f) {
      var on = family && f.id === family.id;
      return '<div class="fam-item ' + (on ? 'on' : '') + '" data-fam="' + f.id + '">' +
        '<div class="fi-dot">' + (f.ownerId === user.id ? '🏠' : '👥') + '</div>' +
        '<div class="fi-main"><div class="fi-name">' + esc(f.name) + '</div>' +
        /* 上方「当前家庭」卡片已显示邀请码与成员数，这里只留账目量，避免同一屏重复三遍相同信息 */
        '<div class="fi-sub">' + (f.recordCount || 0) + ' 笔账目</div></div>' +
        (on ? '<span class="fi-check">✓</span>' : '<span class="chev">›</span>') + '</div>';
    }).join('') : '<div class="empty"><div class="e-icon">🏠</div><p>还没有家庭，创建一个吧</p></div>';
  }

  /* 切换当前家庭后的统一收尾：三页数据同源，当前停留在哪一页就留在哪一页 */
  function adoptFamily(id) {
    Auth.setFamily(id);
    family = Model.family(id);
    me = family ? Model.memberOf(family.id, user.id) : null;
    state.filter = U.defaultFilter(); state.dFilter = null; state.mFilter = null; state.add.tagId = null;
    closeStatDetail();
    closeMemView();
    closeOverlays();
    renderAll();
    refreshDots();
  }

  var switching = false;
  function switchFamily(id) {
    if (!Model.family(id)) return Promise.resolve(false);
    if (switching) return Promise.resolve(false);
    switching = true;
    UI.toast('正在切换…');
    return Store.loadFamily(id).then(function () {
      adoptFamily(id);
      UI.toast('已切换到「' + family.name + '」· 全站生效');
      return true;
    }).catch(function (err) {
      UI.toast((err && err.message) || '切换失败');
      return false;
    }).then(function (v) { switching = false; return v; });
  }

  /* 解散 / 退出当前家庭后，回落到剩下的第一个家庭 */
  function reloadToFirstFamily() {
    Auth.clearFamily();
    return Store.loadFamilies().then(function () {
      var next = Auth.family();
      if (!next) { family = null; me = null; renderAll(); return; }
      return Store.loadFamily(next.id).then(function () { adoptFamily(next.id); });
    }).catch(function (err) {
      UI.toast((err && err.message) || '加载失败');
    });
  }
  /* 写操作（改名、轮换邀请码等）更新的是缓存对象，这里统一重新引用，避免各页面读到旧快照 */
  function syncFamily() {
    if (family) family = Model.family(family.id) || family;
  }

  function renderAll() {
    syncFamily();
    renderHome(); renderTags(); renderMe(); renderFamilyChips();
    if ($('detailView').classList.contains('show')) renderDetail();
    if ($('memView').classList.contains('show') && state.mFilter) renderMem();
  }

  /* ---------- 家庭切换 ---------- */
  function openFamilySwitch() {
    var list = Model.familiesOf(user.id);
    UI.sheet('<div class="sheet-sec-title">切换家庭</div>' +
      '<div id="famSwitchList">' + (list.length ? list.map(function (f) {
        return '<div class="fam-item ' + (family && f.id === family.id ? 'on' : '') + '" data-sw="' + f.id + '">' +
          '<div class="fi-dot">🏠</div><div class="fi-main"><div class="fi-name">' + esc(f.name) + '</div>' +
          '<div class="fi-sub">' + (f.memberCount || 0) + ' 位成员 · 邀请码 ' + esc(f.inviteCode) + '</div></div>' +
          (family && f.id === family.id ? '<span class="fi-check">✓</span>' : '<span class="chev">›</span>') + '</div>';
      }).join('') : '<div class="empty"><p>暂无家庭</p></div>') + '</div>' +
      '<div class="row" style="gap:9px;margin-top:16px"><button class="btn btn-primary btn-block" id="swCreate">创建家庭</button>' +
      '<button class="btn btn-block" id="swJoin">加入家庭</button></div>',
      function (el) {
        el.querySelectorAll('[data-sw]').forEach(function (x) { x.onclick = function () { switchFamily(x.getAttribute('data-sw')); }; });
        el.querySelector('#swCreate').onclick = openCreateFamily;
        el.querySelector('#swJoin').onclick = openJoinFamily;
      });
  }

  /* ---------- 创建家庭 ---------- */
  /* ---------- 修改密码：验证原密码，改完全部会话重新登录 ---------- */
  function pwField(label, id, ph, ac) {
    return '<div class="field"><label class="field-label">' + label + '</label>' +
      '<div class="pw-wrap"><input class="input" id="' + id + '" type="password" placeholder="' + ph + '" autocomplete="' + ac + '">' +
      '<button type="button" class="pw-eye" data-pw-eye="' + id + '" aria-label="显示密码">👁</button></div></div>';
  }
  function openChangePassword() {
    UI.sheet('<div class="sheet-sec-title">修改密码</div>' +
      '<div class="sheet-sub">修改成功后所有已登录的设备都需要重新登录</div>' +
      pwField('原密码', 'cpOld', '输入当前使用的密码', 'current-password') +
      pwField('新密码（至少 6 位）', 'cpNew', '新密码', 'new-password') +
      pwField('确认新密码', 'cpNew2', '再输入一次新密码', 'new-password') +
      '<button class="btn btn-primary btn-block btn-lg" id="doCp">保存并重新登录</button>' +
      '<button class="btn btn-block" style="margin-top:8px" id="cpCancel">取消</button>',
      function (el) {
        el.querySelector('#cpOld').focus({ preventScroll: true });
        el.querySelector('#cpCancel').onclick = closeOverlays;
        el.querySelector('#doCp').onclick = function () {
          var oldPw = el.querySelector('#cpOld').value;
          var newPw = el.querySelector('#cpNew').value;
          var newPw2 = el.querySelector('#cpNew2').value;
          if (!oldPw) { UI.toast('请填写原密码'); return; }
          if (newPw.length < 6) { UI.toast('新密码至少 6 位'); return; }
          if (newPw !== newPw2) { UI.toast('两次输入的新密码不一致'); return; }
          if (newPw === oldPw) { UI.toast('新密码不能与原密码相同'); return; }
          var btn = el.querySelector('#doCp');
          if (btn.disabled) return;
          btn.disabled = true; btn.textContent = '保存中…';
          Model.changePassword(oldPw, newPw).then(function (res) {
            if (!res.ok) {
              btn.disabled = false; btn.textContent = '保存并重新登录';
              UI.toast(res.msg);
              return;
            }
            UI.toast('密码已修改，请重新登录');
            setTimeout(function () {
              Api.clear();
              location.replace('index.html');
            }, 600);
          });
        };
      });
  }

  function openCreateFamily() {
    var owned = Model.ownedFamilies(user.id).length;
    if (owned >= Model.limit) { UI.toast('每个用户最多创建 ' + Model.limit + ' 个家庭'); return; }
    UI.sheet('<div class="sheet-sec-title">创建家庭</div>' +
      '<div class="sheet-sub">已创建 ' + owned + ' / ' + Model.limit + ' 个家庭</div>' +
      '<div class="field"><label class="field-label">家庭名称</label>' +
      '<input class="input" id="newFamName" placeholder="例如：陈家的账本" maxlength="18"></div>' +
      '<button class="btn btn-primary btn-block btn-lg" id="doCreate">创建并切换</button>' +
      '<button class="btn btn-block" style="margin-top:8px" id="cancelCreate">取消</button>',
      function (el) {
        el.querySelector('#newFamName').focus({ preventScroll: true });
        el.querySelector('#cancelCreate').onclick = closeOverlays;
        el.querySelector('#doCreate').onclick = function () {
          var btn = el.querySelector('#doCreate');
          if (btn.disabled) return;
          btn.disabled = true; btn.textContent = '创建中…';
          Model.addFamily(user.id, el.querySelector('#newFamName').value).then(function (res) {
            if (!res.ok) {
              btn.disabled = false; btn.textContent = '创建并切换';
              UI.toast(res.msg);
              return;
            }
            switchFamily(res.data.id).then(function () {
              UI.toast('家庭已创建');
            });
          });
        };
      });
  }

  /* ---------- 加入家庭：邀请码 / 扫码 ---------- */
  function inviteURL(f) {
    var base = location.href.split('?')[0].replace(/h5\.html?$/, 'index.html');
    return base + '?invite=' + encodeURIComponent(f.inviteCode) + '&fn=' + encodeURIComponent(f.name);
  }
  function cleanInviteInput(s) { return Model.cleanInvite(s); }
  function parseInvite(text) {
    text = String(text || '').trim();
    if (/^https?:\/\//i.test(text)) {
      try {
        var u = new URL(text);
        return { code: cleanInviteInput(u.searchParams.get('invite') || ''), fn: u.searchParams.get('fn') || '' };
      } catch (e) { /* fall through */ }
    }
    if (/^JJ[:：]/i.test(text)) {
      var p = text.replace(/^JJ[:：]/i, '').split(/[:：]/);
      return { code: cleanInviteInput(p[0]), fn: p[1] || '' };
    }
    /* 兼容旧版 6 位数字码与新版 8 位字母数字码（降级可到 9 位） */
    var m = text.match(/[A-Z0-9][A-Z0-9\s-]{4,10}[A-Z0-9]/i);
    return { code: cleanInviteInput(m ? m[0] : text), fn: '' };
  }
  function doJoin(text) {
    var p = parseInvite(text);
    if (!p.code) { UI.toast('请输入 6–9 位邀请码或邀请链接'); return; }
    UI.toast('正在加入…');
    Model.joinFamily(user.id, p.code).then(function (res) {
      if (res.ok) {
        adoptFamily(res.data.family.id);
        UI.toast('已加入「' + res.data.family.name + '」');
        return;
      }
      /* 已经是成员：直接切过去并说明，不必让用户看到一条错误提示 */
      var already = res.status === 409 ? Model.families().filter(function (f) {
        return Model.cleanInvite(f.inviteCode) === p.code;
      })[0] : null;
      if (already) {
        switchFamily(already.id).then(function () {
          UI.toast('你已在这个家庭中，已切换过去');
        });
        return;
      }
      UI.toast(res.msg);
    });
  }
  function openJoinFamily() {
    UI.sheet('<div class="sheet-sec-title">加入家庭</div>' +
      '<div class="sheet-sub">输入创建者给你的邀请码，或扫描二维码</div>' +
      '<input class="code-big" id="joinCode" placeholder="••••••••" maxlength="9" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text">' +
      '<button class="btn btn-primary btn-block btn-lg" id="doJoin" style="margin-top:14px">加入家庭</button>' +
      '<button class="btn btn-block" id="openScan" style="margin-top:8px">📷 扫码加入</button>' +
      '<button class="btn btn-ghost btn-block btn-sm" id="cancelJoin" style="margin-top:6px">取消</button>',
      function (el) {
        var input = el.querySelector('#joinCode'); input.focus({ preventScroll: true });
        input.addEventListener('input', function () { this.value = this.value.replace(/[^0-9A-Za-z]/g, '').slice(0, 9).toUpperCase(); });
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') doJoin(this.value); });
        el.querySelector('#doJoin').onclick = function () { doJoin(input.value); };
        el.querySelector('#openScan').onclick = openScanner;
        el.querySelector('#cancelJoin').onclick = closeOverlays;
      });
  }
  function openScanner() {
    /* 摄像头只在安全上下文（https 或 localhost）开放：http 下所有浏览器都没有
       navigator.mediaDevices，这与「浏览器不支持」是两回事，提示要分开说清。 */
    var md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) {
      UI.toast(!window.isSecureContext
        ? '摄像头功能需要 HTTPS 访问，可改用邀请码或邀请链接'
        : '当前浏览器不支持摄像头，请填写邀请码');
      return;
    }
    UI.sheet('<div class="sheet-sec-title">扫码加入家庭</div>' +
      '<div class="sheet-sub">将邀请二维码放入取景框</div>' +
      '<video class="scan-video" id="scanV" autoplay playsinline muted></video>' +
      '<div class="detail-note" id="scanTip" style="margin-top:10px">正在启动摄像头…</div>' +
      '<button class="btn btn-block" style="margin-top:8px" id="stopScanBtn">取消</button>',
      function (el) {
        el.querySelector('#stopScanBtn').onclick = closeOverlays;
      });
    var video = $('scanV'); if (!video) return;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(function (stream) {
      scanStream = stream; video.srcObject = stream; video.play();
      /* Chrome/Android 有原生 BarcodeDetector；其余浏览器（含 iOS Safari）用内置 jsQR 逐帧解码 */
      var detector = null;
      try { if ('BarcodeDetector' in window) detector = new BarcodeDetector({ formats: ['qr_code'] }); }
      catch (e) { detector = null; }
      var canvas = document.createElement('canvas');
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      $('scanTip').textContent = '对准二维码，识别中…';
      function onCodes(codes) {
        if (!codes || !codes.length) return;
        clearInterval(timer); stopScan(); closeOverlays();
        doJoin(codes[0].rawValue);
      }
      var timer = setInterval(function () {
        if (!scanStream) { clearInterval(timer); return; }
        if (video.readyState < 2) return;
        if (detector) {
          detector.detect(video).then(onCodes).catch(function () {});
          return;
        }
        if (!window.jsQR) return;
        var w = video.videoWidth, h = video.videoHeight;
        if (!w || !h) return;
        var scale = Math.min(1, 480 / w);
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        var img;
        try { img = ctx.getImageData(0, 0, canvas.width, canvas.height); }
        catch (e) { return; }
        var res = null;
        try { res = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' }); }
        catch (e) { return; }
        onCodes(res ? [{ rawValue: res.data }] : null);
      }, 350);
    }).catch(function () {
      $('scanTip').textContent = '无法访问摄像头（需授权，且需 https 或 localhost），请改用邀请码。';
    });
  }

  /* ---------- 管理当前家庭：邀请码 / 二维码 / 成员 / 解散 ---------- */
  function qrSVG(text) {
    try {
      var q = qrcode(0, 'M'); q.addData(text); q.make();
      return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch (e) { return '<div class="empty"><p>二维码生成失败</p></div>'; }
  }
  function openFamilyManage() {
    if (!family) { UI.toast('请先创建或加入家庭'); return; }
    syncFamily();
    var isOwner = family.ownerId === user.id;
    var url = inviteURL(family);
    var memHTML = members().map(function (m) {
      return '<div class="mgr-row"><div class="mg-ico" style="background:var(--blue-soft)">' + esc(m.name.slice(0, 1)) + '</div>' +
        '<div class="mg-main"><div class="mg-name">' + esc(m.name) + (m.role === 'owner' ? '<span class="mini-pill">创建者</span>' : '') + '</div>' +
        '<div class="mg-sub">' + (m.userId === user.id ? '当前登录账号' : '家庭成员') + '</div></div>' +
        (isOwner && m.role !== 'owner' ? '<button class="mg-del" data-rmmem="' + m.id + '">移除</button>' : '') + '</div>';
    }).join('');
    UI.sheet('<div class="sheet-sec-title">管理家庭</div>' +
      '<div class="sheet-sub">' + esc(family.name) + ' · ' + (isOwner ? '你是创建者' : '你是成员') + '</div>' +
      '<div class="card card-tight" style="box-shadow:none;background:var(--surface-2)">' +
        '<div class="center" style="font-size:11px;color:var(--text-3);font-weight:650">家庭邀请码</div>' +
        '<div class="invite-code">' + esc(family.inviteCode) + '</div>' +
        '<div class="code-meta">' + (family.inviteCode.length === Model.inviteLen
          ? Model.inviteLen + ' 位字母数字随机码 · 生成时自动去重'
          : family.inviteCode.length + ' 位邀请码 · 可直接使用') + '</div>' +
        '<div class="qr-box">' + qrSVG(url) + '</div>' +
        '<div class="center tiny muted" style="margin-bottom:10px">成员扫码或填写上方邀请码即可加入</div>' +
        '<div class="row" style="gap:8px"><button class="btn btn-sm btn-primary btn-block" id="copyCode">复制邀请码</button>' +
        '<button class="btn btn-sm btn-block" id="copyLink">复制邀请链接</button></div>' +
        (isOwner ? '<button class="btn btn-ghost btn-sm btn-block" id="rotateCode" style="margin-top:6px">🔄 更换邀请码（作废旧码）</button>' : '') +
      '</div>' +
      '<div style="margin-top:16px"><div class="card-title" style="margin-bottom:6px">家庭成员（' + members().length + '）</div>' + memHTML + '</div>' +
      (isOwner ? '<div class="row" style="gap:8px;margin-top:14px"><button class="btn btn-block" id="renameFam">重命名</button>' +
        '<button class="btn btn-danger btn-block" id="dissolveFam">解散家庭</button></div>' : '') +
      '<button class="btn btn-block" style="margin-top:8px" id="closeFamMgr">完成</button>',
      function (el) {
        el.querySelector('#copyCode').onclick = function () { copyText(family.inviteCode); };
        el.querySelector('#copyLink').onclick = function () { copyText(url); };
        el.querySelector('#closeFamMgr').onclick = closeOverlays;
        var rotate = el.querySelector('#rotateCode');
        if (rotate) rotate.onclick = function () {
          UI.confirm('更换邀请码', '当前邀请码 ' + family.inviteCode + ' 将立即失效，已分享出去的二维码 / 链接需要重新发送。确定更换吗？', function () {
            Model.refreshInviteCode(family.id, user.id).then(function (res) {
              if (!res.ok) { UI.toast(res.msg); return; }
              UI.toast('已更换为 ' + res.data.inviteCode + ' · 旧码 ' + res.oldCode + ' 失效');
              renderAll(); openFamilyManage();
            });
          });
        };
        el.querySelectorAll('[data-rmmem]').forEach(function (b) {
          b.onclick = function () {
            var id = b.getAttribute('data-rmmem');
            UI.confirm('移除成员', '确定移除该成员吗？已有账目的成员需先处理记录。', function () {
              Model.removeMember(id, user.id).then(function (res) {
                UI.toast(res.ok ? '已移除' : res.msg);
                closeOverlays(); renderAll(); if (res.ok) openFamilyManage();
              });
            });
          };
        });
        var rn = el.querySelector('#renameFam');
        if (rn) rn.onclick = function () {
          UI.sheet('<div class="sheet-sec-title">重命名家庭</div>' +
            '<div class="field"><label class="field-label">家庭名称</label><input class="input" id="famNewName" maxlength="18" value="' + esc(family.name) + '"></div>' +
            '<button class="btn btn-primary btn-block btn-lg" id="doRename">保存</button>' +
            '<button class="btn btn-block" style="margin-top:8px" id="cancelRename">返回</button>', function (x) {
              x.querySelector('#doRename').onclick = function () {
                Model.renameFamily(family.id, x.querySelector('#famNewName').value).then(function (res) {
                  if (!res.ok) { UI.toast(res.msg); return; }
                  renderAll(); UI.toast('已重命名'); openFamilyManage();
                });
              };
              x.querySelector('#cancelRename').onclick = openFamilyManage;
            });
        };
        var ds = el.querySelector('#dissolveFam');
        if (ds) ds.onclick = function () {
          UI.confirm('解散家庭', '将删除该家庭的全部账目、成员与标签，且无法恢复。确定继续吗？', function () {
            Model.removeFamily(family.id, user.id).then(function (res) {
              if (!res.ok) { UI.toast(res.msg); return; }
              closeOverlays();
              UI.toast('家庭已解散');
              reloadToFirstFamily();
            });
          });
        };
      });
  }

  /* ---------- 标签管理（按家庭独立） ----------
     图标库：按场景分组覆盖家庭记账常见类别（社保/保险、礼物人情、宠物、育儿、维修…） */
  var ICONS = [
    '🏷️', '✨', '⭐', '📦', '🔗',
    /* 餐饮 */
    '🍚', '☕', '🍜', '🍰', '🍔', '🍺', '🍵', '🍷', '🥤', '🍦',
    /* 交通 */
    '🚌', '🚗', '🚕', '🚇', '⛽', '🛵', '🚲', '✈️',
    /* 购物日用 */
    '🛍️', '🛒', '🧺', '💡', '🧻',
    /* 居住水电 */
    '🏠', '🏢', '🔑', '🛠️', '🚿', '⚡',
    /* 医疗社保 */
    '💊', '🏥', '🩺', '💉', '👓', '🦷', '🛡️', '📋',
    /* 教育成长 */
    '📚', '🎓', '✏️', '🎹', '🖍️',
    /* 通讯数码 */
    '📱', '💻', '🖥️', '📺', '🌐',
    /* 人情礼物 */
    '🎁', '🧧', '💐', '💌', '🪙',
    /* 旅行度假 */
    '🧳', '🏨', '🗺️', '🏖️', '⛺', '🚢', '🎫',
    /* 娱乐运动 */
    '🎬', '🎮', '🎤', '🍿', '⚽', '🏀', '🏊', '🎾', '🏋️', '🧘', '🎣',
    /* 宠物萌娃 */
    '🐶', '🐱', '🐟', '🐦', '🍼', '👶', '🎈', '🧸',
    /* 美容维修 */
    '💅', '💇', '🧴', '💄', '🔧', '🪚',
    /* 收入理财 */
    '💼', '🏆', '📈', '💰', '💸', '💵', '🧾', '🤝', '🏦'
  ];
  var COLORS = ['#007AFF', '#FF9500', '#FF2D55', '#5856D6', '#AF52DE', '#30B0C7', '#34C759', '#5AC8FA', '#FF3B30', '#00C7BE', '#A2845E', '#8E8E93'];
  function tagFormHTML(tag) {
    var t = state.tagMgr;
    return '<div class="sheet-sec-title">' + (tag ? '编辑标签' : '新建标签') + '</div>' +
      '<div class="sheet-sub">' + esc(family.name) + ' · ' + (t.type === 'income' ? '收入' : '支出') + '标签</div>' +
      '<div class="field"><label class="field-label">标签名称（最多 8 字）</label>' +
      '<input class="input" id="tagName" maxlength="8" placeholder="例如：宠物" value="' + esc(tag ? tag.name : '') + '"></div>' +
      '<div class="field"><label class="field-label">图标</label><div class="icon-picks" id="iconPicks">' +
      ICONS.map(function (i) { return '<button data-ico="' + i + '" class="' + (t.icon === i ? 'on' : '') + '">' + i + '</button>'; }).join('') + '</div></div>' +
      '<div class="field"><label class="field-label">颜色</label><div class="color-picks" id="colorPicks">' +
      COLORS.map(function (c) { return '<button data-color="' + c + '" style="background:' + c + '" class="' + (t.color === c ? 'on' : '') + '"></button>'; }).join('') + '</div></div>' +
      '<button class="btn btn-primary btn-block btn-lg" id="saveTag">' + (tag ? '保存修改' : '添加标签') + '</button>' +
      '<button class="btn btn-block" style="margin-top:8px" id="cancelTag">返回</button>';
  }
  function bindTagForm(el, tag) {
    el.querySelector('#iconPicks').onclick = function (e) {
      var b = e.target.closest('[data-ico]'); if (!b) return;
      state.tagMgr.icon = b.getAttribute('data-ico');
      this.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
    };
    el.querySelector('#colorPicks').onclick = function (e) {
      var b = e.target.closest('[data-color]'); if (!b) return;
      state.tagMgr.color = b.getAttribute('data-color');
      this.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
    };
    el.querySelector('#cancelTag').onclick = openTagManager;
    el.querySelector('#saveTag').onclick = function () {
      var btn = this;
      if (btn.disabled) return;
      btn.disabled = true;
      var name = el.querySelector('#tagName').value.trim();
      var task = tag
        ? Model.updateTag(tag.id, { name: name, icon: state.tagMgr.icon, color: state.tagMgr.color })
        : Model.addTag(family.id, state.tagMgr.type, name, state.tagMgr.icon, state.tagMgr.color);
      task.then(function (res) {
        btn.disabled = false;
        if (!res.ok) { UI.toast(res.msg); return; }
        UI.toast(tag ? '已保存' : '标签已添加');
        renderTags(); openTagManager();
      });
    };
  }
  function openTagForm(tag) {
    state.tagMgr.icon = tag ? tag.icon : '🏷️';
    state.tagMgr.color = tag ? tag.color : '#007AFF';
    UI.sheet(tagFormHTML(tag), function (el) { bindTagForm(el, tag); });
  }
  function openTagManager() {
    if (!family) { UI.toast('请先创建或加入家庭'); return; }
    var t = state.tagMgr;
    UI.sheet('<div class="sheet-sec-title">标签管理</div>' +
      '<div class="sheet-sub">' + esc(family.name) + '</div>' +
      '<div class="seg" id="tmType"><button data-t="expense" class="' + (t.type === 'expense' ? 'on' : '') + '">支出标签</button>' +
      '<button data-t="income" class="' + (t.type === 'income' ? 'on' : '') + '">收入标签</button></div>' +
      '<div id="tmList" style="margin-top:12px"></div>' +
      '<div class="row" style="gap:8px;margin-top:14px"><button class="btn btn-primary btn-block" id="tmAdd">＋ 新建标签</button>' +
      '<button class="btn btn-block" id="tmRestore">恢复预置</button></div>' +
      '<button class="btn btn-ghost btn-block btn-sm" style="margin-top:8px" id="tmClose">完成</button>',
      function (el) {
        function draw() {
          var tags = Model.tags(family.id, t.type);
          el.querySelector('#tmList').innerHTML = tags.length ? tags.map(function (x) {
            var used = x.usageCount || 0;
            return '<div class="mgr-row"><div class="mg-ico" style="background:' + tint(x.color, '28') + '">' + esc(x.icon) + '</div>' +
              '<div class="mg-main"><div class="mg-name">' + esc(x.name) +
              '<span class="mini-pill ' + (x.preset ? '' : 'custom') + '">' + (x.preset ? '预置' : '自定义') + '</span></div>' +
              '<div class="mg-sub">' + (used ? '已用于 ' + used + ' 笔账目' : '暂未使用') + '</div></div>' +
              '<button class="mg-edit" data-edittag="' + x.id + '">编辑</button>' +
              '<button class="mg-del" data-deltag="' + x.id + '">删除</button></div>';
          }).join('') : '<div class="empty"><p>该类型下暂无标签</p></div>';
          el.querySelectorAll('[data-edittag]').forEach(function (b) {
            b.onclick = function () { openTagForm(Model.tag(b.getAttribute('data-edittag'))); };
          });
          el.querySelectorAll('[data-deltag]').forEach(function (b) {
            b.onclick = function () {
              var id = b.getAttribute('data-deltag');
              UI.confirm('删除标签', '已被账目使用的标签无法删除，确定继续吗？', function () {
                Model.removeTag(id).then(function (res) {
                  UI.toast(res.ok ? '已删除' : res.msg);
                  renderTags(); draw();
                });
              });
            };
          });
        }
        /* 缓存里的用量可能已过期，打开就向服务端要一次最新标签 */
        Store.reloadTags(family.id).then(function () { draw(); }, function () {});

        el.querySelectorAll('#tmType button').forEach(function (b) {
          b.onclick = function () {
            t.type = b.getAttribute('data-t');
            el.querySelectorAll('#tmType button').forEach(function (x) { x.classList.toggle('on', x === b); });
            draw();
          };
        });
        el.querySelector('#tmAdd').onclick = function () { openTagForm(null); };
        el.querySelector('#tmRestore').onclick = function () {
          Model.restorePreset(family.id).then(function (res) {
            UI.toast(res.ok ? (res.added ? '已补齐 ' + res.added + ' 个预置标签' : '预置标签已齐全') : res.msg);
            renderTags(); draw();
          });
        };
        el.querySelector('#tmClose').onclick = closeOverlays;
        draw();
      });
  }

  /* ---------- 自建导出：PDF / PNG 长图 / CSV ----------
     不再调用 window.print()：移动端打印预览基本不可用。
     文件全部在本机生成，移动端优先调起系统分享，桌面端直接下载。 */
  function exportOption(fmt, ico, title, sub, disabled) {
    return '<button class="exp-opt" data-fmt="' + fmt + '"' + (disabled ? ' disabled' : '') + '>' +
      '<span class="eo-ico">' + ico + '</span><span class="eo-main">' +
      '<span class="eo-t">' + title + '</span><span class="eo-s">' + sub + '</span></span>' +
      '<span class="chev">›</span></button>';
  }
  function exportReport(filter) {
    if (!family) { UI.toast('请先创建或加入家庭'); return; }
    if (!window.Exporter) { UI.toast('导出功能暂不可用，请刷新后重试'); return; }
    var f = filter || state.filter, target = fid();

    /* 先问服务端要笔数，点具体格式时才拉明细与汇总口径 */
    Store.summary(target, f).then(function (s) {
      if (fid() !== target) return;
      openExportSheet(f, target, s.count);
    }).catch(function (err) { UI.toast((err && err.message) || '导出准备失败'); });
  }

  function openExportSheet(f, target, n) {
    var pages = 1 + Math.ceil(n / Exporter.perPage);
    var pngCut = pages > Exporter.pageLimitPNG;

    UI.sheet('<div class="sheet-sec-title">导出报告</div>' +
      '<div class="exp-sum"><div class="es-t">当前导出条件</div>' +
        '<div class="es-v">' + esc(U.typeText(f.type)) + ' · ' + esc(U.rangeText(f)) + ' · ' +
        esc(f.memberId === 'all' ? '全家' : memberName(f.memberId)) + '</div>' +
        '<div class="es-n">' + esc(family.name) + ' · 共 ' + n + ' 笔 · PDF 约 ' + pages + ' 页</div></div>' +
      '<div class="exp-opts">' +
        exportOption('pdf', 'PDF', 'PDF 文档', '多页 A4 版式 · 汇总 / 标签 / 成员 / 明细') +
        exportOption('png', '🖼️', 'PNG 长图', pngCut
          ? '账目较多，仅含前 ' + Exporter.pageLimitPNG + ' 页'
          : '适合手机保存相册或直接发给家人') +
        exportOption('csv', '📊', 'CSV 表格', '账目明细 · Excel / 数字表格可编辑') +
      '</div>' +
      '<button class="btn btn-block" id="expCancel">取消</button>',
      function (el) {
        el.querySelector('#expCancel').onclick = closeOverlays;
        function unlock() { el.querySelectorAll('.exp-opt').forEach(function (x) { x.disabled = false; }); }
        function finish(cfg, fmt, blob) {
          if (!blob) { unlock(); UI.toast('生成失败，请重试'); return; }
          var name = Exporter.filename(cfg, fmt);
          var mode = Exporter.deliver(blob, name);
          closeOverlays();
          setTimeout(function () {
            UI.toast(mode === 'share' ? '已调起系统分享 · ' + name : '已生成 ' + name + '，请查看下载');
          }, 280);
        }
        el.querySelectorAll('.exp-opt').forEach(function (b) {
          b.onclick = function () {
            if (b.disabled) return;
            var fmt = b.getAttribute('data-fmt');
            el.querySelectorAll('.exp-opt').forEach(function (x) { x.disabled = true; });
            UI.toast('正在生成…');
            /* 明细与汇总口径同时取：报表第一页的统计来自服务端，明细逐页拉全量 */
            Promise.all([
              Store.summary(target, f),
              Store.composition(target, f),
              Store.members(target, f),
              Store.allRecords(target, f)
            ]).then(function (res) {
              if (fid() !== target) { unlock(); return; }
              var cfg = {
                family: family, filter: f, records: res[3],
                stats: { summary: res[0], expense: res[1].expense, income: res[1].income, members: res[2] }
              };
              setTimeout(function () {
                try {
                  if (fmt === 'csv') { finish(cfg, fmt, Exporter.buildCSV(cfg)); return; }
                  var rendered = Exporter.render(cfg);
                  if (fmt === 'pdf') { finish(cfg, fmt, Exporter.buildPDF(rendered)); return; }
                  Exporter.buildPNG(rendered, function (blob) { finish(cfg, fmt, blob); });
                } catch (e) {
                  unlock(); UI.toast('生成失败：' + (e && e.message ? e.message : e));
                }
              }, 50);
            }).catch(function (err) {
              unlock(); UI.toast((err && err.message) || '明细加载失败');
            });
          };
        });
      });
  }

  function copyText(txt) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt);
      else {
        var ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta);
        ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
      }
      UI.toast('已复制 ' + txt);
    } catch (e) { UI.toast('内容：' + txt); }
  }

  /* ================= 视图切换 ================= */
  function switchView(v) {
    document.querySelectorAll('.view').forEach(function (x) { x.classList.remove('on'); });
    $('view-' + v).classList.add('on');
    document.querySelectorAll('.tab').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-view') === v); });
    $('appMain').scrollTop = 0;
    if (v === 'home') renderHome();
    if (v === 'add') { renderTags(); renderImages(); }
    if (v === 'me') renderMe();
  }

  /* ================= 事件绑定 ================= */
  $('tabbar').addEventListener('click', function (e) {
    var b = e.target.closest('.tab'); if (b) switchView(b.getAttribute('data-view'));
  });
  $('openFilter').onclick = function () { openDrawer(); };
  $('filterSum').onclick = function (e) {
    var c = e.target.closest('.fs-chip[data-dim]');
    if (c) openDrawer(c.getAttribute('data-dim'));
  };
  $('closeDrawer').onclick = closeOverlays;
  $('viewAll').onclick = openAllList;
  mask.onclick = closeOverlays;
  $('modal-mask').onclick = UI.closeModal;
  $('familyChip').onclick = openFamilySwitch;
  $('addFamilyChip').onclick = openFamilySwitch;
  $('donutCard').onclick = function (e) {
    if (e.target.closest('#goCreate')) return;
    openStatDetail();
  };
  $('detailBack').onclick = closeStatDetail;
  $('detailExport').onclick = function () { if (state.dFilter) exportReport(state.dFilter); };
  $('memMore').onclick = function () { openMemView(); };
  $('memBack').onclick = closeMemView;

  $('resetFilter').onclick = function () { state.draft = U.defaultFilter(); syncDrawerUI(); };
  $('applyFilter').onclick = function () {
    state.filter = Object.assign({}, state.draft);
    closeOverlays(); renderHome();
  };

  document.addEventListener('click', function (e) {
    var mc = e.target.closest('[data-memopen]');
    if (mc) { openMemView(mc.getAttribute('data-memopen')); return; }
    var dm = e.target.closest('[data-dvmem]');
    if (dm) { openMemView(dm.getAttribute('data-dvmem'), state.dFilter); return; }
    var ma = e.target.closest('[data-mtall]');
    if (ma) { openMemRecords(ma.getAttribute('data-mtall'), 'all'); return; }
    var mt = e.target.closest('[data-mt]');
    if (mt) {
      var p = mt.getAttribute('data-mt').split('|');
      openMemRecords(p[0], p[1]); return;
    }
    var mx = e.target.closest('[data-mexp]');
    if (mx) { state.mExpanded[mx.getAttribute('data-mexp')] = true; renderMem(); return; }
    var row = e.target.closest('.list-row[data-id]');
    if (row) openDetail(row.getAttribute('data-id'));
  });

  /* 记一笔 */
  $('addType').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-type]'); if (!b) return;
    state.add.type = b.getAttribute('data-type'); state.add.tagId = null;
    this.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
    renderTags();
  });
  $('amount').addEventListener('input', function () {
    var v = this.value.replace(/[^\d.]/g, ''), parts = v.split('.');
    if (parts.length > 2) v = parts[0] + '.' + parts.slice(1).join('');
    if (parts[1] && parts[1].length > 2) v = parts[0] + '.' + parts[1].slice(0, 2);
    this.value = v;
  });
  $('tagGrid').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tag]'); if (!b) return;
    state.add.tagId = b.getAttribute('data-tag'); renderTags();
  });
  $('transferMembers').addEventListener('click', function (e) {
    var b = e.target.closest('[data-to]'); if (!b) return;
    state.add.toMemberId = b.getAttribute('data-to');
    renderTransferMembers();
  });
  $('imgInput').addEventListener('change', function () {
    var files = Array.prototype.slice.call(this.files || []), room = 3 - state.add.images.length;
    files.slice(0, room).forEach(function (f) {
      UI.readImage(f, function (src) { if (src) { state.add.images.push(src); renderImages(); } });
    });
    this.value = '';
  });
  $('saveBtn').onclick = saveRecord;
  $('recDateBtn').onclick = function () {
    Cal.pickDay({
      value: $('recDate').value || U.dateStr(), dots: recordDots(), title: '选择记账日期',
      onDone: function (v) { setRecDate(v); }
    });
  };

  /* 账户页：家庭列表 + 功能入口 */
  $('familyList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-fam]'); if (b) switchFamily(b.getAttribute('data-fam'));
  });
  $('currentFamCard').onclick = function () { if (family) openFamilyManage(); };
  document.getElementById('manageLinks').addEventListener('click', function (e) {
    var b = e.target.closest('[data-link]'); if (!b) return;
    var k = b.getAttribute('data-link');
    if (k === 'create') openCreateFamily();
    if (k === 'join') openJoinFamily();
    if (k === 'manage') openFamilyManage();
    if (k === 'tags') openTagManager();
    if (k === 'export') exportReport(state.filter);
    if (k === 'password') openChangePassword();
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.me-link[data-link]');
    if (!b || b.closest('#manageLinks')) return;
    var k = b.getAttribute('data-link');
    if (k === 'logout') {
      UI.confirm('退出登录', '退出后需要重新登录。', function () {
        var go = function () { location.href = 'index.html?portal=1'; };
        Auth.logout().then(go, go);
        setTimeout(go, 1200);
      });
    }
  });

  /* ================= 启动 ================= */
  /* 扫码 / 邀请链接落地：登录成功后自动加入家庭 */
  function handlePendingInvite() {
    var pending = Auth.takePendingInvite();
    if (!pending || !pending.code) return Promise.resolve();
    return Model.joinFamily(user.id, pending.code).then(function (res) {
      if (res.ok) {
        adoptFamily(res.data.family.id);
        setTimeout(function () { UI.toast('已加入家庭'); }, 400);
      } else {
        setTimeout(function () { UI.toast(res.msg); }, 400);
      }
    });
  }

  function bootErrorCard(msg) {
    /* 启动失败不能跳 index.html：已登录时 index 会自动跳回来形成死循环。
       会话令牌仍然有效，在页内给出重试入口即可。 */
    var card = document.createElement('div');
    card.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:var(--bg,#f6f7f9);z-index:9999';
    card.innerHTML = '<div style="text-align:center;padding:24px;max-width:320px">' +
      '<div style="font-size:15px;font-weight:650;margin-bottom:8px">加载失败</div>' +
      '<div style="font-size:13px;color:#888;margin-bottom:16px">' + esc(msg || '网络连接失败，请稍后重试') + '</div>' +
      '<button id="bootRetry" style="padding:10px 28px;border:0;border-radius:10px;background:#2f6bff;color:#fff;font-size:14px;font-weight:600">重试</button>' +
      '</div>';
    document.body.appendChild(card);
    card.querySelector('#bootRetry').onclick = function () { location.reload(); };
  }

  function boot() {
    return Store.boot().then(function (alive) {
      if (!alive) { location.replace('index.html'); return; }
      user = Auth.user();
      return Store.loadFamilies().then(function () {
        var current = Auth.family();
        return current ? Store.loadFamily(current.id) : null;
      }).then(function () {
        var current = Auth.family();
        family = current ? Model.family(current.id) : null;
        me = family ? Model.memberOf(family.id, user.id) : null;
        return handlePendingInvite();
      }).then(function () {
        setRecDate(U.dateStr());
        return refreshDots();   /* 日历打点按日汇总，先取一次 */
      }).then(function () {
        document.documentElement.classList.remove('booting');
        renderAll();
        renderImages();   /* 首屏就渲染「＋ 上传」入口，否则第一次进入记一笔页没有添加入口 */
        if (!family) {
          switchView('me');
          setTimeout(function () { UI.toast('先创建一个家庭，或用邀请码加入'); }, 400);
        }
      });
    }).catch(function (err) {
      bootErrorCard(err && err.message);
    });
  }

  boot();
})();
