// Từ ô chữ AI khoanh: tìm màu chữ, gom trọn các nét chữ, tìm màu nền và khoảng trống quanh chữ.
(() => {
  const MT = (globalThis.MT ||= {});
  const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const mean = (e) => [0, 1, 2].map((c) => Math.round(e[c] / e[3]));

  // Màu hay gặp nhất trong số các màu thỏa điều kiện.
  const mode = (bins, ok) => {
    let best = null;
    for (const e of bins.values()) if ((!best || e[3] > best[3]) && ok(mean(e))) best = e;
    return best;
  };

  // Các mảng màu chữ liền nhau: {l, t, r, b, n}.
  const blobs = (mask, W, H) => {
    const out = [], stack = [];
    for (let s = 0; s < mask.length; s++) {
      if (!mask[s]) continue;
      const c = { l: W, t: H, r: 0, b: 0, n: 0 };
      mask[s] = 0; stack.push(s);
      while (stack.length) {
        const i = stack.pop(), x = i % W, y = (i - x) / W;
        c.n++;
        if (x < c.l) c.l = x; if (x > c.r) c.r = x; if (y < c.t) c.t = y; if (y > c.b) c.b = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if (X >= 0 && X < W && Y >= 0 && Y < H && mask[Y * W + X]) { mask[Y * W + X] = 0; stack.push(Y * W + X); }
        }
      }
      out.push(c);
    }
    return out;
  };

  // data: điểm ảnh RGBA rộng W cao H; box {x,y,w,h} tính bằng điểm ảnh trong vùng đó;
  // hint: màu chữ do AI đoán; avoid: ô chữ của các câu khác, không được lấn sang.
  MT.refine = (data, W, H, box, hint = null, avoid = []) => {
    let l = Math.max(0, Math.round(box.x)), t = Math.max(0, Math.round(box.y));
    let r = Math.min(W - 1, Math.round(box.x + box.w)), b = Math.min(H - 1, Math.round(box.y + box.h));
    const px = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
    const histogram = (m) => {
      const bins = new Map();
      for (let y = Math.max(0, t - m); y <= Math.min(H - 1, b + m); y++) for (let x = Math.max(0, l - m); x <= Math.min(W - 1, r + m); x++) {
        const c = px(x, y), k = ((c[0] >> 5) << 6) | ((c[1] >> 5) << 3) | (c[2] >> 5);
        const e = bins.get(k) || [0, 0, 0, 0];
        e[0] += c[0]; e[1] += c[1]; e[2] += c[2]; e[3]++;
        bins.set(k, e);
      }
      return bins;
    };

    /* Màu chữ: lấy màu thật trong ảnh gần với màu AI đoán nhất; không có thì lấy màu khác hẳn nền. */
    const around = histogram(8), area = (r - l + 1) * (b - t + 1);
    const main = mean(mode(around, () => true) || [255, 255, 255, 1]);
    let ink = hint && mode(around, (c) => dist(c, hint) < 130);
    if (!ink || ink[3] < area * 0.015) ink = mode(around, (c) => dist(c, main) > 150);
    // Nét mảnh bị nhòe vào nền: lấy phần đậm nhất của nét làm màu chữ.
    const pure = (c) => {
      if (dist(c, main) <= 150) return c;
      const near = [];
      for (let y = t; y <= b; y++) for (let x = l; x <= r; x++) { const p = px(x, y); if (dist(p, main) > 150 && dist(p, c) < 200) near.push(p); }
      near.sort((p, q) => dist(q, main) - dist(p, main));
      const top = near.slice(0, Math.max(1, Math.ceil(near.length * 0.3)));
      return [0, 1, 2].map((k) => Math.round(top.reduce((s, p) => s + p[k], 0) / top.length));
    };
    let fg = ink ? pure(mean(ink)) : (main[0] + main[1] + main[2] > 380 ? [17, 17, 17] : [255, 255, 255]);

    /* Chữ có viền: nếu màu vừa chọn bao kín một màu khác thì đó là viền, còn màu bên trong mới là màu chữ. */
    {
      const inner = new Map(), m = 6;
      const x0 = Math.max(0, l - m), y0 = Math.max(0, t - m), w = Math.min(W - 1, r + m) - x0 + 1, h = Math.min(H - 1, b + m) - y0 + 1;
      // 1 = màu vừa chọn; loang từ mép vào, chỗ nào không loang tới được thì nằm kín bên trong.
      const kind = new Uint8Array(w * h), stack = [];
      let edge = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (dist(px(x + x0, y + y0), fg) < 200) { kind[y * w + x] = 1; edge++; }
      const visit = (x, y) => { if (x >= 0 && y >= 0 && x < w && y < h && !kind[y * w + x]) { kind[y * w + x] = 2; stack.push(x, y); } };
      for (let x = 0; x < w; x++) { visit(x, 0); visit(x, h - 1); }
      for (let y = 0; y < h; y++) { visit(0, y); visit(w - 1, y); }
      while (stack.length) { const y = stack.pop(), x = stack.pop(); visit(x + 1, y); visit(x - 1, y); visit(x, y + 1); visit(x, y - 1); }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (kind[y * w + x]) continue;
        const p = px(x + x0, y + y0);
        if (dist(p, main) < 100) continue;
        const k = ((p[0] >> 5) << 6) | ((p[1] >> 5) << 3) | (p[2] >> 5), e = inner.get(k) || [0, 0, 0, 0];
        e[0] += p[0]; e[1] += p[1]; e[2] += p[2]; e[3]++;
        inner.set(k, e);
      }
      const fill = mode(inner, () => true);
      if (fill && fill[3] > edge * 0.35) fg = mean(fill);
    }

    /* Gom nét chữ: bắt đầu từ các nét trong ô, lan ra các nét cùng màu nằm sát bên. Viền bong bóng quá lớn nên bị loại. */
    const mask = new Uint8Array(W * H);
    for (let i = 0; i < mask.length; i++) mask[i] = Math.abs(data[i * 4] - fg[0]) + Math.abs(data[i * 4 + 1] - fg[1]) + Math.abs(data[i * 4 + 2] - fg[2]) < 130 ? 1 : 0;
    const all = blobs(mask, W, H).filter((c) => c.n >= 4);
    const inBox = (c) => c.l <= r && c.r >= l && c.t <= b && c.b >= t;
    const core = all.filter((c) => inBox(c) && c.b - c.t < box.h * 1.3 && c.r - c.l < box.w * 1.2).map((c) => c.b - c.t + 1).sort((x, y) => x - y);
    const lineH = Math.max(12, core[Math.floor(core.length * 0.85)] || Math.min(box.h, 40));
    const others = avoid.filter((a) => MT.overlap(a, box) < 0.5);
    let left = all.filter((c) => c.b - c.t < lineH * 1.8 && c.r - c.l < Math.max(lineH * 4, 60)
      && c.l > 0 && c.t > 0 && c.r < W - 1 && c.b < H - 1
      && !others.some((a) => (c.l + c.r) / 2 >= a.x && (c.l + c.r) / 2 <= a.x + a.w && (c.t + c.b) / 2 >= a.y && (c.t + c.b) / 2 <= a.y + a.h));
    const gx = lineH * 0.7, gy = lineH * 0.6;
    for (let more = true; more;) {
      more = false;
      left = left.filter((c) => {
        if (c.l > r + gx || c.r < l - gx || c.t > b + gy || c.b < t - gy) return true;
        if (c.l < l || c.r > r || c.t < t || c.b > b) { l = Math.min(l, c.l); r = Math.max(r, c.r); t = Math.min(t, c.t); b = Math.max(b, c.b); more = true; }
        return false;
      });
    }

    /* Nền: một màu, hoặc chuyển màu theo chiều dọc hay ngang. Không khớp thì là chữ nằm trên tranh. */
    const at = (side, k) => ({ l: l - k, r: r + k, t: t - k, b: b + k })[side];
    const flat = (side) => side === 't' || side === 'b';
    const strip = (side, k) => {
      const p = Math.max(0, Math.min(flat(side) ? H - 1 : W - 1, at(side, k))), out = [];
      for (let q = flat(side) ? l : t; q <= (flat(side) ? r : b); q++) out.push(flat(side) ? [q, p] : [p, q]);
      return out;
    };
    const middle = (pts) => [0, 1, 2].map((c) => pts.map(([x, y]) => px(x, y)[c]).sort((m, n) => m - n)[pts.length >> 1]);
    const side = Object.fromEntries(['l', 'r', 't', 'b'].map((s) => [s, middle([...strip(s, 3), ...strip(s, 4)])]));
    const ring = ['l', 'r', 't', 'b'].flatMap((s) => strip(s, 3));
    const [L, T, R, B] = [l, t, r, b];
    const model = (from, to, vertical) => (x, y) => {
      const f = Math.max(0, Math.min(1, vertical ? (y - T) / Math.max(1, B - T) : (x - L) / Math.max(1, R - L)));
      return [0, 1, 2].map((c) => from[c] + (to[c] - from[c]) * f);
    };
    const base = middle(ring);
    const tries = [{ bg: base, fn: () => base }, { bg: side.t, bg2: side.b, dir: 'v', fn: model(side.t, side.b, true) }, { bg: side.l, bg2: side.r, dir: 'h', fn: model(side.l, side.r, false) }]
      .map((m) => ({ ...m, hit: ring.filter(([x, y]) => dist(px(x, y), m.fn(x, y)) < 45).length / ring.length,
        err: ring.reduce((s, [x, y]) => s + Math.min(90, dist(px(x, y), m.fn(x, y))), 0) / ring.length }));
    let pick = tries[0];
    for (const m of tries) if (m.err < pick.err * 0.8 - 1) pick = m;
    const solid = pick.hit > 0.86;

    const pad = Math.round(3 + lineH * 0.15);
    if (solid) {
      const clean = (s, p) => {
        const from = flat(s) ? l : t, to = flat(s) ? r : b, n = to - from + 1;
        let bad = 0;
        for (let q = from; q <= to; q++) {
          const [x, y] = flat(s) ? [q, p] : [p, q];
          if (dist(px(x, y), pick.fn(x, y)) < 60) continue;
          if (q - from < 3 || to - q < 3) return false;
          bad++;
        }
        return bad <= n * 0.004;
      };
      // Chừa lề cho nét mờ quanh chữ, rồi nới đều tới khi chạm viền để chữ Việt có thêm chỗ.
      const limX = Math.round((r - l) * 0.35 + 24), limY = Math.round((b - t) * 0.45 + 24);
      const open = { l: limX, r: limX, t: limY, b: limY }, grown = { l: 0, r: 0, t: 0, b: 0 };
      const blocked = () => others.some((a) => a.x < r && a.x + a.w > l && a.y < b && a.y + a.h > t);
      for (let more = true; more;) {
        more = false;
        for (const [s, d] of [['l', -1], ['r', 1], ['t', -1], ['b', 1]]) {
          if (open[s] <= 0) continue;
          const old = { l, r, t, b }[s], q = old + d;
          const set = (v) => { if (s === 'l') l = v; else if (s === 'r') r = v; else if (s === 't') t = v; else b = v; };
          if (q < 0 || q >= (flat(s) ? H : W) || (grown[s] >= 3 && !clean(s, q))) { open[s] = 0; continue; }
          set(q);
          if (grown[s] >= 3 && blocked()) { set(old); open[s] = 0; continue; }
          grown[s]++; open[s]--; more = true;
        }
      }
    } else {
      l = Math.max(0, l - pad); t = Math.max(0, t - pad); r = Math.min(W - 1, r + pad); b = Math.min(H - 1, b + pad);
    }
    const out = { box: { x: l, y: t, w: r - l + 1, h: b - t + 1 }, bg: pick.bg.map(Math.round), fg, solid };
    if (solid && pick.bg2 && dist(pick.bg, pick.bg2) > 20) Object.assign(out, { bg2: pick.bg2.map(Math.round), dir: pick.dir });
    return out;
  };
})();
