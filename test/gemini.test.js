const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/gemini.js');
const MT = globalThis.MT;
const [A, B, C, D] = MT.MODELS;
const ok = (items, extra) => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: typeof items === 'string' ? items : JSON.stringify(items) }] }, ...extra }] } });
const item = { i: 0, box: [100, 200, 300, 400], src: '안녕', vi: 'Xin\nchào' };
const e429 = (quotaId) => ({ status: 429, body: { error: { message: 'q', details: [{ violations: [{ quotaId }] }, { retryDelay: '12s' }] } } });
const run = async (replies, extra = {}) => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const r = replies.shift();
    if (r instanceof Error) throw r;
    // Luồng SSE bị cắt ở chỗ bất kỳ, kể cả giữa một chữ có dấu.
    const bytes = new TextEncoder().encode(`data: ${JSON.stringify(r.body)}\r\n\r\n`);
    const body = new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); } });
    return { ok: r.status < 400, status: r.status, body, json: async () => r.body };
  };
  let full, err;
  try { full = await MT.translateTiles({ key: 'SECRET', tiles: ['x'], fetch, ...extra }); } catch (e) { err = e; }
  return { out: full?.boxes, profile: full?.profile, err, models: calls.map((c) => c.url.match(/models\/(.*):/)[1]), calls };
};

test('dịch thành công, key chỉ nằm trong header', async () => {
  const r = await run([ok([item])], { notes: 'Jinwoo xưng ta' });
  assert.equal(r.out[0].vi, 'Xin chào');
  assert.ok(Math.abs(r.out[0].w - 0.2) < 1e-9);
  assert.ok(!r.calls[0].url.includes('SECRET') && !r.calls[0].init.body.includes('SECRET'));
  assert.equal(r.calls[0].init.headers['x-goog-api-key'], 'SECRET');
  assert.ok(r.calls[0].init.body.includes('Jinwoo xưng ta'));
});
test('lỗi máy chủ, mất mạng, quá nhanh: chuyển mô hình dự phòng', async () => {
  for (const bad of [{ status: 503, body: {} }, new Error('timeout'), e429('PerMinute')]) {
    const r = await run([bad, ok([item])]);
    assert.deepEqual(r.models, [A, B]);
    assert.equal(r.out.length, 1);
  }
});
test('cả hai quá nhanh: báo thời gian chờ', async () => {
  const r = await run([e429('PerMinute'), e429('PerMinute')]);
  assert.equal(r.err.kind, 'rate');
  assert.equal(r.err.retryMs, 12000);
});
test('hết hạn mức ngày: nhớ để không gọi lại', async () => {
  const exhausted = {};
  const r = await run([e429('GenerateRequestsPerDayPerProject'), ok([])], { exhausted });
  assert.deepEqual(Object.keys(exhausted), [A]);
  assert.deepEqual(r.out, []);
  assert.deepEqual((await run([ok([])], { exhausted })).models, [B]);
  // Hai mô hình chính hết lượt: chuyển sang Gemma; tất cả cùng hết thì mới báo hết lượt.
  const g = await run([e429('PerDay'), ok([item])], { exhausted });
  assert.deepEqual([g.models, g.out.length], [[B, C], 1]);
  assert.equal((await run([e429('PerDay'), e429('PerDay')], { exhausted })).err.kind, 'quota');
  assert.deepEqual(Object.keys(exhausted), [A, B, C, D]);
});
test('một mô hình hết ngày, mô hình kia quá nhanh: chờ chứ không dừng', async () =>
  assert.equal((await run([e429('PerDay'), e429('PerMinute')])).err.kind, 'rate'));
test('sai định dạng: thử lại một lần cùng mô hình', async () =>
  assert.deepEqual((await run([ok('[{"i":'), ok([item])])).models, [A, A]));
test('key sai: dừng ngay, không thử mô hình khác', async () => {
  const r = await run([{ status: 400, body: { error: { message: 'API key not valid' } } }]);
  assert.equal(r.err.kind, 'key');
  assert.equal(r.models.length, 1);
});
test('bị từ chối nội dung', async () => {
  const b = { status: 200, body: { promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } } };
  assert.equal((await run([b, b])).err.kind, 'blocked');
});
test('đọc màu chữ, bỏ qua màu sai định dạng', async () => {
  const r = await run([ok([{ ...item, c: '#FFe14d' }, { ...item, c: 'red;x' }])]);
  assert.deepEqual(r.out.map((x) => x.c), [[255, 225, 77], null]);
});
test('lập hồ sơ thể loại, dùng lại ở lượt sau, ghi chú của người đọc đứng sau cùng', async () => {
  const profile = { genre: 'cổ trang cung đấu', setting: 'Joseon', tone: 'trẫm/khanh', characters: 'vua, cận vệ', relations: 'vua – cận vệ: trẫm/khanh' };
  const a = await run([ok({ profile, items: [item] })], { study: true });
  assert.deepEqual(a.profile, profile);
  assert.equal(a.out.length, 1);
  assert.ok(JSON.parse(a.calls[0].init.body).generationConfig.responseSchema.properties.profile);
  const b = await run([ok({ items: [item] })], { profile, notes: 'Vua xưng ta' });
  const body = JSON.parse(b.calls[0].init.body), text = body.contents[0].parts.at(-1).text;
  assert.ok(!body.generationConfig.responseSchema.properties.profile);
  assert.ok(text.indexOf('trẫm/khanh') > 0 && text.indexOf('Vua xưng ta') > text.indexOf('trẫm/khanh'));
  const order = (x) => JSON.parse(x.calls[0].init.body).generationConfig.responseSchema.propertyOrdering;
  assert.deepEqual(order(a), ['profile', 'items']);
  assert.deepEqual(order(await run([ok({ items: [] })], { profile, study: true })), ['items', 'profile']); // bổ sung thì không làm chậm chữ
  assert.equal((await run([ok({ profile: { genre: 'Chưa rõ' }, items: [] })], { study: true })).profile, null);
});
test('bỏ ô hỏng', async () => {
  const r = await run([ok([{ ...item, i: 5 }, { ...item, box: [1, 2] }, { ...item, vi: ' ' }, { ...item, box: [300, 1, 100, 2] }, null, item])]);
  assert.equal(r.out.length, 1);
});
test('luồng: báo từng câu và hồ sơ ngay khi đủ ngoặc, kể cả khi trong câu có dấu ngoặc hay dấu nháy', () => {
  const profile = { genre: 'võ hiệp', setting: 'x', tone: 'ta/ngươi', characters: '}' };
  const items = [{ ...item, vi: 'Đi "ngay"! }]{' }, { ...item, i: 1, vi: 'Ừ \\\\' }];
  const log = [], read = MT.itemReader({ onItem: (x) => log.push(x), onProfile: (x) => log.push(x) });
  const text = JSON.stringify({ profile, items }, null, 1), first = text.indexOf('"i": 1');
  for (const ch of text.slice(0, first)) read(ch);
  assert.deepEqual(log, [profile, items[0]]);
  read(text.slice(first));
  assert.deepEqual(log, [profile, ...items]);
});
test('mô hình vừa quá tải thì lượt sau gọi mô hình kia trước, hết thời gian chờ thì trở lại như cũ', async () => {
  const busy = {};
  await run([{ status: 503, body: {} }, ok([item])], { busy, now: () => 1000 });
  assert.deepEqual((await run([ok([item])], { busy, now: () => 2000 })).models, [B]);
  assert.deepEqual((await run([ok([item])], { busy, now: () => 60000 })).models, [A]);
  assert.deepEqual((await run([{ status: 503, body: {} }, ok([item])], { busy, now: () => 2000 })).models, [B, A]);
});
test('tắt mọi bộ lọc Gemini cho tắt; khi bị chặn thì nêu lý do', async () => {
  const s = MT.buildBody({ tiles: [] }).safetySettings;
  assert.ok(s.length === 4 && s.every((x) => x.threshold === 'OFF'));
  const no = () => ok([], { finishReason: 'PROHIBITED_CONTENT' });
  assert.equal((await run([no(), no()])).err.message, 'PROHIBITED_CONTENT');
});
test('ai nói với ai: đứng trước bản dịch, và đi kèm thoại phía trước', async () => {
  const r = await run([ok([{ ...item, who: 'mẹ>con' }])], { context: [{ src: 'hi', who: 'con>mẹ', vi: 'chào mẹ' }] });
  const body = JSON.parse(r.calls[0].init.body), o = body.generationConfig.responseSchema.properties.items.items.propertyOrdering;
  assert.ok(o.indexOf('who') < o.indexOf('vi'));
  assert.ok(body.contents[0].parts.at(-1).text.includes('[con>mẹ] hi => chào mẹ'));
  assert.equal(r.out[0].who, 'mẹ>con');
});
test('trang giới thiệu, lời giới thiệu và thay đổi vai vế', () => {
  require('../src/series.js'); require('../src/schedule.js');
  assert.equal(MT.seriesPage('https://a.org/series/x-y/chapter-20'), 'https://a.org/series/x-y');
  assert.equal(MT.seriesPage('https://a.org/series/x-y'), null);
  assert.equal(MT.synopsis('<meta name="description" content="ngắn"><meta property="og:description" content="Bà ấy là &quot;mẹ vợ&quot;\n > của &#39;A&#39;">'), 'Bà ấy là "mẹ vợ" > của \'A\'');
  assert.equal(MT.synopsis('<p>không có</p>'), '');
  const p = MT.pronouns('Seongtae (con rể) – mẹ vợ: Seongtae xưng con gọi mẹ; mẹ vợ xưng mẹ gọi con');
  assert.deepEqual([...p].sort(), ['con', 'mẹ']);
  assert.ok(MT.outdated(MT.pronouns('A – B: anh/em'), p));
  assert.ok(MT.outdated(MT.pronouns('chưa rõ'), p));
  assert.ok(!MT.outdated(p, MT.pronouns('A xưng con gọi mẹ; A xưng anh gọi em')));
  assert.ok(!MT.outdated(p, []));
});
test('vai vế theo cặp: đọc từ AI, bỏ cặp chưa rõ, không phân biệt thứ tự', async () => {
  const pair = { a: 'Seongtae', b: 'mẹ vợ', tie: 'con rể – mẹ vợ', aSelf: 'con', aCall: 'mẹ', bSelf: 'mẹ', bCall: 'con' };
  const profile = { genre: 'x', setting: '', tone: '', characters: '', relations: [pair, { a: 'A', b: 'B', tie: '', aSelf: 'chưa rõ', aCall: '', bSelf: '', bCall: '' }] };
  const r = await run([ok({ profile, items: [item] })], { study: true, about: 'GIOITHIEU' });
  assert.ok(JSON.parse(r.calls[0].init.body).contents[0].parts.at(-1).text.includes('GIOITHIEU'));
  assert.deepEqual(r.profile.pairs, [pair]);
  assert.equal(r.profile.relations, 'Seongtae – mẹ vợ (con rể – mẹ vợ): Seongtae xưng con gọi mẹ; mẹ vợ xưng mẹ gọi con');
  assert.deepEqual(MT.pronouns(r.profile.relations).sort(), ['con', 'mẹ']);
  assert.equal(MT.pairKey(pair), MT.pairKey({ a: 'Mẹ vợ', b: 'seongtae' }));
});
