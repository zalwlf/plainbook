/* ==========================================================
   简记 · 通用 UI 与可视化组件 ui.js
   纯原生 SVG / HTML 图表，无外部依赖
   报表导出已迁至 export.js（自建 Canvas → PDF / PNG / CSV），
   不再使用 window.print()（移动端不可用）。
   ========================================================== */
(function (global) {
  'use strict';
  var esc = global.U.esc;

  /* ---------- Toast ---------- */
  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2100);
  }

  /* ---------- 底部弹层（显式状态机，关闭后彻底移出布局） ---------- */
  var sheetTimer = null;
  function sheet(html, onMount) {
    var mask = document.getElementById('mask'), el = document.getElementById('sheet');
    if (!mask || !el) { console.warn('缺少 #mask / #sheet 容器'); return; }
    clearTimeout(sheetTimer);
    el.style.display = '';
    el.innerHTML = '<div class="sheet-handle"></div>' + html;
    void el.offsetHeight;                 /* 强制重排，确保过渡从关闭态启动 */
    mask.classList.add('show'); el.classList.add('show');
    if (onMount) onMount(el);
  }
  function closeSheet() {
    var mask = document.getElementById('mask'), el = document.getElementById('sheet');
    if (mask) mask.classList.remove('show');
    if (el) el.classList.remove('show');
    clearTimeout(sheetTimer);
    sheetTimer = setTimeout(function () {
      /* 动画结束后兜底：若期间没有重新打开，彻底隐藏并清空，杜绝残影/挡点击 */
      if (el && !el.classList.contains('show')) { el.style.display = 'none'; el.innerHTML = ''; }
    }, 430);
  }

  /* ---------- 居中弹窗 ---------- */
  function modal(html, onMount) {
    var mask = document.getElementById('modal-mask'), el = document.getElementById('modal-box');
    if (!mask || !el) return;
    el.innerHTML = html;
    mask.classList.add('show'); el.classList.add('show');
    if (onMount) onMount(el);
  }
  function closeModal() {
    var mask = document.getElementById('modal-mask'), el = document.getElementById('modal-box');
    if (mask) mask.classList.remove('show');
    if (el) el.classList.remove('show');
  }
  function confirmBox(title, msg, onOk) {
    modal(
      '<div style="padding:26px 24px 20px;text-align:center">' +
      '<div style="font-size:17px;font-weight:700;margin-bottom:8px">' + esc(title) + '</div>' +
      '<div style="font-size:13.5px;color:var(--text-2);line-height:1.6">' + esc(msg) + '</div></div>' +
      '<div style="display:flex;gap:10px;padding:0 20px 22px">' +
      '<button class="btn btn-block" data-act="cancel">取消</button>' +
      '<button class="btn btn-block btn-danger" data-act="ok">确定</button></div>',
      function (el) {
        el.querySelector('[data-act=cancel]').onclick = closeModal;
        el.querySelector('[data-act=ok]').onclick = function () { closeModal(); onOk && onOk(); };
      }
    );
  }

  /* ---------- 环形图（多段） ---------- */
  function donut(segments, centerHTML, opts) {
    opts = opts || {};
    var size = opts.size || 188, stroke = opts.stroke || 20;
    var r = (size - stroke) / 2 - 3, cx = size / 2, c = 2 * Math.PI * r;
    var total = segments.reduce(function (s, x) { return s + (x.value || 0); }, 0);
    var gap = segments.length > 1 ? 3 : 0;
    var offset = 0, arcs = '';
    if (total > 0) {
      segments.forEach(function (s) {
        var len = c * (s.value / total);
        var visible = Math.max(len - gap, 0.6);
        arcs += '<circle cx="' + cx + '" cy="' + cx + '" r="' + r + '" fill="none" stroke="' + (s.color || '#007AFF') +
          '" stroke-width="' + stroke + '" stroke-dasharray="' + visible.toFixed(2) + ' ' + (c - visible).toFixed(2) +
          '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 ' + cx + ' ' + cx + ')"></circle>';
        offset += len;
      });
    }
    return '<div class="donut-wrap" style="width:' + size + 'px;max-width:100%;margin:0 auto;position:relative">' +
      '<svg width="100%" viewBox="0 0 ' + size + ' ' + size + '" style="display:block">' +
      '<circle cx="' + cx + '" cy="' + cx + '" r="' + r + '" fill="none" stroke="#EFEFF4" stroke-width="' + stroke + '"></circle>' +
      arcs + '</svg>' +
      '<div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center">' +
      centerHTML + '</div></div>';
  }

  /* ---------- 排行榜条形 ---------- */
  function rankHTML(list, opts) {
    opts = opts || {};
    if (!list.length) return '<div class="empty"><div class="e-icon">📊</div><p>当前筛选条件下暂无数据</p></div>';
    var max = list[0].value || 1, limit = opts.limit || 6;
    return '<div class="rank-list">' + list.slice(0, limit).map(function (it, i) {
      var w = Math.max(4, (it.value / max) * 100);
      return '<div class="rank-item">' +
        '<div class="rank-ico" style="background:' + esc(it.color || '#007AFF') + '1F">' + esc(it.icon || '🏷️') + '</div>' +
        '<div class="rank-body">' +
          '<div class="rank-line"><span class="rank-name">' + esc(it.name) + '</span>' +
          '<span class="rank-val mono-num">' + global.U.money(it.value) + '</span></div>' +
          '<div class="rank-track"><div class="rank-fill" style="width:' + w.toFixed(1) + '%;background:' + esc(it.color || '#007AFF') + '"></div></div>' +
        '</div>' +
        '<div class="rank-no">' + (i + 1) + '</div>' +
      '</div>';
    }).join('') + '</div>';
  }

  /* ---------- 月度收支迷你柱图 ---------- */
  function monthChartHTML(data) {
    if (!data || !data.length) return '<div class="empty"><p>暂无数据</p></div>';
    var max = Math.max.apply(null, data.map(function (d) { return Math.max(d.income, d.expense); })) || 1;
    return '<div class="mchart">' + data.map(function (d) {
      var hi = Math.max(3, (d.income / max) * 100), he = Math.max(3, (d.expense / max) * 100);
      return '<div class="mchart-col">' +
        '<div class="mchart-bars">' +
          '<div class="mchart-bar in" style="height:' + hi.toFixed(1) + '%" title="收入 ' + global.U.money(d.income) + '"></div>' +
          '<div class="mchart-bar out" style="height:' + he.toFixed(1) + '%" title="支出 ' + global.U.money(d.expense) + '"></div>' +
        '</div><div class="mchart-label">' + global.U.monthCN(d.month) + '</div></div>';
    }).join('') + '</div>' +
    '<div class="mchart-legend"><span><i class="dot in"></i>收入</span><span><i class="dot out"></i>支出</span></div>';
  }

  /* ---------- 图片压缩为 dataURL ---------- */
  function readImage(file, cb) {
    if (!file || !/^image\//.test(file.type)) { cb(null); return; }
    var reader = new FileReader();
    reader.onload = function (e) {
      var img = new Image();
      img.onload = function () {
        var maxSide = 880, w = img.width, h = img.height;
        var scale = Math.min(1, maxSide / Math.max(w, h));
        w = Math.round(w * scale); h = Math.round(h * scale);
        var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        try { cb(cv.toDataURL('image/jpeg', 0.72)); } catch (err) { cb(e.target.result); }
      };
      img.onerror = function () { cb(e.target.result); };
      img.src = e.target.result;
    };
    reader.onerror = function () { cb(null); };
    reader.readAsDataURL(file);
  }

  /* ---------- 密码明文切换 ----------
     事件委托：任何页面里点 .pw-eye 按钮都切换对应输入框的可见性，按钮自身切换图标。 */
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-pw-eye]');
    if (!btn) return;
    var input = document.getElementById(btn.getAttribute('data-pw-eye'));
    if (!input) return;
    var show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.textContent = show ? '🙈' : '👁';
    btn.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
  });

  global.UI = {
    toast: toast, sheet: sheet, closeSheet: closeSheet, modal: modal, closeModal: closeModal,
    confirm: confirmBox, donut: donut, rankHTML: rankHTML, monthChartHTML: monthChartHTML,
    readImage: readImage
  };
})(window);
