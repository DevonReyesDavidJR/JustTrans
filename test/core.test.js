const test = require('node:test');
const assert = require('node:assert/strict');
for (const f of ['tiling', 'schedule', 'series', 'bubble', 'pipeline']) require(`../src/${f}.js`);
const MT = globalThis.MT;

test('cắt đúng hàng đồng màu và phủ kín cả cột', () => {
  const t = MT.planTiles(5000, (y) => y >= 1500 && y < 1540 || y >= 2800 && y < 2900);
  assert.ok(t[0].y1 >= 1500 && t[0].y1 < 1540);
  assert.equal(t[0].y0, 0);
  assert.equal(t.at(-1).y1, 5000);
  for (let i = 1; i < t.length; i++) assert.ok(t[i].y0 <= t[i - 1].y1);
});
test('không có chỗ cắt thì gối nhau', () => {
  const t = MT.planTiles(4000, () => false);
  assert.equal(t[1].y0, t[0].y1 - 260);
  assert.equal(t.at(-1).y1, 4000);
});
test('cột ngắn chỉ có một đoạn', () => assert.deepEqual(MT.planTiles(900, () => false), [{ y0: 0, y1: 900 }]));
test('bỏ nửa bong bóng trùng, giữ bản đầy đủ', () => {
  const r = MT.dedupe([{ x: 0, y: 90, w: 100, h: 10, vi: 'nửa' }, { x: 0, y: 90, w: 100, h: 60, vi: 'đủ' }, { x: 0, y: 300, w: 50, h: 50, vi: 'khác' }]);
  assert.deepEqual(r.map((x) => x.vi), ['đủ', 'khác']);
});
test('bong bóng vắt qua hai ảnh thuộc về ảnh chứa tâm', () => {
  const spans = [{ img: 0, y0: 0, h: 1000 }, { img: 1, y0: 1000, h: 500 }, { img: -1, y0: 1500, h: 400 }];
  assert.deepEqual(MT.toImageRegion({ x: 100, y: 950, w: 200, h: 200 }, spans, 1000), { img: 1, x: 0.1, y: -0.1, w: 0.2, h: 0.4 });
  assert.equal(MT.toImageRegion({ x: 0, y: 1600, w: 10, h: 10 }, spans, 1000), null);
});

const mk = (n, scroll = 0, over = {}) => Array.from({ length: n }, (_, i) => ({ id: i, first: i, last: i, top: i * 1000 - scroll, bottom: i * 1000 + 1000 - scroll, ready: true, ...over }));
test('dịch trước đủ 6 trang, theo thứ tự', () =>
  assert.deepEqual(MT.pickGroups({ groups: mk(20), viewH: 900, limit: 99, running: 0 }), [0, 1, 2, 3, 4, 5, 6]));
test('ảnh chưa dựng trong trang vẫn được dịch trước', () => {
  const g = mk(20).map((x) => (x.id > 0 ? { ...x, top: null, bottom: null } : x));
  assert.deepEqual(MT.pickGroups({ groups: g, viewH: 900, limit: 99, running: 0 }), [0, 1, 2, 3, 4, 5, 6]);
});
test('dải ngắn: tính theo 6 màn hình', () => {
  const g = mk(60).map((x) => ({ ...x, top: x.id * 200, bottom: x.id * 200 + 200 }));
  assert.equal(MT.pickGroups({ groups: g, viewH: 1000, limit: 99, running: 0 }).length, 35);
});
test('kéo nhảy xa: ưu tiên chỗ mới, bỏ đoạn cũ', () =>
  assert.deepEqual(MT.pickGroups({ groups: mk(30, 15050), viewH: 900, limit: 2, running: 0 }), [15, 16]));
test('phần đang xem được thêm một lượt, trừ khi đang bị giới hạn', () => {
  assert.deepEqual(MT.pickGroups({ groups: mk(9), viewH: 900, limit: 2, running: 2 }), [0]);
  assert.deepEqual(MT.pickGroups({ groups: mk(9), viewH: 900, limit: 1, running: 1 }), []);
  const g = mk(9); g[0].ready = false;
  assert.deepEqual(MT.pickGroups({ groups: g, viewH: 900, limit: 2, running: 2 }), []);
});

test('các chương cùng bộ có chung khóa', () => {
  const same = (...u) => assert.equal(new Set(u.map(MT.seriesKey)).size, 1, u.map(MT.seriesKey).join(' | '));
  same('https://a.com/manga/solo/chapter-12', 'https://a.com/manga/solo/chapter-13/');
  same('https://a.com/solo-chapter-12', 'https://a.com/solo-chapter-13-5');
  same('https://a.com/series/solo/12', 'https://a.com/series/solo/13');
  same('https://comic.naver.com/webtoon/detail?titleId=7&no=1', 'https://comic.naver.com/webtoon/detail?titleId=7&no=2');
  assert.notEqual(MT.seriesKey('https://a.com/manga/x/chapter-1'), MT.seriesKey('https://a.com/manga/y/chapter-1'));
  assert.notEqual(MT.seriesKey('https://comic.naver.com/webtoon/detail?titleId=7'), MT.seriesKey('https://comic.naver.com/webtoon/detail?titleId=8'));
});

test('nới ô chữ trong bong bóng nhưng không chạm viền', () => {
  const W = 200, H = 200, d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const inside = x > 40 && x < 160 && y > 50 && y < 150;
    const ink = y > 90 && y < 110 && x > 70 && x < 130 && x % 4 === 0;
    const c = inside && !ink ? 250 : 20;
    d.set([c, c, c, 255], (y * W + x) * 4);
  }
  const r = MT.refine(d, W, H, { x: 68, y: 92, w: 64, h: 16 }); // ô hơi hụt vào nét chữ
  assert.deepEqual(r.bg, [250, 250, 250]);
  assert.ok(r.solid);
  assert.ok(r.box.x > 40 && r.box.x < 68 && r.box.y > 50 && r.box.y <= 90);
  assert.ok(r.box.x + r.box.w <= 160 && r.box.y + r.box.h <= 150 && r.box.y + r.box.h > 110);
});

const paint = (W, H, fn) => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = fn(x, y); d.set([c, c, c, 255], (y * W + x) * 4); } return d; };
test('nuốt ký tự bị khoanh sót nhưng không vượt qua viền', () => {
  const glyph = (x, y) => y > 90 && y < 110 && ((x > 70 && x < 130 && x % 6 < 2) || (x > 138 && x < 146));
  // Nền ngoài cũng trắng, chỉ có viền 3px ngăn cách.
  const d = paint(300, 200, (x, y) => (glyph(x, y) || (((x >= 30 && x < 33) || (x >= 190 && x < 193)) && y > 40 && y < 160) || (((y >= 40 && y < 43) || (y >= 157 && y < 160)) && x >= 30 && x < 193) ? 10 : 250));
  const { box } = MT.refine(d, 300, 200, { x: 70, y: 90, w: 62, h: 20 });
  assert.ok(box.x + box.w > 146, 'còn sót ký tự');
  assert.ok(box.x >= 33 && box.x + box.w <= 190 && box.y >= 43 && box.y + box.h <= 157, JSON.stringify(box));
});
test('ô chữ không lấn viền bong bóng bầu dục', () => {
  const d = paint(400, 240, (x, y) => { const e = ((x - 200) / 160) ** 2 + ((y - 120) / 90) ** 2; return e > 1 ? 120 : e > 0.95 ? 10 : y > 100 && y < 140 && x > 140 && x < 260 && x % 6 < 2 ? 10 : 250; });
  const { box: b } = MT.refine(d, 400, 240, { x: 140, y: 100, w: 120, h: 40 });
  for (const [x, y] of [[b.x, b.y], [b.x + b.w - 1, b.y], [b.x, b.y + b.h - 1], [b.x + b.w - 1, b.y + b.h - 1]]) assert.equal(d[(y * 400 + x) * 4], 250);
  assert.ok(b.w > 150 && b.h > 60);
});
test('cùng một câu đọc từ hai đoạn ảnh chỉ giữ một', () => {
  const at = (y, src) => ({ x: 100, y, w: 100, h: 20, src });
  assert.equal(MT.dedupe([at(100, '작게'), at(114, '작게')]).length, 1);
  assert.equal(MT.dedupe([at(100, '작게'), at(300, '작게')]).length, 2);
  assert.equal(MT.dedupe([at(100, '하나'), at(114, '둘')]).length, 2);
});
test('chữ vàng trên tranh: giữ màu vàng, che cả dòng bị khoanh sót', () => {
  const W = 400, H = 300, d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const row = (y >= 100 && y < 130) || (y >= 142 && y < 172);
    const ink = row && x > 80 && x < 320 && x % 30 < 18 && (x % 30 < 6 || y % 42 < 26);
    d.set([...(ink ? [255, 225, 77] : (x + y) % 60 < 30 ? [70, 90, 120] : [30, 40, 60]), 255], (y * W + x) * 4);
  }
  const r = MT.refine(d, W, H, { x: 90, y: 142, w: 220, h: 30 }, [250, 220, 80]);
  assert.deepEqual(r.fg, [255, 225, 77]);
  assert.equal(r.solid, false);
  assert.ok(r.box.y <= 100 && r.box.y + r.box.h >= 172, JSON.stringify(r.box));
  assert.ok(Math.abs(r.bg[0] - 255) > 100, 'nền không được lấy màu chữ');
});
test('chữ trắng viền đen: lấy màu trắng dù AI đoán màu viền; chữ đen thường vẫn là đen', () => {
  const draw = (fill, stroke) => {
    const W = 300, H = 160, d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const gx = (x - 60) % 40, on = x >= 60 && x < 240 && y >= 60 && y < 100, core = on && gx >= 4 && gx < 20 && y >= 64 && y < 96, rim = on && gx < 24;
      d.set([...(core ? fill : rim ? stroke : [190, 138, 106]), 255], (y * W + x) * 4);
    }
    return MT.refine(d, W, H, { x: 60, y: 60, w: 184, h: 40 }, [0, 0, 0]).fg;
  };
  assert.deepEqual(draw([255, 255, 255], [17, 17, 17]), [255, 255, 255]);
  assert.deepEqual(draw([17, 17, 17], [17, 17, 17]), [17, 17, 17]);
});
test('chữ trên tranh: chỉ vá quanh nét chữ, không che tranh, không lan sang tóc cùng màu', () => {
  const W = 500, H = 400, d = new Uint8ClampedArray(W * H * 4), bg = (x, y) => [200 + (x % 50), 170 + (y % 60), 150];
  const text = (x, y) => y >= 60 && y < 90 && x >= 60 && x < 180 && x % 30 < 20 && (x % 30 < 6 || y % 30 < 6);
  const hair = (x, y) => y > 110 && x % 9 < 3; // nhiều sợi tóc sát ngay dưới chữ
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set([...(text(x, y) || hair(x, y) ? [20, 18, 18] : bg(x, y)), 255], (y * W + x) * 4);
  const r = MT.refine(d, W, H, { x: 58, y: 58, w: 124, h: 34 }, [0, 0, 0], [], 4);
  assert.ok(r.box.h < 90 && r.box.w < 180, JSON.stringify(r.box));
  assert.ok(r.patch);
  {
    const { w, h, data, x: px, y: py } = r.patch;
    let on = 0;
    for (let k = 0; k < w * h; k++) {
      const x = (k % w) + px, y = ((k / w) | 0) + py;
      if (data[k * 4 + 3] && data[k * 4 + 3] < 255) { assert.ok(y < 118 && !text(x, y)); continue; }
      if (data[k * 4 + 3]) { on++; assert.ok(y < 112, 'lan xuống tóc'); assert.ok(data[k * 4] > 120, 'còn vết chữ'); }
      else assert.ok(!text(x, y), 'chưa xóa hết chữ');
    }
    assert.ok(on > 0);
  }
});
test('chữ hồng viền trắng trên nền kem: vẫn là màu hồng khi AI đoán màu trắng hoặc màu nền', () => {
  const W = 320, H = 140, d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const gx = (x - 60) % 36, row = y >= 50 && y < 86 && x >= 60 && x < 240;
    const c = row && gx >= 4 && gx < 16 && y >= 54 && y < 82 ? [224, 36, 94] : row && gx < 20 ? [255, 255, 255] : [226, 216, 200];
    d.set([...c, 255], (y * W + x) * 4);
  }
  for (const hint of [null, [255, 255, 255], [226, 216, 200], [224, 36, 94]]) assert.deepEqual(MT.refine(d, W, H, { x: 58, y: 48, w: 184, h: 40 }, hint, [], 5).fg, [224, 36, 94], String(hint));
});
test('chữ trên dải nền hẹp, khoanh lệch dính viền: dải nền và nét viền ngoài vùng chữ còn nguyên', () => {
  const W = 400, H = 160, d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ink = y >= 74 && y < 94 && x >= 80 && x < 320 && (x - 80) % 24 < 14 && ((x - 80) % 24 < 5 || y < 79);
    const c = ink ? [240, 240, 240] : y >= 68 && y < 100 ? [0, 0, 0] : [200, 140, 100];
    d.set([...c, 255], (y * W + x) * 4);
  }
  const { patch: p } = MT.refine(d, W, H, { x: 76, y: 70, w: 248, h: 28 }, [240, 240, 240], [], 10);
  let bad = 0;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const k = (y * p.w + x) * 4, Y = y + p.y;
    if (p.data[k + 3] < 128) continue;
    const want = Y >= 68 && Y < 100 ? 0 : 200;
    if (Math.abs(p.data[k] - want) > 60) bad++;
  }
  assert.ok(bad < 40, `hỏng ${bad} điểm`);
});
test('AI khoanh lệch hẳn lên trên: ô được kéo về đúng chữ; đã có câu khác nhận thì giữ nguyên', () => {
  const W = 300, H = 360, d = new Uint8ClampedArray(W * H * 4).fill(255);
  const dot = (x, y) => d.set([17, 17, 17, 255], (y * W + x) * 4);
  for (let x = 20; x < 280; x++) for (let k = 0; k < 3; k++) { dot(x, 110 + k); dot(x, 330 + k); } // viền bong bóng
  for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++) for (let y = 0; y < 24; y++) for (let x = 0; x < 16; x++) if (x < 5 || y < 5) dot(80 + i * 23 + x, 200 + row * 30 + y);
  const text = { x: 80, y: 200, w: 131, h: 54 }, off = { x: 78, y: 100, w: 135, h: 56 };
  const at = ({ x, y, w, h }) => ({ x, y, w, h });
  const hit = MT.locate(d, W, H, off, [17, 17, 17], [], 12);
  assert.deepEqual(at(hit), text);
  assert.ok(hit.sure && hit.bubble);
  const near = { ...off, y: 190 };
  assert.deepEqual(at(MT.locate(d, W, H, near, null, [], 12)), text);
  assert.equal(MT.locate(d, W, H, off, null, [text], 12), off);
});
test('không có chữ ở chỗ AI khoanh: tranh còn nguyên, dò rộng thì tìm ra chữ ở xa', () => {
  const W = 500, H = 900, d = new Uint8ClampedArray(W * H * 4);
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set([...(y < 260 ? [255, 255, 255] : [90 + ((x * 7 + y * 3) % 60), 140 + ((x + y) % 50), 80]), 255], (y * W + x) * 4);
  // Lá cây: nhiều mảng đen cỡ nét chữ nhưng nằm lộn xộn.
  for (let k = 0; k < 220; k++) { const X = rnd() * 470, Y = 280 + rnd() * 590, a = 4 + rnd() * 16, b = 4 + rnd() * 20; for (let y = 0; y < b; y++) for (let x = 0; x < a; x++) if (rnd() < 0.8) d.set([20, 24, 18, 255], ((Y + y | 0) * W + (X + x | 0)) * 4); }
  for (let row = 0; row < 2; row++) for (let i = 0; i < 10; i++) for (let y = 0; y < 24; y++) for (let x = 0; x < 16; x++) if (x < 5 || y < 5) d.set([17, 17, 17, 255], ((100 + row * 32 + y) * W + 80 + i * 23 + x) * 4);
  const off = { x: 90, y: 560, w: 223, h: 56 };
  const r = MT.refine(d, W, H, off, [255, 255, 255], [], 20);
  assert.equal(r.real, false);
  assert.ok(r.patch.data.every((v, k) => k % 4 !== 3 || v === 0), 'tranh bị xóa');
  const far = MT.locate(d, W, H, off, null, [], 20, { far: true, latin: true });
  assert.ok(far.sure && Math.abs(far.y - 100) < 3 && Math.abs(far.x - 80) < 3, JSON.stringify(far));
  const ok = MT.refine(d, W, H, far, null, [], 20);
  assert.ok(ok.real && ok.fg.every((v) => v < 60));
});
test('nhận ra chữ đã là tiếng Việt, không nhầm với tiếng Anh, Hàn, Nhật', () => {
  for (const v of ['AI MÀ BIẾT.', 'CUỐI CÙNG CŨNG', 'Thầy vừa nói gì thế?', 'Đi thôi'.normalize('NFD')]) assert.ok(MT.isViet(v), v);
  for (const v of ["I'LL SEE YOU AT THE PUB", 'Café, voilà!', '어제 그 사람은', '何だと', '......', '']) assert.ok(!MT.isViet(v), v);
});
test('tranh đen trắng gạch bóng: nét gạch thẳng hàng không bị tưởng là chữ', () => {
  const W = 420, H = 320, d = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const hatch = x % 24 < 5 && y % 34 < 24; // từng hàng nét gạch ngắn, cao bằng nhau
    const hair = x % 24 >= 12 && x % 24 < 17 && y % 170 < 165; // xen giữa là nét dài
    if (hatch || hair) d.set([12, 12, 12, 255], (y * W + x) * 4);
  }
  const r = MT.refine(d, W, H, { x: 150, y: 100, w: 110, h: 60 }, [0, 0, 0], [], 9);
  assert.equal(r.real, false);
  assert.ok(r.patch.data.every((v, k) => k % 4 !== 3 || v === 0), 'tranh bị xóa');
});
