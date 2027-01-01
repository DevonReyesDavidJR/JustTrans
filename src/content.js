// Chạy trong trang truyện: lên lịch dịch, vẽ lớp chữ và bảng điều khiển.
(() => {
  const MT = (globalThis.MT ||= {});
  if (MT.page) return;

  const pages = new Map(); // phần tử ảnh -> trang
  const MAX = 3; // số lượt dịch chạy cùng lúc
  let groups = [];
  let on = false, showing = true, running = 0, limit = MAX, pauseUntil = 0, slowUntil = 0;
  let fatal = null, dirty = true, groupSize = 0, epoch = 0, lastScroll = 0, capturing = false, lastShotKey = '';

  /* ---------- Giao diện ---------- */
  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483000;pointer-events:none';
  // Đóng kín để mã của trang web không đọc được nội dung đã dịch.
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    .page{position:absolute;overflow:visible}
    .t{position:absolute;display:flex;align-items:center;justify-content:center;text-align:center;box-sizing:border-box;
       font-family:"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-weight:600;line-height:1.22;overflow-wrap:break-word}
    .c{position:absolute}
    .again{position:absolute;top:12px;left:12px}
    .panel{position:fixed;right:16px;bottom:16px;display:flex;flex-direction:column;gap:8px;max-width:280px;padding:10px 12px;border-radius:10px;
       background:#1d1f24;color:#f1f2f4;font:13px/1.4 "Segoe UI",Roboto,Arial,sans-serif;pointer-events:auto;box-shadow:0 4px 16px rgba(0,0,0,.35)}
    .row{display:flex;gap:6px;align-items:center}
    .msg{font-variant-numeric:tabular-nums}
    .err{color:#ffb4a8}
    button{font:600 13px/1 "Segoe UI",Roboto,Arial,sans-serif;padding:8px 10px;border:0;border-radius:6px;background:#363a43;color:#f1f2f4;cursor:pointer;pointer-events:auto}
    button:hover{background:#454a55}
    button:focus-visible{outline:2px solid #8ab4ff;outline-offset:2px}
    [hidden]{display:none!important}
  </style><div class="layer"></div>
  <div class="panel" role="region" aria-label="JustTrans"><div class="msg" role="status"></div><div class="err" role="alert" hidden></div>
  <div class="row"><button class="view"></button><button class="run"></button><button class="opt" hidden>Mở cài đặt</button></div></div>`;
  const $ = (s) => root.querySelector(s);
  const layer = $('.layer'), panel = $('.panel');

  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const render = () => {
    const list = [...pages.values()];
    const done = list.filter((p) => p.done).length;
    const wait = Math.ceil((pauseUntil - Date.now()) / 1000);
    setText($('.msg'), !list.length ? 'Không thấy ảnh truyện trên trang này.'
      : `Đã dịch ${done}/${list.length} ảnh` + (on && wait > 0 ? `, chờ hạn mức ${wait} giây` : on && running ? ', đang dịch…' : ''));
    setText($('.view'), showing ? 'Xem bản gốc' : 'Xem bản dịch');
    setText($('.run'), on ? 'Dừng' : 'Tiếp tục');
    $('.err').hidden = !fatal;
    setText($('.err'), fatal?.text || '');
    $('.opt').hidden = fatal?.kind !== 'key';
  };

  const fit = (box, w) => {
    const span = box.firstChild;
    // Không to hơn chữ gốc, để không lấn thêm vào tranh.
    let lo = 9, hi = Math.max(11, Math.min(40, w * box.dataset.size));
    const ok = (s) => { box.style.fontSize = s + 'px'; return span.offsetHeight <= box.clientHeight && span.scrollWidth <= box.clientWidth; };
    if (ok(hi)) return;
    for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
    ok(lo);
  };

  const place = () => {
    if (!host.isConnected) document.documentElement.append(host);
    const o = host.getBoundingClientRect();
    for (const p of pages.values()) {
      if (!p.view) continue;
      const r = p.el.getBoundingClientRect();
      const seen = r.width > 1 && r.height > 1;
      p.view.hidden = !seen;
      if (!seen) continue;
      const k = [r.left - o.left, r.top - o.top, r.width, r.height].map((v) => Math.round(v * 10) / 10);
      if (p.k === k.join()) continue;
      const resized = !p.k || p.w !== k[2] || p.h !== k[3];
      p.k = k.join(); p.w = k[2]; p.h = k[3];
      p.view.style.cssText = `left:${k[0]}px;top:${k[1]}px;width:${k[2]}px;height:${k[3]}px`;
      if (resized && showing) for (const b of p.view.querySelectorAll('.t')) fit(b, r.width);
    }
  };

  const light = (c) => {
    const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  // Giữ nguyên màu chữ gốc; nếu màu đó dễ chìm vào nền thì thêm quầng mờ quanh chữ.
  const outline = (r) => {
    const f = light(r.fg), weak = !r.solid || [r.bg, r.bg2 || r.bg].some((c) => (Math.max(f, light(c)) + 0.05) / (Math.min(f, light(c)) + 0.05) < 3.5);
    const c = f > 0.35 ? '17,17,17' : '255,255,255';
    return weak ? `;text-shadow:0 0 .1em rgb(${c}),0 0 .16em rgb(${c}),0 0 .24em rgba(${c},.9),0 0 .4em rgba(${c},.7)` : '';
  };

  // Ô đã vẽ thì dùng lại, để khi có thêm câu mới các câu đang đọc không nháy.
  const drawPage = (p) => {
    const old = p.nodes || new Map();
    p.nodes = new Map();
    p.view?.remove();
    p.view = document.createElement('div');
    p.view.className = 'page';
    p.k = null;
    // Mọi miếng che nằm dưới mọi chữ, để miếng che này không đè lên bản dịch của ô bên cạnh.
    const covers = document.createElement('div'), texts = document.createElement('div');
    p.view.append(covers, texts);
    for (const r of p.regions) {
      const key = [r.x, r.y, r.w, r.h, r.vi, r.patch].join();
      if (old.has(key)) { const n = old.get(key); p.nodes.set(key, n); covers.append(n[0]); texts.append(n[1]); continue; }
      const cover = document.createElement('div');
      cover.className = 'c';
      cover.style.cssText = `left:${r.at.x * 100}%;top:${r.at.y * 100}%;width:${r.at.w * 100}%;height:${r.at.h * 100}%;` + `background:url(${r.patch}) 0 0/100% 100% no-repeat`;
      const b = document.createElement('div'), s = document.createElement('span');
      b.className = 't';
      b.dataset.size = r.size;
      s.textContent = r.vi;
      b.append(s);
      // Chữ trên tranh không có khung nên được rộng thêm hai bên, đỡ phải thu nhỏ.
      const x = !r.solid ? Math.max(0, r.x - r.w * 0.2) : r.x, w = !r.solid ? Math.min(1 - x, r.w * 1.4) : r.w;
      b.style.cssText = `left:${x * 100}%;top:${r.y * 100}%;width:${w * 100}%;height:${r.h * 100}%;` + `color:rgb(${r.fg.join()})` + outline(r);
      covers.append(cover);
      texts.append(b);
      p.nodes.set(key, [cover, b]);
    }
    if (p.error) {
      const b = document.createElement('button');
      b.className = 'again';
      b.textContent = p.error === 'blocked' ? (p.regions.length ? 'AI từ chối một phần ảnh này. Thử lại' : 'AI từ chối ảnh này. Thử lại') : 'Chưa dịch được. Thử lại';
      if (p.reason) b.title = 'Gemini báo: ' + p.reason;
      b.onclick = () => { p.group.state = 'idle'; p.group.tries = 0; p.group.fresh = true; for (const q of p.group.pages) { q.error = null; drawPage(q); } tick(); };
      p.view.append(b);
    }
    layer.append(p.view);
    place();
  };

  /* ---------- Danh sách ảnh ---------- */
  const drop = (p) => {
    p.view?.remove();
    pages.delete(p.el);
    p.group.pages = p.group.pages.filter((q) => q !== p);
  };

  const scan = () => {
    dirty = false;
    const found = MT.findPages();
    const seen = new Set(found.map((f) => f.el));
    for (const p of [...pages.values()]) {
      const f = seen.has(p.el) && found.find((x) => x.el === p.el);
      if (!f) { if (!p.el.isConnected || !MT.imageUrl(p.el)) drop(p); continue; }
      if (f.url === p.url) { p.lazy = f.lazy; continue; }
      if (p.lazy) { p.url = f.url; p.lazy = f.lazy; } // cùng một ảnh, vừa được trang tải vào
      else drop(p); // trang thay ảnh khác vào chỗ cũ
    }
    if (!groupSize) {
      const ratios = found.filter((f) => f.el.naturalWidth >= 200).map((f) => f.el.naturalHeight / f.el.naturalWidth).sort((a, b) => a - b);
      const mid = ratios[ratios.length >> 1] || 1.5;
      if (found.length) groupSize = Math.max(1, Math.min(6, Math.round(6 / mid)));
    }
    let cur = null;
    for (const f of found) {
      if (pages.has(f.el)) { cur = null; continue; }
      const p = { el: f.el, url: f.url, lazy: f.lazy, regions: [], done: false };
      if (!cur || cur.pages.length >= groupSize) { cur = { id: ++epoch, pages: [], state: 'idle', tries: 0, retryAt: 0 }; groups.push(cur); }
      cur.pages.push(p);
      p.group = cur;
      pages.set(f.el, p);
    }
    const order = new Map(found.map((f, i) => [f.el, i]));
    const at = (p) => order.get(p.el) ?? p.index ?? 0;
    for (const p of pages.values()) p.index = at(p);
    groups = groups.filter((g) => g.pages.length).sort((a, b) => a.pages[0].index - b.pages[0].index);
  };

  /* ---------- Dịch ---------- */
  const send = async (m) => {
    try { return (await chrome.runtime.sendMessage(m)) || { ok: false, kind: 'network' }; } catch (e) {
      if (!chrome.runtime?.id) { stop('Extension vừa được cập nhật. Hãy tải lại trang.'); }
      return { ok: false, kind: 'network', message: String(e) };
    }
  };

  const stop = (text, kind = 'stop') => { on = false; fatal = text ? { text, kind } : null; };

  const contextBefore = (g) => groups.slice(0, groups.indexOf(g)).flatMap((x) => x.pages).flatMap((p) => p.regions).slice(-10).map(({ src, who, vi }) => ({ src, who, vi }));

  // Trả về true khi lỗi này áp dụng cho cả chương, không phải riêng nhóm ảnh.
  const globalError = (r) => {
    if (r.kind === 'key') return stop('Gemini không nhận API key. Kiểm tra lại key trong phần cài đặt.', 'key'), true;
    if (r.kind === 'quota') return stop('Đã hết lượt miễn phí hôm nay. Phần đã dịch vẫn xem được. Google làm mới hạn mức vào khoảng 14–15 giờ mỗi ngày, giờ Việt Nam.', 'quota'), true;
    if (r.kind === 'rate') {
      limit = 1; slowUntil = Date.now() + 120000;
      pauseUntil = Math.max(pauseUntil, Date.now() + Math.max(3000, r.retryMs) + 500);
      return true;
    }
    return false;
  };

  const fromPage = async (url) => {
    if (!/^(blob:|data:)/.test(url) && new URL(url).origin !== location.origin) return null;
    try {
      const b = await (await fetch(url)).blob();
      if (!b.type.startsWith('image/')) return null;
      return await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(b); });
    } catch { return null; }
  };

  const parts = new Map();
  let jobs = 0;
  const runGroup = async (g) => {
    g.state = 'busy';
    running++;
    const batch = [...g.pages], job = `${g.id}.${++jobs}`;
    // Từng phần bản dịch tới trước khi cả lượt xong: vẽ ngay.
    parts.set(job, (list) => {
      if (g.state !== 'busy') return;
      for (const [n, p] of batch.entries()) {
        const add = list.filter((x) => x.img === n);
        if (add.length && pages.get(p.el) === p) {
          if (p.job !== job) { p.job = job; p.regions = []; } // phần còn sót của lần dịch lỗi trước đó
          p.regions = [...p.regions, ...add].sort((a, b) => a.y - b.y);
          drawPage(p);
        }
      }
    });
    const i = groups.indexOf(g);
    const near = (p) => (p && /^https?:/.test(p.url) ? { url: p.url } : null);
    const images = await Promise.all(batch.map(async (p) => (/^https?:/.test(p.url) && !p.data ? { url: p.url } : { dataUrl: p.data || await fromPage(p.url) || 'x' })));
    const r = await send({ type: 'translate', job, fresh: !!g.fresh, images, prev: near(groups[i - 1]?.pages.at(-1)), next: near(groups[i + 1]?.pages[0]), context: contextBefore(g) });
    parts.delete(job);
    running--;
    if (g.state !== 'busy') return; // đã được yêu cầu dịch lại từ đầu
    const live = (p) => pages.get(p.el) === p;
    if (r.ok) {
      g.state = 'done';
      g.fresh = false;
      const retry = [];
      for (const [n, p] of batch.entries()) {
        if (!live(p)) continue;
        if (r.failed.includes(n)) { retry.push(p); continue; }
        p.regions = r.regions.filter((x) => x.img === n);
        const no = (r.blocked || []).find((x) => x.img === n);
        p.error = no ? 'blocked' : null;
        p.reason = no?.reason;
        p.done = true;
        drawPage(p);
      }
      for (const p of retry) {
        // Phần nền không tải được: thử lấy từ chính trang, cuối cùng mới chụp màn hình.
        p.data = p.data ? null : await fromPage(p.url);
        if (p.data) {
          g.pages = g.pages.filter((q) => q !== p);
          p.group = { id: ++epoch, pages: [p], state: 'idle', tries: 0, retryAt: 0 };
          groups.push(p.group);
          dirty = true;
        } else p.shot = [];
      }
    } else if (globalError(r)) g.state = 'idle';
    else if (r.kind !== 'blocked' && ++g.tries < 3) { g.state = 'idle'; g.retryAt = Date.now() + 4000 * g.tries; }
    else { g.state = 'error'; for (const p of batch) if (live(p)) { p.error = r.kind; drawPage(p); } }
    tick();
  };

  const covered = (p, a, b) => {
    let free = b - a;
    for (const [c, d] of p.shot) free -= Math.max(0, Math.min(b, d) - Math.max(a, c));
    return 1 - Math.max(0, free) / (b - a);
  };

  const shoot = async () => {
    if (capturing || document.hidden || Date.now() - lastScroll < 600) return;
    for (const p of pages.values()) {
      if (!p.shot || !p.el.complete || !p.el.naturalWidth) continue;
      const r = p.el.getBoundingClientRect();
      const x = Math.max(0, r.left), y = Math.max(0, r.top);
      const w = Math.min(innerWidth, r.right) - x, h = Math.min(innerHeight, r.bottom) - y;
      if (w < 200 || h < 120) continue;
      const a = (y - r.top) / r.height, b = (y + h - r.top) / r.height;
      const key = `${p.url}|${Math.round(y - r.top)}|${Math.round(r.height)}`;
      if (covered(p, a, b) > 0.85 || key === lastShotKey) continue;
      capturing = true;
      try {
        host.style.visibility = 'hidden'; panel.style.visibility = 'hidden';
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
        const shot = await send({ type: 'capture', rect: { x, y, w, h }, viewW: innerWidth });
        host.style.visibility = ''; panel.style.visibility = '';
        if (!shot.ok) return;
        const t = await send({ type: 'translate', images: [{ dataUrl: shot.dataUrl }], prev: null, next: null, context: contextBefore(p.group) });
        if (!t.ok) { if (!globalError(t)) lastShotKey = key; return; }
        if (pages.get(p.el) !== p) return;
        lastShotKey = key;
        let from = a, to = b;
        for (const q of t.regions) {
          const top = a + q.y * (b - a), bottom = top + q.h * (b - a);
          // Bong bóng bị mép màn hình cắt ngang: để dành cho lần chụp sau.
          if (q.y < 0.01 && a > 0.005) { from = Math.max(from, bottom); continue; }
          if (q.y + q.h > 0.99 && b < 0.995) { to = Math.min(to, top); continue; }
          const n = { ...q, x: (x - r.left + q.x * w) / r.width, w: (q.w * w) / r.width, y: top, h: bottom - top,
            at: { x: (x - r.left + q.at.x * w) / r.width, w: (q.at.w * w) / r.width, y: a + q.at.y * (b - a), h: q.at.h * (b - a) }, size: (q.size * w) / r.width };
          if (!p.regions.some((o) => MT.overlap(o, n) > 0.3)) p.regions.push(n);
        }
        p.shot.push([from, Math.max(from, to)]);
        p.regions.sort((m, n) => m.y - n.y);
        p.done = covered(p, 0, 1) > 0.97;
        drawPage(p);
      } finally { capturing = false; host.style.visibility = ''; panel.style.visibility = ''; }
      return;
    }
  };

  const tick = () => {
    if (dirty) scan();
    if (on && Date.now() > pauseUntil) {
      if (limit < MAX && Date.now() > slowUntil) limit = MAX;
      const view = groups.map((g) => {
        const rs = g.pages.map((p) => [p.el, p.el.getBoundingClientRect()]).filter(([el, r]) => MT.placed(el, r)).map(([, r]) => r);
        return {
          id: g.id, first: Math.min(...g.pages.map((p) => p.index)), last: Math.max(...g.pages.map((p) => p.index)),
          top: rs.length ? Math.min(...rs.map((r) => r.top)) : null, bottom: rs.length ? Math.max(...rs.map((r) => r.bottom)) : null,
          ready: g.state === 'idle' && Date.now() >= g.retryAt,
        };
      });
      for (const id of MT.pickGroups({ groups: view, viewH: innerHeight, limit, running })) runGroup(groups.find((g) => g.id === id));
      shoot();
    }
    place();
    render();
  };

  /* ---------- Điều khiển ---------- */
  const start = (reset) => {
    if (reset) {
      for (const p of pages.values()) { p.view?.remove(); p.view = null; p.regions = []; p.done = false; p.error = null; if (p.shot) p.shot = []; }
      for (const g of groups) { g.state = 'idle'; g.tries = 0; g.retryAt = 0; }
      lastShotKey = '';
    }
    on = true; showing = true; fatal = null; pauseUntil = 0; dirty = true;
    layer.hidden = false; panel.hidden = false;
    tick();
  };
  $('.view').onclick = () => { showing = !showing; layer.hidden = !showing; for (const p of pages.values()) p.k = null; tick(); };
  $('.run').onclick = () => { if (on) { stop(); tick(); } else start(); };
  $('.opt').onclick = () => send({ type: 'openOptions' });

  let queued = false;
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; place(); }); } };
  addEventListener('scroll', () => { lastScroll = Date.now(); soon(); }, { passive: true, capture: true });
  addEventListener('resize', soon);
  document.addEventListener('load', (e) => { if (e.target instanceof HTMLImageElement) dirty = true; }, true);
  new MutationObserver(() => { dirty = true; }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'srcset', 'data-src'] });
  setInterval(tick, 400);

  chrome.runtime.onMessage.addListener((m, _s, reply) => {
    if (m?.type === 'mt-start') { start(m.reset); reply({ on, count: pages.size }); }
    if (m?.type === 'mt-part') parts.get(m.job)?.(m.regions);
    if (m?.type === 'mt-status') reply({ on, count: pages.size });
  });
  // Dùng cho kiểm thử, chỉ thấy được từ extension chứ không thấy được từ trang.
  MT.page = {
    click: (s) => $(s).click(),
    info: () => ({ on, limit, running, fatal, msg: $('.msg').textContent, pages: [...pages.values()].map((p) => ({ url: p.url, done: p.done, error: p.error, shot: p.shot, regions: p.regions })) }),
    boxes: () => [...layer.querySelectorAll('.t')].map((b) => ({ text: b.textContent, size: parseFloat(b.style.fontSize), over: b.firstChild.offsetHeight > b.clientHeight + 1, shown: b.getClientRects().length > 0 })),
  };
})();
