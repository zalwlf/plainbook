/* ==========================================================
   简记 v2 · 自建导出模块 export.js
   为什么不用 window.print()：
     iOS Safari / 微信内置浏览器对打印预览支持很差甚至不可用，
     且「另存为 PDF」在移动端几乎没有可操作的保存路径。
   本模块方案：
     Canvas 自绘中文 A4 版式（系统字体，无需嵌入字体文件）
       → 每页转 JPEG → 手写极简 PDF 1.4 封装（DCTDecode 图片直嵌）
       → Blob 下载 / Web Share API 移动端分享
     同时提供 PNG 长图（手机相册最实用）与 CSV（可编辑明细）。
   零依赖、离线可用、移动端可用；PDF 内文字为版式图片，不可复制，
   需要可编辑数据请用 CSV。
   ========================================================== */
(function (global) {
  'use strict';

  var PW = 794, PH = 1123;              /* A4 @96dpi 逻辑像素 */
  var SCALE = 1.5;                      /* 输出倍率，兼顾清晰度与体积 */
  var W = Math.round(PW * SCALE), H = Math.round(PH * SCALE);
  var M = 48;                           /* 左右页边距 */
  var PT_W = 595.28, PT_H = 841.89;    /* A4 points，PDF MediaBox */
  var FONT = '"PingFang SC","Microsoft YaHei","Hiragino Sans GB",-apple-system,BlinkMacSystemFont,sans-serif';
  var BLUE = '#007AFF', RED = '#D02C22', GREEN = '#248A3D';
  var TEXT = '#1C1C1E', GRAY = '#8E8E93', SEP = '#E5E5EA', FILL = '#F2F2F7';

  /* ---------------- 通用绘制工具 ---------------- */
  function font(size, weight) { return (weight || 400) + ' ' + size + 'px ' + FONT; }
  function clipText(ctx, s, maxW) {
    s = String(s == null ? '' : s);
    if (ctx.measureText(s).width <= maxW) return s;
    var out = s;
    while (out.length > 1 && ctx.measureText(out + '…').width > maxW) out = out.slice(0, -1);
    return out + '…';
  }
  function txt(ctx, s, x, y, size, color, weight, align, maxW) {
    ctx.font = font(size, weight);
    ctx.fillStyle = color || TEXT;
    ctx.textAlign = align || 'left';
    var str = String(s == null ? '' : s);
    if (maxW) str = clipText(ctx, str, maxW);
    ctx.fillText(str, x, y);
  }
  function rr(ctx, x, y, w, h, r, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }
  function rule(ctx, x, y, w) {
    ctx.strokeStyle = SEP; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y + .5); ctx.lineTo(x + w, y + .5); ctx.stroke();
  }
  function cell(v, color, bold) { return { v: v, color: color, bold: bold }; }

  /* 表头 + 斑马纹表格；返回表格底部 y */
  function table(ctx, x, y, w, headers, rows, ratios, aligns) {
    var rh = 26, hh = 28;
    var cols = ratios.map(function (r) { return w * r; });
    rr(ctx, x, y, w, hh, 6, FILL);
    var cx = x + 10;
    headers.forEach(function (h, i) {
      var right = aligns[i] === 'right';
      txt(ctx, h, right ? cx + cols[i] - 10 : cx, y + hh / 2, 10.5, GRAY, 650, right ? 'right' : 'left', cols[i] - 16);
      cx += cols[i];
    });
    y += hh;
    rows.forEach(function (row, ri) {
      if (ri % 2 === 1) { ctx.fillStyle = '#FAFAFC'; ctx.fillRect(x, y, w, rh); }
      var c = x + 10;
      row.forEach(function (item, i) {
        var v = item && typeof item === 'object' ? item.v : item;
        var col = item && item.color ? item.color : TEXT;
        var bold = item && item.bold ? 700 : 400;
        var right = aligns[i] === 'right';
        txt(ctx, v, right ? c + cols[i] - 10 : c, y + rh / 2, 10.5, col, bold, right ? 'right' : 'left', cols[i] - 16);
        c += cols[i];
      });
      rule(ctx, x, y + rh, w);
      y += rh;
    });
    return y;
  }
  function section(ctx, y, title) {
    ctx.fillStyle = BLUE; ctx.fillRect(M, y - 11, 3, 15);
    txt(ctx, title, M + 12, y - 3, 13.5, TEXT, 700);
    return y + 18;
  }
  function newPage() {
    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, PW, PH);
    ctx.textBaseline = 'middle';
    return { canvas: cv, ctx: ctx };
  }
  function header(ctx, famName, count, pageNo, total, now) {
    ctx.fillStyle = BLUE; ctx.fillRect(0, 0, PW, 6);
    txt(ctx, famName + ' · 记账报告', M, 48, 23, TEXT, 750, 'left', PW - M * 2 - 130);
    txt(ctx, '简记 Family Ledger', PW - M, 48, 11, GRAY, 650, 'right');
    txt(ctx, '生成时间 ' + now + '　|　共 ' + count + ' 笔账目　|　第 ' + pageNo + ' / ' + total + ' 页', M, 79, 10.5, GRAY);
    rule(ctx, M, 98, PW - M * 2);
  }
  function footer(ctx, pageNo, total) {
    rule(ctx, M, PH - 56, PW - M * 2);
    txt(ctx, '本报告按当前筛选条件自动生成', M, PH - 38, 9.5, GRAY);
    txt(ctx, '第 ' + pageNo + ' / ' + total + ' 页', PW - M, PH - 38, 9.5, GRAY, 650, 'right');
  }
  function nowString() {
    var d = new Date(), p = function (n) { return n < 10 ? '0' + n : n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
      p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function condText(f) {
    var U = global.U;
    var t = U.typeText(f.type || 'all');
    var r = U.rangeText(f);
    var m = '全部成员';
    if (f.memberId && f.memberId !== 'all') {
      var mm = global.Model.member(f.memberId);
      m = mm ? mm.name : '未知成员';
    }
    return '类型：' + t + '　|　时间：' + r + '　|　成员：' + m;
  }

  /* ---------------- 报表分页绘制 ---------------- */
  var PER_PAGE = 32;
  function render(cfg) {
    var U = global.U, Model = global.Model;
    var fam = cfg.family || {}, f = cfg.filter || {}, records = cfg.records || [];
    /* 汇总数字一律来自服务端统计接口（cfg.stats），前端不重算口径 */
    var st = cfg.stats || {};
    var sm = st.summary || { income: 0, expense: 0, net: 0, count: records.length };
    var out = st.expense || [], inn = st.income || [];
    var now = nowString();
    var total = 1 + Math.ceil(records.length / PER_PAGE);
    var pages = [];

    /* ---- 第 1 页：汇总 ---- */
    var p = newPage(), ctx = p.ctx;
    header(ctx, fam.name || '家庭', records.length, 1, total, now);
    rr(ctx, M, 118, PW - M * 2, 46, 10, FILL);
    txt(ctx, '筛选条件', M + 14, 133, 10, GRAY, 650);
    txt(ctx, condText(f), M + 14, 152, 11.5, TEXT, 600, 'left', PW - M * 2 - 28);

    var y = section(ctx, 196, '一、收支汇总');
    var cw = (PW - M * 2 - 3 * 11) / 4;
    [['总收入', sm.income, GREEN], ['总支出', sm.expense, RED],
     ['净结余', sm.net, sm.net < 0 ? RED : TEXT], ['账目笔数', sm.count + ' 笔', TEXT]
    ].forEach(function (k, i) {
      var x = M + i * (cw + 11);
      rr(ctx, x, y, cw, 68, 11, '#FFFFFF', SEP);
      txt(ctx, k[0], x + 12, y + 21, 10.5, GRAY, 600);
      txt(ctx, typeof k[1] === 'number' ? U.money(k[1]) : k[1], x + 12, y + 46, 17, k[2], 750, 'left', cw - 22);
    });
    y += 92;

    y = section(ctx, y, '二、按标签汇总（支出 / 收入 Top）');
    var tagRows = out.slice(0, 8).map(function (t) {
      return [t.name, '支出', U.money(t.value), (t.ratio * 100).toFixed(1) + '%'];
    }).concat(inn.slice(0, 4).map(function (t) {
      return [t.name, '收入', U.money(t.value), (t.ratio * 100).toFixed(1) + '%'];
    }));
    if (!tagRows.length) tagRows.push([['当前筛选下暂无标签数据', '', '', '']][0]);
    y = table(ctx, M, y, PW - M * 2, ['标签', '类型', '金额', '占比'], tagRows,
      [.42, .16, .26, .16], ['left', 'left', 'right', 'right']) + 16;

    y = section(ctx, y, '三、按家庭成员汇总');
    var memRows = (st.members || []).map(function (row) {
      return [row.member.name, row.count + ' 笔', U.money(row.income), U.money(row.expense), U.money(row.net)];
    });
    if (!memRows.length) memRows.push(['暂无成员', '', '', '', '']);
    y = table(ctx, M, y, PW - M * 2, ['成员', '笔数', '收入', '支出', '净额'], memRows,
      [.22, .14, .22, .22, .20], ['left', 'right', 'right', 'right', 'right']) + 14;

    if (!records.length) {
      rr(ctx, M, y + 6, PW - M * 2, 60, 10, FILL);
      txt(ctx, '当前筛选条件下暂无账目，明细页为空。', M + 16, y + 36, 12, GRAY, 600);
    } else {
      txt(ctx, '账目明细共 ' + records.length + ' 笔，见后续 ' + (total - 1) + ' 页。', M, y + 22, 11, GRAY, 600);
    }
    footer(ctx, 1, total);
    pages.push(p);

    /* ---- 第 2 页起：明细 ---- */
    for (var i = 0, no = 2; i < records.length; i += PER_PAGE, no++) {
      var dp = newPage(), dc = dp.ctx;
      header(dc, fam.name || '家庭', records.length, no, total, now);
      var dy = section(dc, 138, '四、账目明细' + (no > 2 ? '（续）' : ''));
      var rows = records.slice(i, i + PER_PAGE).map(function (r) {
        var t = Model.tag(r.tagId) || {}, m = Model.member(r.memberId) || {};
        return [r.date, r.type === 'income' ? '收入' : '支出', t.name || '—', m.name || '—', r.note || '',
          cell((r.type === 'income' ? '+' : '−') + U.money(r.amount), r.type === 'income' ? GREEN : RED, true)];
      });
      table(dc, M, dy, PW - M * 2, ['日期', '类型', '标签', '成员', '备注', '金额'], rows,
        [.15, .09, .16, .14, .28, .18], ['left', 'left', 'left', 'left', 'left', 'right']);
      footer(dc, no, total);
      pages.push(dp);
    }

    return pages.map(function (pg) {
      var url = pg.canvas.toDataURL('image/jpeg', 0.84);
      return { canvas: pg.canvas, jpeg: dataURLToBytes(url), width: pg.canvas.width, height: pg.canvas.height };
    });
  }

  /* ---------------- 极简 PDF 1.4 封装 ---------------- */
  function dataURLToBytes(url) {
    var b64 = String(url).split(',')[1] || '';
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function concatBytes(chunks, total) {
    var out = new Uint8Array(total), pos = 0;
    chunks.forEach(function (c) { out.set(c, pos); pos += c.length; });
    return out;
  }
  function pad10(n) { return ('0000000000' + n).slice(-10); }

  /* pages: [{jpeg:Uint8Array,width,height}]；返回 PDF 全部字节，可在 Node 中直接测结构 */
  function buildPDFBytes(pages) {
    var chunks = [], length = 0, offsets = {};
    function pushStr(s) {
      var b = new Uint8Array(s.length);
      for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255;
      chunks.push(b); length += b.length;
    }
    function pushBytes(b) { chunks.push(b); length += b.length; }
    function obj(id, body) { offsets[id] = length; pushStr(id + ' 0 obj\n' + body + '\nendobj\n'); }

    pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    var n = pages.length, kids = [], i;
    for (i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Count ' + n + ' /Kids [' + kids.join(' ') + '] >>');

    for (i = 0; i < n; i++) {
      var pg = pages[i], pageId = 3 + i * 3, contentId = pageId + 1, imageId = pageId + 2;
      var stream = 'q\n' + PT_W + ' 0 0 ' + PT_H + ' 0 0 cm\n/Im0 Do\nQ\n';
      obj(pageId, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PT_W + ' ' + PT_H + '] ' +
        '/Resources << /ProcSet [/PDF /ImageC] /XObject << /Im0 ' + imageId + ' 0 R >> >> ' +
        '/Contents ' + contentId + ' 0 R >>');
      obj(contentId, '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream');
      offsets[imageId] = length;
      pushStr(imageId + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + pg.width +
        ' /Height ' + pg.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 ' +
        '/Filter /DCTDecode /Length ' + pg.jpeg.length + ' >>\nstream\n');
      pushBytes(pg.jpeg);
      pushStr('\nendstream\nendobj\n');
    }

    var maxId = 2 + n * 3, xrefPos = length;
    pushStr('xref\n0 ' + (maxId + 1) + '\n0000000000 65535 f \n');
    for (i = 1; i <= maxId; i++) pushStr(pad10(offsets[i] || 0) + ' 00000 n \n');
    pushStr('trailer\n<< /Size ' + (maxId + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n');
    return concatBytes(chunks, length);
  }
  function buildPDF(pages) { return new Blob([buildPDFBytes(pages)], { type: 'application/pdf' }); }

  /* ---------------- PNG 长图 / CSV ---------------- */
  function dataURLToBlob(url) { return new Blob([dataURLToBytes(url)], { type: 'image/png' }); }
  function buildPNG(pages, cb) {
    var limit = 8;
    var use = pages.slice(0, limit);
    var long = document.createElement('canvas');
    long.width = W; long.height = H * use.length;
    var c = long.getContext('2d');
    c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, long.width, long.height);
    use.forEach(function (pg, i) { c.drawImage(pg.canvas, 0, i * H); });
    if (long.toBlob) long.toBlob(function (b) { cb(b || dataURLToBlob(long.toDataURL('image/png'))); }, 'image/png');
    else cb(dataURLToBlob(long.toDataURL('image/png')));
  }
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function buildCSV(cfg) {
    var Model = global.Model, rows = [['日期', '类型', '标签', '成员', '备注', '金额(元)', '家庭']];
    (cfg.records || []).forEach(function (r) {
      var t = Model.tag(r.tagId) || {}, m = Model.member(r.memberId) || {};
      rows.push([r.date, r.type === 'income' ? '收入' : '支出', t.name || '', m.name || '',
        r.note || '', (r.type === 'income' ? '' : '-') + Number(r.amount).toFixed(2), cfg.family.name]);
    });
    var csv = '\ufeff' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
    return new Blob([csv], { type: 'text/csv;charset=utf-8' });
  }

  /* ---------------- 交付：移动端系统分享 / 桌面下载 ---------------- */
  function filename(cfg, ext) {
    var d = new Date(), p = function (n) { return n < 10 ? '0' + n : n; };
    var name = String((cfg.family || {}).name || '家庭').replace(/[\\/:*?"<>|\s]+/g, '_');
    return '简记_' + name + '_' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '.' + ext;
  }
  function deliver(blob, name) {
    var url = URL.createObjectURL(blob);
    var mobile = /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent || '');
    if (mobile && navigator.share && navigator.canShare && typeof File !== 'undefined') {
      try {
        var file = new File([blob], name, { type: blob.type });
        if (navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: name }).catch(function () { download(url, name); });
          return 'share';
        }
      } catch (e) { /* 降级到下载 */ }
    }
    download(url, name);
    return 'download';
  }
  function download(url, name) {
    var a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { if (a.parentNode) a.parentNode.removeChild(a); }, 1200);
    /* 延迟回收，避免移动端分享/预览还没读完就失效 */
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 120000);
  }

  global.Exporter = {
    render: render, buildPDFBytes: buildPDFBytes, buildPDF: buildPDF,
    buildPNG: buildPNG, buildCSV: buildCSV,
    filename: filename, deliver: deliver,
    pageLimitPNG: 8, perPage: PER_PAGE
  };
})(typeof window !== 'undefined' ? window : globalThis);
