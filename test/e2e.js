// Chạy extension thật trong Chromium với trang truyện giả.
// node test/e2e.js [thư mục ảnh chụp]     API giả lập; thêm REAL=1 để gọi Gemini thật.
const { chromium } = require('playwright');
const http = require('http'), path = require('path'), fs = require('fs'), os = require('os'), assert = require('assert/strict');
const EXT = path.resolve(__dirname, '..'), OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'mt-')), REAL = !!process.env.REAL;
fs.mkdirSync(OUT, { recursive: true });
const N = 24, H = 1300, SPLIT = 3; // bong bóng vắt qua ảnh 3 và 4, đúng ranh giới hai nhóm
const LINES = ['어제 그 사람은<br>누구였어?', '그냥 친구야.<br>신경 쓰지 마.', '도망쳐!', '몬스터가 온다!<br>빨리 문을 닫아!', '레벨이 올랐습니다', '이게... 내 힘이라고?', '네가 감히<br>나를 배신해?', '죄송합니다,<br>폐하...'];

const drawStrips = async (browser) => {
  const p = await browser.newPage();
  await p.setViewportSize({ width: 800, height: H });
  const color = REAL ? '#111' : '#f0f';
  const out = [];
  for (let i = 0; i < N; i++) {
    const b = (y, x, t) => `<div style="position:absolute;left:${x}px;top:${y}px;width:360px;height:200px;border:4px solid #111;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;text-align:center;font:34px sans-serif;color:${color}">${t}</div>`;
    const split = i === SPLIT ? b(H - 100, 220, '여기서 기다려.<br>금방 올게.') : i === SPLIT + 1 ? b(-100, 220, '여기서 기다려.<br>금방 올게.') : '';
    await p.setContent(`<body style="margin:0;overflow:hidden;height:${H}px;background:linear-gradient(${40 + i * 14}deg,#7f95ab,#c08a6a ${40 + i}%,#4d5a78)">
      <div style="position:absolute;left:${120 + (i * 53) % 300}px;top:420px;width:300px;height:460px;border-radius:150px 150px 20px 20px;background:#3b4256"></div>${b(180, 40 + (i * 97) % 360, LINES[i % 8])}${split}`);
    out.push(await p.screenshot({ type: 'png' }));
  }
  // Như omegascans: 9 trang ghép liền thành một dải.
  await p.setViewportSize({ width: 800, height: 900 });
  const jpg = out.slice(8, 17).map((b) => b.toString('base64'));
  const long = await p.evaluate(async (list) => {
    const im = await Promise.all(list.map(async (b) => createImageBitmap(await (await fetch('data:image/png;base64,' + b)).blob())));
    const c = new OffscreenCanvas(im[0].width, im[0].height * im.length), g = c.getContext('2d');
    im.forEach((m, i) => g.drawImage(m, 0, i * m.height));
    const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
    let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return btoa(s);
  }, jpg);
  out.long = Buffer.from(long, 'base64');
  await p.close();
  return out;
};

const serve = (strips) => new Promise((ok) => {
  const hits = [];
  const s = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    const m = /^\/(ref|deny)\/(\d+)\.png$/.exec(u.pathname);
    if (m) {
      const allowed = m[1] === 'ref' ? /localhost/.test(q.headers.referer || '') : q.headers['sec-fetch-dest'] === 'image';
      hits.push({ path: u.pathname, allowed });
      r.writeHead(allowed ? 200 : 403, { 'content-type': 'image/png', 'cache-control': 'no-store' });
      return r.end(allowed ? strips[m[2]] : '');
    }
    if (u.pathname === '/long.png') { hits.push({ path: u.pathname, allowed: true }); r.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); return r.end(strips.long); }
    const port = s.address().port, img = `http://127.0.0.1:${port}`;
    const css = '<!doctype html><meta charset=utf-8><style>body{margin:0;background:#222}.r{width:720px;margin:0 auto}.r img{display:block;width:100%}header{height:80px}</style><header><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></header>';
    const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    const lazy = strips.map((_, i) => (i ? `<img src="${gif}" data-src="${img}/ref/${i}.png">` : `<img src="${img}/ref/0.png">`)).join('');
    const body = {
      '/manga/lazy/chapter-1': `<div class=r>${lazy}</div><script>const o=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting&&e.target.dataset.src){e.target.src=e.target.dataset.src;o.unobserve(e.target)}}));document.querySelectorAll('[data-src]').forEach(e=>o.observe(e))</script>`,
      '/manga/deny/chapter-1': `<div class=r>${[0, 1].map((i) => `<img src="${img}/deny/${i}.png">`).join('')}</div>`,
      '/manga/single/chapter-1': `<div class=r><img id=v src="${img}/ref/0.png"></div>`,
      '/manga/long': '<meta name="description" content="Ha&amp;Na is\nhis GIOITHIEU7">',
      '/manga/long/chapter-1': `<div class=r><img src="${img}/long.png"><img src="${gif}" data-src="${img}/long.png?2"></div>`,
    }[u.pathname];
    r.writeHead(body ? 200 : 404, { 'content-type': 'text/html' });
    r.end(body ? css + body : '');
  }).listen(0, () => ok({ port: s.address().port, hits, close: () => s.close() }));
});

// AI giả: tìm chữ màu hồng trong từng đoạn ảnh, trả về vị trí như Gemini.
const fakeAI = () => {
  const real = self.fetch;
  self.calls = []; self.mode = 'ok';
  self.fetch = async (url, init) => {
    if (!String(url).includes('generativelanguage')) return real(url, init);
    const body = JSON.parse(init.body);
    const study = !!body.generationConfig.responseSchema.properties.profile;
    self.calls.push({ study, at: Date.now(), tiles: body.contents[0].parts.filter((p) => p.inlineData).length, mode: self.mode, text: body.contents[0].parts.at(-1).text });
    const err = (status, error) => new Response(JSON.stringify({ error }), { status });
    if (self.mode === 'rate') return err(429, { message: 'slow', details: [{ violations: [{ quotaId: 'PerMinute' }] }, { retryDelay: '2s' }] });
    if (self.mode === 'day') return err(429, { message: 'day', details: [{ violations: [{ quotaId: 'PerDay' }] }] });
    if (self.mode === 'key') return err(400, { message: 'API key not valid' });
    const out = [];
    let i = 0;
    // AI khoanh không chính xác tuyệt đối: lượt thì lệch xuống, lượt thì lệch lên.
    const jit = self.calls.length % 2 ? 8 : -8;
    for (const p of body.contents[0].parts) {
      if (!p.inlineData) continue;
      const bm = await createImageBitmap(await (await real('data:image/jpeg;base64,' + p.inlineData.data)).blob());
      const c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d'); g.drawImage(bm, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let cur = null;
      const flush = () => { if (cur) out.push({ i, box: [(cur.t + jit) / c.height, cur.l / c.width, (cur.b + 1 + jit) / c.height, (cur.r + 1) / c.width].map((v) => Math.round(v * 1000)), src: self.viet ? 'NGƯƠI DÁM PHẢN BỘI TA SAO?' : '글', vi: 'Ngươi dám phản bội ta sao? Đợi ở đây.' }); cur = null; };
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          const k = (y * c.width + x) * 4;
          if (d[k] > 190 && d[k + 1] < 110 && d[k + 2] > 190) { cur ||= { t: y, l: x, r: x, b: y }; cur.b = y; cur.l = Math.min(cur.l, x); cur.r = Math.max(cur.r, x); }
        }
        if (cur && y - cur.b > 50) flush();
      }
      flush(); i++;
    }
    await new Promise((r) => setTimeout(r, 300));
    // Chế độ 'block': đoạn tranh có dấu riêng (self.bad) làm cả lượt bị từ chối.
    if (self.mode === 'block') {
      const sums = body.contents[0].parts.filter((p) => p.inlineData).map((p) => p.inlineData.data.length);
      self.bad ||= sums[1];
      if (sums.includes(self.bad)) return new Response('data: {"candidates":[{"finishReason":"PROHIBITED_CONTENT"}]}\n\n');
    }
    // Trả về theo luồng như Gemini: hồ sơ trước, rồi từng câu cách nhau self.gap mili giây.
    const say = (text) => new TextEncoder().encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\r\n\r\n`);
    const gap = self.gap || 0;
    return new Response(new ReadableStream({ async start(c) {
      c.enqueue(say(study ? '{"profile":' + JSON.stringify({ genre: 'võ hiệp', setting: 'GIANGHO9', tone: 'ta/ngươi', characters: 'A', relations: self.rels?.shift() ?? [{ a: 'A', b: 'B', tie: 'kẻ thù', aSelf: 'ta', aCall: 'ngươi', bSelf: 'ta', bCall: 'ngươi' }] }) + ',"items":[' : '{"items":['));
      for (const [k, o] of out.entries()) { if (gap) await new Promise((r) => setTimeout(r, gap)); c.enqueue(say((k ? ',' : '') + JSON.stringify(o))); }
      if (gap) await new Promise((r) => setTimeout(r, gap));
      c.enqueue(say(']}')); c.close();
    } }));
  };
};

(async () => {
  const proxy = REAL && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'prof-')), {
    channel: 'chromium', proxy, viewport: { width: 1000, height: 900 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  const strips = await drawStrips(ctx);
  const srv = await serve(strips);
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  if (!REAL) { await sw.evaluate(fakeAI); await sw.evaluate(() => chrome.storage.local.set({ apiKey: 'test' })); }
  const base = `http://localhost:${srv.port}/manga`;
  const start = async (page) => {
    await page.bringToFront();
    return sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['tiling', 'schedule', 'finder', 'content'].map((f) => `src/${f}.js`) });
      await chrome.tabs.sendMessage(t.id, { type: 'mt-start' });
      self.tab = t.id;
    });
  };
  const ask = (fn, arg) => sw.evaluate(async ([n, a]) => (await chrome.scripting.executeScript({ target: { tabId: self.tab }, func: (x, y) => MT.page[x](y), args: [n, a ?? null] }))[0].result, [fn, arg]);
  const until = async (what, ok, ms = 20000) => {
    const end = Date.now() + ms;
    for (;;) {
      const i = await ask('info');
      if (ok(i)) return i;
      if (Date.now() > end) throw new Error('Quá thời gian: ' + what + '\n' + JSON.stringify(i).slice(0, 1500));
      await new Promise((r) => setTimeout(r, 200));
    }
  };
  const step = async (name, fn) => { const t = Date.now(); await fn(); console.log(`đạt  ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`); };
  const page = await ctx.newPage();

  if (REAL) {
    await page.goto(base + '/lazy/chapter-1');
    await page.waitForTimeout(500);
    await start(page);
    const t = Date.now();
    const i = await until('dịch thật', (x) => x.fatal || x.pages.slice(0, 7).every((p) => p.done || p.error), 100000);
    console.log(((Date.now() - t) / 1000).toFixed(1) + 's', i.msg, i.fatal);
    for (const p of i.pages.slice(0, 8)) console.log(p.done, p.error || '', p.regions.map((r) => r.vi).join(' | '));
    for (const [n, y] of [['1', 0], ['2', 4 * 1170 - 350]]) { await page.evaluate((v) => scrollTo(0, v), y); await page.waitForTimeout(1500); await page.screenshot({ path: `${OUT}/real-${n}.png` }); }
    await ctx.close(); srv.close(); return;
  }

  await step('chưa bấm Dịch thì không gọi AI', async () => {
    await page.goto(base + '/lazy/chapter-1');
    await page.waitForTimeout(800);
    assert.equal(await sw.evaluate(() => self.calls.length), 0);
  });
  await step('dịch trước 6 trang dù ảnh chưa tải, và không dịch cả chương', async () => {
    await start(page);
    const i = await until('6 trang trước', (x) => x.pages.slice(0, 7).every((p) => p.done) && !x.running);
    assert.equal(i.pages.length, N);
    const done = i.pages.filter((p) => p.done).length;
    assert.ok(done >= 7 && done <= 14, 'đã dịch ' + done);
    assert.ok(srv.hits.filter((h) => h.path.startsWith('/ref')).every((h) => h.allowed), 'thiếu Referer');
    assert.ok(await sw.evaluate(() => self.calls.every((c) => c.tiles <= 10)));
  });
  await step('bong bóng vắt qua hai ảnh chỉ có một ô chữ', async () => {
    const { pages } = await ask('info');
    assert.equal(pages[SPLIT].regions.length + pages[SPLIT + 1].regions.length, 3);
    for (const [n, p] of pages.entries()) if (p.done && n !== SPLIT && n !== SPLIT + 1) assert.equal(p.regions.length, 1, 'ảnh ' + n);
  });
  await step('chữ vừa ô, xem được bản gốc', async () => {
    await page.screenshot({ path: `${OUT}/mock-1.png` });
    await page.evaluate((y) => scrollTo(0, y), 4 * 1170 - 450); await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/mock-split.png` });
    let b = await ask('boxes');
    assert.ok(b.every((x) => !x.over && x.size >= 14), JSON.stringify(b.filter((x) => x.over || x.size < 14)));
    await ask('click', '.view'); b = await ask('boxes');
    assert.ok(b.every((x) => !x.shown));
    await ask('click', '.view'); b = await ask('boxes');
    assert.ok(b.some((x) => x.shown));
  });
  await step('quá nhanh thì chờ rồi tự chạy tiếp', async () => {
    await sw.evaluate(async () => { self.mode = 'rate'; await MT.cache.clear(); });
    await page.goto(base + '/lazy/chapter-1'); await page.waitForTimeout(400); await start(page);
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    const i = await until('chờ', (x) => /chờ hạn mức/.test(x.msg));
    assert.equal(i.limit, 1); assert.ok(i.on);
    await sw.evaluate(() => { self.mode = 'ok'; });
    await until('chạy lại', (x) => x.pages.at(-1).done, 25000);
    await page.evaluate(() => scrollTo(0, 0));
    await until('đầu chương', (x) => x.pages.every((p) => p.done) && !x.running, 25000);
  });
  await step('đọc lại chương không gọi AI', async () => {
    const before = await sw.evaluate(() => self.calls.length);
    await page.goto(base + '/lazy/chapter-1'); await page.waitForTimeout(400); await start(page);
    await until('từ bộ nhớ', (x) => x.pages.slice(0, 7).every((p) => p.done));
    assert.equal(await sw.evaluate(() => self.calls.length), before);
  });
  await step('Dừng thì không dịch thêm', async () => {
    await until('xong lượt', (x) => !x.running);
    await ask('click', '.run');
    const n = await sw.evaluate(() => self.calls.length);
    await page.evaluate(() => scrollTo(0, 16000)); await page.waitForTimeout(1500);
    assert.equal(await sw.evaluate(() => self.calls.length), n);
  });
  await step('trang thay ảnh khác: chữ cũ biến mất, ảnh mới được dịch', async () => {
    await page.goto(base + '/single/chapter-1'); await page.waitForTimeout(400); await start(page);
    await until('ảnh đầu', (x) => x.pages[0]?.done);
    await page.evaluate(() => { v.src = v.src.replace('/0.png', '/9.png'); });
    const i = await until('ảnh sau', (x) => x.pages[0]?.done && x.pages[0].url.endsWith('/9.png'));
    assert.equal(i.pages.length, 1);
    assert.equal((await ask('boxes')).length, 1);
  });
  await step('máy chủ chặn tải ảnh: chụp màn hình và dịch', async () => {
    await page.goto(base + '/deny/chapter-1'); await page.waitForTimeout(500); await start(page);
    const i = await until('chụp', (x) => x.pages[0]?.regions.length === 1);
    assert.ok(i.pages[0].shot);
    await page.waitForTimeout(600); await page.screenshot({ path: `${OUT}/mock-capture.png` });
    const r = i.pages[0].regions[0];
    assert.ok(r.y > 0.138 && r.y + r.h < 0.293, JSON.stringify(r));
    await page.evaluate(() => scrollTo(0, 800));
    await until('phần cuộn tới', (x) => x.pages[1].regions.length === 1);
  });
  await step('hết hạn mức ngày và key sai: dừng, báo rõ', async () => {
    for (const [mode, kind] of [['key', 'key'], ['day', 'quota']]) {
      await sw.evaluate(async (m) => { self.mode = m; await MT.cache.clear(); }, mode);
      await page.goto(base + '/single/chapter-1'); await page.waitForTimeout(400); await start(page);
      const i = await until(kind, (x) => x.fatal);
      assert.equal(i.fatal.kind, kind); assert.equal(i.on, false);
    }
    await page.screenshot({ path: `${OUT}/mock-quota.png` });
  });
  await step('truyện đã có tiếng Việt: giữ nguyên, tự dừng, bấm tiếp thì chạy tiếp', async () => {
    await sw.evaluate(async () => { self.mode = 'ok'; self.viet = true; await chrome.storage.session.clear(); await MT.cache.clear(); });
    await page.goto(base + '/lazy/chapter-1'); await page.waitForTimeout(400); await start(page);
    const i = await until('dừng', (x) => x.fatal && !x.running);
    assert.equal(i.fatal.kind, 'viet'); assert.equal(i.on, false);
    assert.ok(i.pages.every((p) => !p.regions.length), 'vẽ đè lên chữ tiếng Việt');
    await page.screenshot({ path: `${OUT}/mock-viet.png` });
    await start(page);
    await until('chạy tiếp', (x) => x.on && !x.fatal && x.pages.slice(0, 7).every((p) => p.done) && !x.running);
    await sw.evaluate(() => { self.viet = false; });
  });
  await step('ghi chú xưng hô được gửi cho AI', async () => {
    await sw.evaluate(async () => {
      self.mode = 'ok'; await chrome.storage.session.clear(); await MT.cache.clear();
      await chrome.storage.local.set({ profiles: { S: { n: 3, genre: 'Học đường, tình cảm', tone: 'Thân mật, cậu/tớ', setting: '', characters: '', relations: 'Minho – mẹ: xưng con, gọi mẹ' } }, series: { S: { notes: 'Minho xưng tôi' } }, seriesByKey: { 'localhost/manga/single': 'S' } });
    });
    await page.goto(base + '/single/chapter-1'); await page.waitForTimeout(400); await start(page);
    await until('dịch', (x) => x.pages[0]?.done);
    assert.ok(await sw.evaluate(() => self.calls.at(-1).text.includes('Minho xưng tôi')));
  });
  await step('lượt đầu lập hồ sơ thể loại một mình, các lượt sau dùng lại', async () => {
    await sw.evaluate(async () => { self.calls.length = 0; await MT.cache.clear(); await (async () => { const { profiles } = await chrome.storage.local.get('profiles'); delete profiles['localhost/manga/lazy']; await chrome.storage.local.set({ profiles }); })(); });
    await page.goto(base + '/lazy/chapter-1'); await page.waitForTimeout(400); await start(page);
    await until('dịch', (x) => x.pages.slice(0, 7).every((p) => p.done) && !x.running);
    const calls = await sw.evaluate(() => self.calls);
    assert.ok(calls.length >= 2 && calls[0].study && !calls[0].text.includes('GIANGHO9'));
    assert.ok(calls.slice(1).every((c) => c.text.includes('GIANGHO9') && c.at - calls[0].at >= 300));
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await until('cuối', (x) => x.pages.at(-1).done && !x.running);
  });
  await step('chữ hiện dần từng đoạn, không đợi cả lượt, và không bị trùng khi xong', async () => {
    await sw.evaluate(async () => { self.gap = 700; await MT.cache.clear(); });
    await page.goto(base + '/lazy/chapter-1'); await page.waitForTimeout(400); await start(page);
    const x = await until('câu đầu', (i) => i.pages[0].regions.length > 0);
    assert.ok(!x.pages[0].done && x.running > 0);
    const early = x.pages[0].regions[0];
    const y = await until('xong', (i) => i.pages.slice(0, 7).every((p) => p.done) && !i.running);
    assert.deepEqual(y.pages[0].regions.map((r) => [r.x, r.y, r.vi]), [[early.x, early.y, early.vi]]);
    assert.ok(y.pages.slice(0, 3).every((p) => p.regions.length === 1));
    await sw.evaluate(() => { self.gap = 0; });
  });
  await step('quan hệ lộ ra sau: dịch lại đúng những đoạn đã dịch sai vai vế, một lần', async () => {
    await sw.evaluate(async () => {
      self.calls.length = 0; self.rels = [[{ a: 'A', b: 'B', tie: 'người yêu', aSelf: 'anh', aCall: 'em', bSelf: 'em', bCall: 'anh' }]]; await MT.cache.clear();
      const { profiles } = await chrome.storage.local.get('profiles'); delete profiles['localhost/manga/lazy']; await chrome.storage.local.set({ profiles });
    });
    await page.goto(base + '/lazy/chapter-1'); await page.waitForTimeout(400); await start(page);
    await until('dịch', (x) => x.pages.slice(0, 7).every((p) => p.done) && !x.running);
    await page.waitForTimeout(1500);
    const x = await until('dịch lại xong', (i) => !i.running);
    const calls = await sw.evaluate(() => { self.rels = null; return self.calls.map((c) => c.text); });
    const first = calls.filter((c) => !c.includes('A xưng ta gọi ngươi')).length, groups = Math.ceil(x.pages.filter((p) => p.done).length / 4);
    assert.ok(calls.length > groups && calls.length <= groups + first, `${calls.length} lượt, ${groups} nhóm, ${first} lượt sai`);
    assert.ok(x.pages.slice(0, 3).every((p) => p.regions.length === 1));
  });
  await step('bảng vai vế: AI đề xuất, sửa và chốt thì dịch lại theo đó', async () => {
    await ask('click', '.pair');
    await page.waitForTimeout(400);
    const [p] = await ask('ties');
    assert.deepEqual([p.a, p.on, p.aSelf, p.aCall], ['A', false, 'ta', 'ngươi']);
    await ask('type', [0, 'aCall', 'chàng']);
    await page.screenshot({ path: `${OUT}/ties.png` });
    await sw.evaluate(() => { self.calls.length = 0; });
    await ask('click', '.use');
    for (let k = 0; k < 50 && !(await sw.evaluate(() => self.calls.length)); k++) await page.waitForTimeout(100);
    await until('dịch lại', (x) => x.pages.slice(0, 7).every((q) => q.done) && !x.running);
    assert.ok(await sw.evaluate(() => self.calls.length > 0 && self.calls.every((c) => /Vai vế đã chốt: A – B \(kẻ thù\): A xưng ta gọi chàng/.test(c.text))));
    await ask('click', '.pair'); await page.waitForTimeout(400);
    const again = await ask('ties');
    assert.deepEqual([again.length, again[0].on, again[0].aCall], [1, true, 'chàng']);
    await ask('click', '.pair');
  });
  await step('dải ảnh rất dài: dịch theo chỗ đang đọc, đủ câu, chỉ tải một lần', async () => {
    await sw.evaluate(async () => { self.calls.length = 0; await MT.cache.clear(); });
    const before = srv.hits.length;
    await page.goto(base + '/long/chapter-1'); await page.waitForTimeout(600); await start(page);
    const x = await until('đoạn đầu', (i) => i.pages[0]?.part && i.pages[0].done);
    assert.ok(await sw.evaluate(() => self.calls.every((c) => c.text.includes('Ha&Na is his GIOITHIEU7'))), 'thiếu lời giới thiệu');
    assert.ok(x.pages.length >= 3, 'dải phải được chia đoạn');
    assert.ok(await sw.evaluate(() => self.calls.every((c) => c.tiles <= 10)));
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    const y = await until('cả hai dải', (i) => i.pages.length >= 4 && i.pages.every((p) => p.done) && !i.running);
    assert.equal(y.pages.slice(0, y.pages.length / 2).reduce((n, p) => n + p.regions.length, 0), 9);
    assert.ok(srv.hits.length - before <= 5, 'tải lại dải quá nhiều lần: ' + (srv.hits.length - before));
    // Chữ nằm đúng trong bong bóng ở trang cuối của dải.
    await page.evaluate(() => scrollTo(0, 80 + 7 * 1170)); await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/long.png` });
  });
  await step('một đoạn bị từ chối: các đoạn khác vẫn dịch, chỉ báo ở ảnh đó, thử lại được', async () => {
    await sw.evaluate(async () => { self.mode = 'block'; self.bad = 0; self.calls.length = 0; await MT.cache.clear(); });
    await page.goto(base + '/lazy/chapter-1'); await page.waitForTimeout(400); await start(page);
    const x = await until('dịch', (i) => i.pages.slice(0, 7).every((p) => p.done) && !i.running);
    const bad = x.pages.filter((p) => p.error === 'blocked').length, ok = x.pages.slice(0, 7).filter((p) => p.regions.length).length;
    assert.ok(bad >= 1 && bad <= 2 && ok >= 5, `bị từ chối ${bad}, có chữ ${ok}`);
    await page.screenshot({ path: `${OUT}/blocked.png` });
    // Mở lại chương: không gọi AI lại cho phần đã biết là bị từ chối.
    const n = await sw.evaluate(() => self.calls.length);
    await page.goto(base + '/lazy/chapter-1'); await page.waitForTimeout(400); await start(page);
    const y = await until('đọc lại', (i) => i.pages.slice(0, 7).every((p) => p.done) && !i.running);
    assert.equal(y.pages.filter((p) => p.error).length, bad);
    assert.equal(await sw.evaluate(() => self.calls.length), n);
    await sw.evaluate(() => { self.mode = 'ok'; });
    await ask('click', '.again');
    await until('thử lại', (i) => i.pages.slice(0, 7).every((p) => p.done && !p.error) && !i.running);
  });
  await step('cửa sổ extension và phần cài đặt', async () => {
    await page.goto(base + '/single/chapter-1');
    await sw.evaluate(async () => {
      const { profiles } = await chrome.storage.local.get('profiles');
      await chrome.storage.local.set({ profiles: { ...profiles, S: { n: 3, genre: 'Học đường, tình cảm', tone: 'Thân mật, cậu/tớ', setting: '', characters: '', relations: 'Minho – mẹ: xưng con, gọi mẹ' } } });
    });
    const id = sw.url().split('/')[2];
    const o = await ctx.newPage(); const errs = []; o.on('pageerror', (e) => errs.push(e.message));
    await o.setViewportSize({ width: 700, height: 520 });
    await o.goto(`chrome-extension://${id}/src/options.html`);
    await o.click('#save'); await o.waitForSelector('#msg.good');
    await o.screenshot({ path: `${OUT}/options.png` });
    // Mở như một thẻ riêng nên thẻ đang mở là chính nó: giả lập thẻ truyện.
    await o.addInitScript((u) => { const q = chrome.tabs.query; chrome.tabs.query = async () => (await q.call(chrome.tabs, {})).filter((t) => t.url?.startsWith(u)); }, base);
    await o.setViewportSize({ width: 320, height: 540 });
    await o.goto(`chrome-extension://${id}/src/popup.html`);
    await o.waitForFunction(() => document.getElementById('notes').value === 'Minho xưng tôi');
    await o.waitForSelector('#ai:not([hidden])');
    assert.equal(await o.textContent('#genre'), 'Học đường, tình cảm');
    assert.ok((await o.textContent('#rel')).includes('xưng con, gọi mẹ'));
    await o.screenshot({ path: `${OUT}/popup.png` });
    assert.deepEqual(errs, []);
  });
  await ctx.close(); srv.close();
})().catch((e) => { console.error('HỎNG', e.message); process.exit(1); });
