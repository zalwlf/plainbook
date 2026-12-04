/* ==========================================================
   简记 · iOS 风格日期选择器 calendar.js
   零依赖 · 单日 / 日期范围 / 月份 / 年份 四种模式
   ========================================================== */
(function (global) {
  'use strict';
  var esc = global.U && global.U.esc ? global.U.esc : function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  var WEEK_CN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  var TITLES = { day: '选择日期', range: '选择日期范围', month: '选择月份', year: '选择年份' };

  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) {
    var p = String(s || '').split('-'), now = new Date();
    return new Date(Number(p[0]) || now.getFullYear(), (Number(p[1]) || 1) - 1, Number(p[2]) || 1);
  }
  function daysIn(y, m) { return new Date(y, m + 1, 0).getDate(); }
  function shiftMonth(y, m, n) { var d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; }
  function cnDate(s) { if (!s) return '未选择'; var p = s.split('-'); return Number(p[0]) + '年' + Number(p[1]) + '月' + Number(p[2]) + '日'; }
  function cnMonth(s) { if (!s) return '未选择'; var p = s.split('-'); return Number(p[0]) + '年' + Number(p[1]) + '月'; }
  function shortDate(s) { if (!s) return '不限'; var p = s.split('-'); return Number(p[1]) + '月' + Number(p[2]) + '日'; }
  function diffDays(a, b) { return Math.round((parse(b) - parse(a)) / 86400000) + 1; }
  function chevron(dir) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" ' +
      'stroke-linecap="round" stroke-linejoin="round"><path d="' +
      (dir === 'l' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7') + '"/></svg>';
  }

  var mask = null, panel = null, state = null, doneTimer = null, touchX = 0, touchY = 0;

  function ensureDOM() {
    if (panel) return;
    var host = document.querySelector('.app') || document.body;
    mask = document.createElement('div'); mask.className = 'cal-mask'; mask.id = 'calMask';
    panel = document.createElement('div'); panel.className = 'cal-panel'; panel.id = 'calPanel';
    host.appendChild(mask); host.appendChild(panel);
    mask.addEventListener('click', close);
    panel.addEventListener('click', onClick);
    panel.addEventListener('touchstart', function (e) {
      var t = e.changedTouches[0]; touchX = t.clientX; touchY = t.clientY;
    }, { passive: true });
    panel.addEventListener('touchend', function (e) {
      if (!state || state.view !== 'grid') return;
      var t = e.changedTouches[0], dx = t.clientX - touchX, dy = t.clientY - touchY;
      if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        state.cursor = shiftMonth(state.cursor.y, state.cursor.m, dx < 0 ? 1 : -1);
        state.dir = dx < 0 ? 'r' : 'l'; render();
      }
    }, { passive: true });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state) close(); });
  }

  /* ---------------- 打开 / 关闭 ---------------- */
  function open(o) {
    o = o || {};
    ensureDOM();
    clearTimeout(doneTimer);
    var now = new Date(), today = iso(now), mode = o.mode || 'day';
    var s = {
      mode: mode, title: o.title || TITLES[mode] || '选择日期',
      dots: o.dots || null, onDone: o.onDone || function () {},
      value: o.value || today, from: o.from || '', to: o.to || '',
      cursor: { y: now.getFullYear(), m: now.getMonth() },
      mYear: now.getFullYear(), decadeBase: Math.floor(now.getFullYear() / 10) * 10,
      view: mode === 'month' ? 'months' : mode === 'year' ? 'years' : 'grid',
      jump: false, dir: 0
    };
    if (mode === 'day' && o.value) { var d1 = parse(o.value); s.cursor = { y: d1.getFullYear(), m: d1.getMonth() }; }
    if (mode === 'range') {
      var anchor = o.to || o.from || today, d2 = parse(anchor);
      s.cursor = { y: d2.getFullYear(), m: d2.getMonth() };
    }
    if (mode === 'month' && o.value) {
      var p = o.value.split('-'); s.mYear = Number(p[0]) || now.getFullYear();
      s.decadeBase = Math.floor(s.mYear / 10) * 10;
    }
    if (mode === 'year' && o.value) {
      s.decadeBase = Math.floor((Number(o.value) || now.getFullYear()) / 10) * 10;
    }
    state = s; render();
    mask.classList.add('show'); panel.classList.add('show');
  }
  function close() {
    clearTimeout(doneTimer);
    if (mask) mask.classList.remove('show');
    if (panel) panel.classList.remove('show');
  }
  function finishSoon() {
    clearTimeout(doneTimer);
    doneTimer = setTimeout(function () { done(); }, 200);
  }
  function done() {
    var s = state; if (!s) return;
    var v = s.mode === 'range' ? { from: s.from, to: s.to } : s.value;
    close();
    s.onDone(v);
  }

  /* ---------------- 摘要 ---------------- */
  function subHTML() {
    var s = state, txt = '', muted = false, n;
    if (s.mode === 'day') {
      var d = parse(s.value);
      n = s.dots && s.dots[s.value] ? ' · 当日 ' + s.dots[s.value] + ' 笔账目' : '';
      txt = cnDate(s.value) + ' · ' + WEEK_CN[d.getDay()] + n;
    } else if (s.mode === 'range') {
      if (!s.from && !s.to) { txt = '轻点日期选择开始，再点一次选择结束'; muted = true; }
      else if (s.from && !s.to) { txt = shortDate(s.from) + ' 起 · 再点一次选择结束日期'; }
      else { txt = cnDate(s.from) + ' → ' + cnDate(s.to) + ' · 共 ' + diffDays(s.from, s.to) + ' 天'; }
    } else if (s.mode === 'month') {
      txt = cnMonth(s.value) + ' · 共 ' + daysIn(Number(s.value.split('-')[0]), Number(s.value.split('-')[1]) - 1) + ' 天';
    } else {
      txt = s.value + ' 年 · 1 月 1 日 — 12 月 31 日';
    }
    return '<div class="cal-sub' + (muted ? ' muted' : '') + '">' + esc(txt) + '</div>';
  }

  /* ---------------- 日历网格 ---------------- */
  function buildCells() {
    var s = state, c = s.cursor, lead = new Date(c.y, c.m, 1).getDay(), html = '', i;
    for (i = 0; i < 42; i++) {
      var dt = new Date(c.y, c.m, 1 + (i - lead)), key = iso(dt);
      var other = dt.getMonth() !== c.m, weekend = (i % 7 === 0 || i % 7 === 6);
      var isToday = key === iso(new Date()), sel = false, isStart = false, isEnd = false, inR = false;
      if (s.mode === 'range') {
        isStart = !!s.from && key === s.from;
        isEnd = !!s.to && key === s.to;
        inR = !!s.from && !!s.to && key >= s.from && key <= s.to;
        sel = isStart || isEnd;
      } else {
        sel = key === s.value;
      }
      var cc = ['cal-cell'];
      if (other) cc.push('other');
      if (weekend) cc.push('wk');
      if (inR) cc.push('in-r');
      if (isStart) cc.push('r-start');
      if (isEnd) cc.push('r-end');
      var bc = ['cal-day'];
      if (sel) bc.push('sel');
      if (isToday) bc.push('today');
      var dot = s.dots && s.dots[key] ? '<i class="cal-dot"></i>' : '';
      html += '<div class="' + cc.join(' ') + '"><button class="' + bc.join(' ') + '" data-date="' + key + '">' +
        '<span class="cal-num">' + dt.getDate() + '</span>' + dot + '</button></div>';
    }
    return html;
  }

  /* ---------------- 快捷选择 ---------------- */
  function quickHTML() {
    var s = state, list = [];
    if (s.mode === 'day') list = [['today', '今天'], ['yest', '昨天'], ['week', '7天前'], ['mfirst', '本月1日']];
    else if (s.mode === 'range') list = [['7d', '近7天'], ['month', '本月'], ['lastm', '上月'], ['quarter', '近3月'], ['year', '本年'], ['clear', '清除']];
    else if (s.mode === 'month') list = [['thism', '本月'], ['lastm', '上月'], ['nextm', '下月'], ['lasty', '去年同月']];
    else list = [['thisy', '今年'], ['lasty', '去年'], ['y2', '前年']];
    return '<div class="cal-quick">' + list.map(function (x) {
      return '<button data-q="' + x[0] + '"' + (x[0] === 'clear' ? ' class="warn"' : '') + '>' + x[1] + '</button>';
    }).join('') + '</div>';
  }

  /* ---------------- 各视图 ---------------- */
  function topHTML() {
    return '<div class="cal-handle"></div>' +
      '<div class="cal-top"><button class="cal-cancel" data-a="cancel">取消</button>' +
      '<div class="cal-title">' + esc(state.title) + '</div>' +
      '<button class="cal-done" data-a="done">完成</button></div>' + subHTML();
  }
  function gridHTML() {
    var c = state.cursor;
    return topHTML() +
      '<div class="cal-nav">' +
      '<button class="cal-arrow" data-a="prev" aria-label="上个月">' + chevron('l') + '</button>' +
      '<button class="cal-nav-title" data-a="ym">' + c.y + '年' + (c.m + 1) + '月<span class="cal-caret">⌄</span></button>' +
      '<button class="cal-arrow" data-a="next" aria-label="下个月">' + chevron('r') + '</button>' +
      '<button class="cal-today-btn" data-a="today">今天</button></div>' +
      '<div class="cal-week">' + WEEK.map(function (w, i) {
        return '<span class="' + (i === 0 || i === 6 ? 'wk' : '') + '">' + w + '</span>';
      }).join('') + '</div>' +
      '<div class="cal-grid' + (state.dir === 'l' ? ' anim-l' : state.dir === 'r' ? ' anim-r' : '') + '">' + buildCells() + '</div>' +
      quickHTML() +
      '<div class="cal-foot-note"><span><i></i>有账目的日期</span><span>点标题可快速跳转年月 · 左右滑动切换月份</span></div>';
  }
  function pickerHTML() {
    var s = state, isMonth = s.view === 'months';
    var navTitle = isMonth ? s.mYear + ' 年' : s.decadeBase + ' — ' + (s.decadeBase + 9);
    var prev = isMonth ? 'mpy' : 'dpy', next = isMonth ? 'mny' : 'dny';
    var items = '', i, activeVal = s.jump
      ? (s.cursor.y + '-' + pad(s.cursor.m + 1)) : s.value;
    var thisYear = new Date().getFullYear();
    if (isMonth) {
      for (i = 0; i < 12; i++) {
        var key = s.mYear + '-' + pad(i + 1);
        items += '<button data-m="' + key + '" class="' + (key === activeVal ? 'on' : '') + '">' +
          (i + 1) + '月<small>第 ' + (Math.floor(i / 3) + 1) + ' 季度</small></button>';
      }
    } else {
      for (i = 0; i < 12; i++) {
        var y = s.decadeBase + i;
        var note = y === thisYear ? '今年' : y === thisYear - 1 ? '去年' : y > thisYear ? '未来' : '完整年度';
        items += '<button data-y="' + y + '" class="' + (String(y) === String(activeVal) ? 'on' : '') +
          (y > thisYear + 1 ? ' future' : '') + '">' + y + '<small>' + note + '</small></button>';
      }
    }
    return topHTML() +
      '<div class="cal-nav">' +
      '<button class="cal-arrow" data-a="' + prev + '">' + chevron('l') + '</button>' +
      '<div class="cal-nav-title">' + navTitle + '</div>' +
      '<button class="cal-arrow" data-a="' + next + '">' + chevron('r') + '</button>' +
      (s.jump ? '<button class="cal-today-btn" data-a="back">返回日历</button>' : '') +
      '</div>' +
      '<div class="cal-picker">' + items + '</div>' + quickHTML() +
      '<div class="cal-foot-note"><span>' + (isMonth ? '选择统计的自然月（1 日 — 月末）' : '选择统计的完整年度') + '</span></div>';
  }
  function render() {
    if (!state || !panel) return;
    panel.innerHTML = state.view === 'grid' ? gridHTML() : pickerHTML();
    state.dir = 0;
  }

  /* ---------------- 交互 ---------------- */
  function applyQuick(k) {
    var s = state, now = new Date(), t = iso(now);
    var ago = function (n) { return iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n)); };
    var monthVal = function (off) { var d = new Date(now.getFullYear(), now.getMonth() + off, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
    var monthRange = function (off) {
      var d = new Date(now.getFullYear(), now.getMonth() + off, 1);
      return { from: iso(d), to: iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)) };
    };
    if (s.mode === 'day') {
      if (k === 'today') s.value = t;
      else if (k === 'yest') s.value = ago(1);
      else if (k === 'week') s.value = ago(7);
      else if (k === 'mfirst') s.value = iso(new Date(now.getFullYear(), now.getMonth(), 1));
      else return;
      var d1 = parse(s.value); s.cursor = { y: d1.getFullYear(), m: d1.getMonth() };
      render(); finishSoon(); return;
    }
    if (s.mode === 'range') {
      var r = null;
      if (k === '7d') r = { from: ago(6), to: t };
      else if (k === 'month') r = monthRange(0);
      else if (k === 'lastm') r = monthRange(-1);
      else if (k === 'quarter') { var a = new Date(now.getFullYear(), now.getMonth() - 2, 1); r = { from: iso(a), to: t }; }
      else if (k === 'year') r = { from: now.getFullYear() + '-01-01', to: t };
      else if (k === 'clear') r = { from: '', to: '' };
      else return;
      s.from = r.from; s.to = r.to;
      var anchor = s.to || s.from || t, d2 = parse(anchor);
      s.cursor = { y: d2.getFullYear(), m: d2.getMonth() };
      render(); return;
    }
    if (s.mode === 'month') {
      if (k === 'thism') s.value = monthVal(0);
      else if (k === 'lastm') s.value = monthVal(-1);
      else if (k === 'nextm') s.value = monthVal(1);
      else if (k === 'lasty') s.value = monthVal(-12);
      else return;
      s.mYear = Number(s.value.split('-')[0]);
      s.decadeBase = Math.floor(s.mYear / 10) * 10;
      render(); finishSoon(); return;
    }
    if (s.mode === 'year') {
      if (k === 'thisy') s.value = String(now.getFullYear());
      else if (k === 'lasty') s.value = String(now.getFullYear() - 1);
      else if (k === 'y2') s.value = String(now.getFullYear() - 2);
      else return;
      s.decadeBase = Math.floor(Number(s.value) / 10) * 10;
      render(); finishSoon();
    }
  }
  function onClick(e) {
    var s = state; if (!s) return;
    var q = e.target.closest('[data-q]');
    if (q) { applyQuick(q.getAttribute('data-q')); return; }

    var dateBtn = e.target.closest('[data-date]');
    if (dateBtn) {
      var d = dateBtn.getAttribute('data-date'), dt = parse(d);
      var isOther = !!dateBtn.closest('.cal-cell.other');
      if (s.mode === 'day') {
        s.value = d;
        if (isOther) s.cursor = { y: dt.getFullYear(), m: dt.getMonth() };
        render(); finishSoon();
      } else if (s.mode === 'range') {
        if (!s.from || s.to || d < s.from) { s.from = d; s.to = ''; }
        else s.to = d;
        if (isOther) s.cursor = { y: dt.getFullYear(), m: dt.getMonth() };
        render();
      } else if (s.mode === 'month') {
        s.value = d.slice(0, 7); render(); finishSoon();
      }
      return;
    }
    var mb = e.target.closest('[data-m]');
    if (mb) {
      var mv = mb.getAttribute('data-m');
      if (s.jump) {
        var p = mv.split('-'); s.cursor = { y: Number(p[0]), m: Number(p[1]) - 1 };
        s.view = 'grid'; s.jump = false; s.dir = 'r'; render();
      } else { s.value = mv; render(); finishSoon(); }
      return;
    }
    var yb = e.target.closest('[data-y]');
    if (yb) { s.value = yb.getAttribute('data-y'); render(); finishSoon(); return; }

    var a = e.target.closest('[data-a]'); if (!a) return;
    var act = a.getAttribute('data-a');
    if (act === 'cancel' || act === 'done') { if (act === 'done') done(); else close(); return; }
    if (act === 'prev') { s.cursor = shiftMonth(s.cursor.y, s.cursor.m, -1); s.dir = 'l'; render(); return; }
    if (act === 'next') { s.cursor = shiftMonth(s.cursor.y, s.cursor.m, 1); s.dir = 'r'; render(); return; }
    if (act === 'today') {
      var n = new Date(); s.cursor = { y: n.getFullYear(), m: n.getMonth() };
      if (s.mode === 'day') { s.value = iso(n); render(); finishSoon(); }
      else { s.dir = 'r'; render(); }
      return;
    }
    if (act === 'ym') { s.view = 'months'; s.jump = true; s.mYear = s.cursor.y; render(); return; }
    if (act === 'back') { s.view = 'grid'; s.jump = false; s.dir = 'l'; render(); return; }
    if (act === 'mpy') { s.mYear--; render(); return; }
    if (act === 'mny') { s.mYear++; render(); return; }
    if (act === 'dpy') { s.decadeBase -= 10; render(); return; }
    if (act === 'dny') { s.decadeBase += 10; render(); return; }
  }

  global.Cal = {
    pickDay: function (o) { o = o || {}; o.mode = 'day'; open(o); },
    pickRange: function (o) { o = o || {}; o.mode = 'range'; open(o); },
    pickMonth: function (o) { o = o || {}; o.mode = 'month'; open(o); },
    pickYear: function (o) { o = o || {}; o.mode = 'year'; open(o); },
    close: close
  };
})(window);
