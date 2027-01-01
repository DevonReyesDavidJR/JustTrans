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

  // Các mảng màu chữ liền nhau: {id, l, t, r, b, n}; label ghi mỗi điểm ảnh thuộc mảng nào.
  const blobs = (mask, W, H) => {
    const out = [], stack = [], label = new Int32Array(W * H);
    for (let s = 0; s < mask.length; s++) {
      if (!mask[s]) continue;
      const c = { id: out.length + 1, l: W, t: H, r: 0, b: 0, n: 0 };
      mask[s] = 0; stack.push(s);
      while (stack.length) {
        const i = stack.pop(), x = i % W, y = (i - x) / W;
        c.n++; label[i] = c.id;
        if (x < c.l) c.l = x; if (x > c.r) c.r = x; if (y < c.t) c.t = y; if (y > c.b) c.b = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if (X >= 0 && X < W && Y >= 0 && Y < H && mask[Y * W + X]) { mask[Y * W + X] = 0; stack.push(Y * W + X); }
        }
      }
      out.push(c);
    }
    return { list: out, label };
  };

  // Nới vùng xóa ra k điểm ảnh về mọi phía.
  const dilate = (mask, w, h, k) => {
    let src = mask;
    for (const [n, m, a, b] of [[h, w, w, 1], [w, h, 1, w]]) {
      const out = new Uint8Array(w * h);
      for (let i = 0; i < n; i++) {
        let last = -1e9;
        for (let j = 0; j < m; j++) { if (src[i * a + j * b]) last = j; if (j - last <= k) out[i * a + j * b] = 1; }
        last = 1e9;
        for (let j = m - 1; j >= 0; j--) { if (src[i * a + j * b]) last = j; if (last - j <= k) out[i * a + j * b] = 1; }
      }
      src = out;
    }
    return src;
  };

  // Vá nền: lấp vùng xóa bằng màu xung quanh, từ mép vào giữa, rồi làm mịn.
  const heal = (rgb, hole, w, h) => {
    const todo = Uint8Array.from(hole), order = [], last = w * (h - 1);
    const edge = (i) => { const x = i % w; return (x && !todo[i - 1]) || (x < w - 1 && !todo[i + 1]) || (i >= w && !todo[i - w]) || (i < last && !todo[i + w]); };
    let layer = [];
    for (let i = 0; i < todo.length; i++) if (todo[i] && edge(i)) layer.push(i);
    const queued = new Uint8Array(w * h);
    while (layer.length) {
      for (const i of layer) {
        const x = i % w, y = (i - x) / w;
        const xa = Math.max(0, x - 2), xb = Math.min(w - 1, x + 2), ya = Math.max(0, y - 2), yb = Math.min(h - 1, y + 2);
        let n = 0, r = 0, g = 0, b = 0;
        for (let Y = ya; Y <= yb; Y++) for (let j = Y * w + xa, e = Y * w + xb; j <= e; j++) {
          if (todo[j]) continue;
          n++; r += rgb[j * 3]; g += rgb[j * 3 + 1]; b += rgb[j * 3 + 2];
        }
        if (n) { rgb[i * 3] = r / n; rgb[i * 3 + 1] = g / n; rgb[i * 3 + 2] = b / n; }
      }
      for (const i of layer) { todo[i] = 0; order.push(i); }
      const next = [], add = (j) => { if (todo[j] && !queued[j]) { queued[j] = 1; next.push(j); } };
      for (const i of layer) { const x = i % w; if (x) add(i - 1); if (x < w - 1) add(i + 1); if (i >= w) add(i - w); if (i < last) add(i + w); }
      layer = next;
    }
    // Vị trí 4 ô kề của từng điểm, tính sẵn một lần cho 24 lượt làm mịn.
    const near = new Int32Array(order.length * 4).fill(-1);
    order.forEach((i, k) => {
      const x = i % w;
      let p = k * 4;
      if (x) near[p++] = (i - 1) * 3;
      if (x < w - 1) near[p++] = (i + 1) * 3;
      if (i >= w) near[p++] = (i - w) * 3;
      if (i < last) near[p++] = (i + w) * 3;
    });
    for (let pass = 0; pass < 24; pass++) for (let q = 0; q < order.length; q++) {
      const k = pass % 2 ? q : order.length - 1 - q, i = order[k] * 3;
      let n = 0, r = 0, g = 0, b = 0;
      for (let p = k * 4; p < k * 4 + 4 && near[p] >= 0; p++) { const j = near[p]; n++; r += rgb[j]; g += rgb[j + 1]; b += rgb[j + 2]; }
      if (n) { rgb[i] = r / n; rgb[i + 1] = g / n; rgb[i + 2] = b / n; }
    }
  };

  // Chữ thật thì các nét xếp thẳng hàng: phần nét có đầu hoặc chân ngang với ít nhất hai nét khác gần đó.
  const aligned = (glyphs, est) => {
    const big = glyphs.filter((g) => g.b - g.t >= est * 0.3), tol = Math.max(2, est * 0.14), need = Math.min(2, big.length - 1);
    if (big.length < 2) return 0;
    return big.filter((g) => big.filter((o) => o !== g && Math.abs(o.l - g.l) < est * 6 && (Math.abs(o.b - g.b) <= tol || Math.abs(o.t - g.t) <= tol)).length >= need).length / big.length;
  };
  // Nền xen giữa các nét có gần như một màu không (0..1).
  const flatness = (data, W, H, ink, u) => {
    const bins = new Map(), free = [];
    for (let y = u.t; y <= u.b; y++) for (let x = u.l; x <= u.r; x++) {
      const i = y * W + x;
      let near = false;
      for (let dy = -3; dy <= 3 && !near; dy += 3) for (let dx = -3; dx <= 3; dx += 3) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && ink[Y * W + X]) { near = true; break; } }
      if (near) continue;
      free.push(i);
      const k = ((data[i * 4] >> 5) << 6) | ((data[i * 4 + 1] >> 5) << 3) | (data[i * 4 + 2] >> 5), e = bins.get(k) || [0, 0, 0, 0];
      for (let c = 0; c < 3; c++) e[c] += data[i * 4 + c];
      e[3]++; bins.set(k, e);
    }
    const top = mode(bins, () => true);
    if (!top) return 0;
    const m = mean(top);
    return free.filter((i) => Math.abs(data[i * 4] - m[0]) + Math.abs(data[i * 4 + 1] - m[1]) + Math.abs(data[i * 4 + 2] - m[2]) < 80).length / free.length;
  };

  /* AI đôi khi khoanh lệch hẳn khỏi chữ, có khi cả nửa màn hình. Dò các cụm nét trông như chữ:
     cụm nào đúng cỡ, đúng số ký tự thì trả về ô nằm đúng cụm ấy, kèm sure = true. Không thấy thì trả lại ô cũ.
     far: dò cả vùng rộng, nên chỉ nhận cụm chắc chắn là chữ (thẳng hàng, trên nền một màu). */
  MT.locate = (data, W, H, box, hint = null, avoid = [], chars = 0, opts = {}) => {
    if (chars < 2 || (opts.far && chars < 4)) return box;
    const est = Math.sqrt((box.w * box.h) / chars), base = [];
    const join = (list, c) => { if (c && !list.some((o) => dist(o, c) < 120)) list.push(c); return list; };
    for (const c of [hint, [17, 17, 17], [255, 255, 255]]) join(base, c);
    const first = seek(data, W, H, box, base, avoid, chars, est, opts);
    if (first.sure) return first;
    // Chưa chắc thì thử thêm những màu hay gặp ngay trong ô: AI không phải lúc nào cũng báo đúng màu chữ.
    if (!opts.far) {
      const seen = new Map();
      for (let y = Math.max(0, Math.round(box.y)); y < Math.min(H, box.y + box.h); y++) for (let x = Math.max(0, Math.round(box.x)); x < Math.min(W, box.x + box.w); x++) {
        const i = (y * W + x) * 4, k = ((data[i] >> 5) << 6) | ((data[i + 1] >> 5) << 3) | (data[i + 2] >> 5), e = seen.get(k) || [0, 0, 0, 0];
        e[0] += data[i]; e[1] += data[i + 1]; e[2] += data[i + 2]; e[3]++; seen.set(k, e);
      }
      const extra = [];
      for (const e of [...seen.values()].filter((e) => e[3] > box.w * box.h * 0.04).sort((p, q) => q[3] - p[3]).slice(0, 5)) if (!base.some((o) => dist(o, mean(e)) < 120)) join(extra, mean(e));
      const r = extra.length ? seek(data, W, H, box, extra, avoid, chars, est, opts) : first;
      if (r.sure && MT.overlap(r, box) > 0.3) return r;
    }
    // Cỡ chữ suy từ diện tích ô; AI khoanh rộng hay hẹp quá thì suy sai, nên thử thêm cỡ khác.
    for (const k of [0.7, 1.4]) { const r = seek(data, W, H, box, base, avoid, chars, est * k, opts); if (r.bubble) return r; }
    return first;
  };
  const seek = (data, W, H, box, colors, avoid, chars, est, { far = false, latin = false }) => {
    let best = null;
    for (const c of colors) {
      const mask = new Uint8Array(W * H);
      for (let i = 0; i < mask.length; i++) if (Math.abs(data[i * 4] - c[0]) + Math.abs(data[i * 4 + 1] - c[1]) + Math.abs(data[i * 4 + 2] - c[2]) < 130) mask[i] = 1;
      const ink = Uint8Array.from(mask);
      const glyphs = blobs(mask, W, H).list.filter((g) => {
        const w = g.r - g.l + 1, h = g.b - g.t + 1;
        return g.n >= 8 && h < est * 2.3 && w < est * 5 && g.l > 0 && g.t > 0 && g.r < W - 1 && g.b < H - 1 && g.n > w * h * 0.12;
      });
      // Gom các nét đứng gần nhau thành cụm, thử cả dòng sát lẫn dòng giãn rộng.
      const all = [];
      for (const gap of [est * 0.8, est * 1.4]) {
        const groups = [];
        for (const g of glyphs) {
          const u = { l: g.l, t: g.t, r: g.r, b: g.b, n: g.b - g.t >= est * 0.3 ? 1 : 0, of: [g] };
          for (let k = 0; k < groups.length;) {
            const o = groups[k];
            if (o.l > u.r + est || o.r < u.l - est || o.t > u.b + gap || o.b < u.t - gap) { k++; continue; }
            u.l = Math.min(u.l, o.l); u.t = Math.min(u.t, o.t); u.r = Math.max(u.r, o.r); u.b = Math.max(u.b, o.b); u.n += o.n; u.of.push(...o.of);
            groups.splice(k, 1);
            k = 0;
          }
          groups.push(u);
        }
        all.push(...groups);
      }
      // Mảnh viền bong bóng đứng lẻ ở hai đầu, không thẳng hàng với nét nào: bỏ khỏi cụm.
      const trim = (g) => {
        if (g.of.length < 5) return g;
        const tol = Math.max(2, est * 0.14);
        const keep = g.of.filter((o) => {
          if (o.b - o.t < est * 0.3) return true;
          const rest = g.of.filter((v) => v !== o), alone = !rest.some((v) => Math.abs(v.b - o.b) <= tol || Math.abs(v.t - o.t) <= tol);
          return !(alone && (o.l > Math.max(...rest.map((v) => v.r)) || o.r < Math.min(...rest.map((v) => v.l))));
        });
        return keep.length === g.of.length ? g : { of: keep, n: g.n - (g.of.length - keep.length), l: Math.min(...keep.map((v) => v.l)), r: Math.max(...keep.map((v) => v.r)), t: Math.min(...keep.map((v) => v.t)), b: Math.max(...keep.map((v) => v.b)) };
      };
      for (const g of all.map(trim)) {
        const a = { x: g.l, y: g.t, w: g.r - g.l + 1, h: g.b - g.t + 1 };
        const rw = Math.min(a.w / box.w, box.w / a.w), rh = Math.min(a.h / box.h, box.h / a.h), n = g.n / chars;
        if (rw < 0.5 || rh < 0.3 || n < 0.5 || n > (latin ? 2 : 4) || avoid.some((o) => MT.overlap(o, a) > 0.3)) continue;
        const line = aligned(g.of, est), flat = line > 0.55 ? flatness(data, W, H, ink, g) : 0, text = line >= 0.75 && flat >= 0.78;
        // Dò xa thì không nhận một dòng lẻ của đoạn khác.
        if (far && all.some((o) => o !== g && o.n > g.n * 1.5 && o.l <= g.l && o.r >= g.r && o.t <= g.t && o.b >= g.b)) continue;
        if (!text && (far || rw < 0.6 || rh < 0.5)) continue;
        const dx = Math.abs(a.x + a.w / 2 - box.x - box.w / 2) / box.w, dy = Math.abs(a.y + a.h / 2 - box.y - box.h / 2) / Math.max(box.h, 100);
        const fit = latin ? 1 - Math.min(1, Math.abs(Math.log(n))) : 0.5; // chữ Latinh: mỗi chữ cái gần như đúng một nét
        const score = rw * rh + fit * 0.5 + (text ? 0.5 : 0) - dx * 0.6 - dy * (far ? 0.06 : 0.15);
        if (!best || score > best.score) best = { a, score, sure: text || line >= (latin && g.n < 6 ? 0.85 : 0.6), bubble: text, c, ink, g };
      }
    }
    if (!best) return box;
    const { a, sure, bubble } = best;
    // Màu mực thật: trung bình của nửa số điểm khác nền nhất trong các nét, để bỏ phần rìa nhòe.
    const inkOf = () => {
      const on = [], back = [0, 0, 0, 0];
      for (let y = best.g.t; y <= best.g.b; y++) for (let x = best.g.l; x <= best.g.r; x++) { const i = y * W + x, p = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]; if (best.ink[i]) on.push(p); else { for (let c = 0; c < 3; c++) back[c] += p[c]; back[3]++; } }
      const m = back[3] ? mean(back) : [255, 255, 255];
      on.sort((p, q) => dist(q, m) - dist(p, m));
      const top = on.slice(0, Math.max(1, on.length >> 1));
      return [0, 1, 2].map((c) => Math.round(top.reduce((n, p) => n + p[c], 0) / top.length));
    };
    const more = sure ? { sure, bubble, ink: bubble ? inkOf() : null } : null;
    const ix = Math.min(a.x + a.w, box.x + box.w) - Math.max(a.x, box.x), iy = Math.min(a.y + a.h, box.y + box.h) - Math.max(a.y, box.y);
    if (bubble) return { ...a, ...more };
    if (ix > 0 && iy > 0 && ix * iy > a.w * a.h * 0.85) return !sure ? box : { ...(box.w * box.h < a.w * a.h * 1.8 ? box : a), ...more };
    return { ...a, ...more };
  };

  // data: điểm ảnh RGBA rộng W cao H; box {x,y,w,h} tính bằng điểm ảnh trong vùng đó;
  // hint: màu chữ do AI đoán; avoid: ô chữ của các câu khác, không được lấn sang; chars: số ký tự, để ước lượng cỡ chữ.
  // Chữ trên nền trơn: trả về ô che. Chữ trên tranh: trả thêm patch, ảnh trong suốt chỉ vá đúng chỗ có nét chữ.
  MT.refine = (data, W, H, box, hint = null, avoid = [], chars = 0) => {
    let l = Math.max(0, Math.round(box.x)), t = Math.max(0, Math.round(box.y));
    let r = Math.min(W - 1, Math.round(box.x + box.w)), b = Math.min(H - 1, Math.round(box.y + box.h));
    const px = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
    // Độ lệch màu của một điểm so với c, không tạo mảng tạm.
    const off = (x, y, c) => { const i = (y * W + x) * 4; return Math.abs(data[i] - c[0]) + Math.abs(data[i + 1] - c[1]) + Math.abs(data[i + 2] - c[2]); };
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

    const est = chars ? Math.sqrt((box.w * box.h) / chars) : 0;
    const area = (r - l + 1) * (b - t + 1);
    const main = mean(mode(histogram(8), () => true) || [255, 255, 255, 1]);

    /* Màu chữ: chấm điểm từng màu có trong ô. Chữ là nhiều mảng nhỏ nằm trọn trong ô; nền, tóc, viền khung thì tràn ra ngoài.
       Màu AI đoán chỉ là điểm cộng, vì AI hay nhầm sang màu viền hoặc màu nền. */
    const pickInk = () => {
      const m = Math.max(10, Math.round(Math.min(box.h, 60) * 0.5));
      const x0 = Math.max(0, l - m), y0 = Math.max(0, t - m), w = Math.min(W - 1, r + m) - x0 + 1, h = Math.min(H - 1, b + m) - y0 + 1;
      const bins = [...histogram(m).values()].filter((e) => e[3] > area * 0.006).sort((p, q) => q[3] - p[3]);
      const colors = [];
      for (const e of bins) { const c = mean(e); if (colors.length < 9 && !colors.some((o) => dist(o, c) < 70)) colors.push(c); }
      const limit = Math.max(14, est ? est * 2.2 : box.h * 1.1);
      let best = null;
      for (const c of colors) {
        const mask = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (off(x + x0, y + y0, c) < 100) mask[y * w + x] = 1;
        // Rìa nhòe của nét chữ chỉ dày 1 điểm ảnh; nét chữ thật thì chứa được ô 2x2.
        let thick = 0, count = 0;
        for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const i = y * w + x; if (mask[i]) { count++; if (mask[i + 1] && mask[i + w] && mask[i + w + 1]) thick++; } }
        let small = 0, big = 0, L = w, R = 0, T = h, B = 0;
        for (const o of blobs(mask, w, h).list) {
          const cx = (o.l + o.r) / 2 + x0, cy = (o.t + o.b) / 2 + y0, edge = !o.l || !o.t || o.r === w - 1 || o.b === h - 1;
          if (edge || o.b - o.t > limit || o.r - o.l > limit * 2.5) { big += o.n; continue; }
          if (cx < l - 4 || cx > r + 4 || cy < t - 4 || cy > b + 4 || o.n < 5) continue;
          small += o.n;
          L = Math.min(L, o.l); R = Math.max(R, o.r); T = Math.min(T, o.t); B = Math.max(B, o.b);
        }
        if (!small) continue;
        const spread = Math.min(1, (R - L) / (r - l + 1)) * Math.min(1, (B - T) / (b - t + 1));
        const score = (small / (small + big)) ** 2 * (thick / count) * spread * Math.min(1, small / (area * 0.12)) * (1 + (hint ? 1.2 * Math.max(0, 1 - dist(c, hint) / 220) : 0));
        if (!best || score > best.score) best = { c, score };
      }
      return best && best.score > 0.02 ? best.c : null;
    };
    let ink = pickInk() || box.ink;
    if (!ink) { const e = (hint && mode(histogram(12), (c) => dist(c, hint) < 130)) || mode(histogram(8), (c) => dist(c, main) > 150); ink = e && mean(e); }
    // Nét mảnh bị nhòe vào nền: lấy phần đậm nhất của nét làm màu chữ.
    const pure = (c) => {
      if (dist(c, main) <= 150) return c;
      const near = [];
      for (let y = t; y <= b; y++) for (let x = l; x <= r; x++) { if (off(x, y, main) > 150 && off(x, y, c) < 200) near.push(px(x, y)); }
      if (!near.length) return c;
      near.sort((p, q) => dist(q, main) - dist(p, main));
      const top = near.slice(0, Math.max(1, Math.ceil(near.length * 0.3)));
      return [0, 1, 2].map((k) => Math.round(top.reduce((s, p) => s + p[k], 0) / top.length));
    };
    let fg = ink ? pure(ink) : (main[0] + main[1] + main[2] > 380 ? [17, 17, 17] : [255, 255, 255]);

    /* Chữ có viền: nếu màu vừa chọn bao kín một màu khác thì đó là viền, còn màu bên trong mới là màu chữ. */
    const insideOf = (rim) => {
      const m = Math.max(10, Math.round(Math.min(box.h, 60) * 0.7)), inner = new Map(), outer = new Map(); // đủ rộng để không cắt ngang chữ khi AI khoanh lệch
      const x0 = Math.max(0, l - m), y0 = Math.max(0, t - m), w = Math.min(W - 1, r + m) - x0 + 1, h = Math.min(H - 1, b + m) - y0 + 1;
      // 1 = viền; loang từ mép vào thành 2; chỗ nào không loang tới được thì nằm kín bên trong.
      const kind = new Uint8Array(w * h), stack = [];
      const add = (bins, p) => {
        const k = ((p[0] >> 5) << 6) | ((p[1] >> 5) << 3) | (p[2] >> 5), e = bins.get(k) || [0, 0, 0, 0];
        e[0] += p[0]; e[1] += p[1]; e[2] += p[2]; e[3]++;
        bins.set(k, e);
      };
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (off(x + x0, y + y0, fg) < rim) kind[y * w + x] = 1;
      const visit = (x, y) => { if (x >= 0 && y >= 0 && x < w && y < h && !kind[y * w + x]) { kind[y * w + x] = 2; stack.push(x, y); } };
      for (let x = 0; x < w; x++) { visit(x, 0); visit(x, h - 1); }
      for (let y = 0; y < h; y++) { visit(0, y); visit(w - 1, y); }
      while (stack.length) { const y = stack.pop(), x = stack.pop(); visit(x + 1, y); visit(x - 1, y); visit(x, y + 1); visit(x, y - 1); }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (kind[y * w + x] !== 1) add(kind[y * w + x] ? outer : inner, px(x + x0, y + y0));
      // Lỗ trống trong chữ (ㅇ, ㅁ, O) cũng nằm kín nhưng bên ngoài còn nhiều màu đó hơn: đó là nền, không phải chữ.
      const outside = (c) => { let n = 0; for (const e of outer.values()) if (dist(mean(e), c) < 80) n += e[3]; return n; };
      let fill = null;
      for (const e of inner.values()) if (e[3] > area * 0.05 && (!fill || e[3] > fill[3]) && dist(mean(e), fg) > 200 && outside(mean(e)) < e[3] * 0.5) fill = e;
      return fill && mean(fill);
    };
    fg = insideOf(110) || insideOf(200) || fg;

    /* Gom nét chữ: bắt đầu từ các nét trong ô, lan ra các nét cùng màu nằm sát bên. Viền bong bóng quá lớn nên bị loại. */
    const mask = new Uint8Array(W * H);
    for (let i = 0; i < mask.length; i++) mask[i] = Math.abs(data[i * 4] - fg[0]) + Math.abs(data[i * 4 + 1] - fg[1]) + Math.abs(data[i * 4 + 2] - fg[2]) < 130 ? 1 : 0;
    const inkMask = Uint8Array.from(mask), { list, label } = blobs(mask, W, H);
    const all = list.filter((c) => c.n >= 4), start = { l, t, r, b }, picked = new Set();
    const inBox = (c) => c.l <= r && c.r >= l && c.t <= b && c.b >= t;
    const core = all.filter((c) => inBox(c) && c.b - c.t < box.h * 1.3 && c.r - c.l < box.w * 1.2).map((c) => c.b - c.t + 1).sort((x, y) => x - y);
    // Nét tóc, nếp áo cùng màu có thể lọt vào ô, nên chặn trên bằng cỡ chữ suy từ số ký tự.
    // Chữ phát sáng bị vỡ thành mảnh nhỏ, nên cũng chặn dưới.
    const lineH = Math.max(12, Math.min(est * 1.6 || Infinity, box.h, Math.max(est * 0.95, core[Math.floor(core.length * 0.85)] || Math.min(box.h, 40))));
    const others = avoid.filter((a) => MT.overlap(a, box) < 0.5);
    let left = all.filter((c) => c.b - c.t < lineH * 1.8 && c.r - c.l < Math.max(lineH * 4, 60)
      && c.l > 0 && c.t > 0 && c.r < W - 1 && c.b < H - 1
      && !others.some((a) => (c.l + c.r) / 2 >= a.x && (c.l + c.r) / 2 <= a.x + a.w && (c.t + c.b) / 2 >= a.y && (c.t + c.b) / 2 <= a.y + a.h));
    const gx = lineH * 0.7, gy = lineH * 0.6;
    // AI thường khoanh hụt không quá một dòng hoặc hai ký tự; xa hơn thế là nét vẽ của tranh.
    const reachX = lineH * 2.6, reachY = lineH * 1.8;
    // Dò đã tìm trọn cụm chữ thì không lan ra ngoài cụm nữa: gần đó chỉ còn viền bong bóng.
    const edge = Math.max(4, lineH * 0.35);
    if (box.bubble) left = left.filter((c) => c.l >= start.l - edge && c.r <= start.r + edge && c.t >= start.t - edge && c.b <= start.b + edge);
    left = left.filter((c) => c.l > start.l - reachX && c.r < start.r + reachX && c.t > start.t - reachY && c.b < start.b + reachY);
    for (let more = true; more;) {
      more = false;
      left = left.filter((c) => {
        if (c.l > r + gx || c.r < l - gx || c.t > b + gy || c.b < t - gy) return true;
        if (c.l < l || c.r > r || c.t < t || c.b > b) { l = Math.min(l, c.l); r = Math.max(r, c.r); t = Math.min(t, c.t); b = Math.max(b, c.b); more = true; }
        picked.add(c.id);
        return false;
      });
    }

    /* Chỗ này có thật là chữ không? Dò đã chắc (box.sure) thì thôi; nếu không thì các nét gom được phải đủ số và thẳng hàng.
       Không phải chữ mà vẫn xóa thì hỏng tranh, nên khi đó giữ nguyên tranh, chỉ viết bản dịch đè lên. */
    const got0 = all.filter((c) => picked.has(c.id));
    const mass = got0.reduce((n, c) => n + c.n, 0) < box.w * box.h * 0.9; // nét chữ không thể phủ gần kín cả ô
    const tall = got0.filter((c) => c.b - c.t >= lineH * 0.3), heights = tall.map((c) => c.b - c.t + 1).sort((p, q) => p - q), mid = heights[heights.length >> 1];
    // Quanh chữ thật, gần như mọi điểm cùng màu đều thuộc về chữ. Nét gạch bóng, tóc, nếp áo thì chỉ nhặt được một phần của mảng lớn hơn.
    const own = () => {
      const u = { l: Math.min(...got0.map((c) => c.l)), r: Math.max(...got0.map((c) => c.r)), t: Math.min(...got0.map((c) => c.t)), b: Math.max(...got0.map((c) => c.b)) };
      let all = 0, mine = 0;
      for (let y = u.t; y <= u.b; y++) for (let x = u.l; x <= u.r; x++) if (inkMask[y * W + x]) { all++; if (picked.has(label[y * W + x])) mine++; }
      return mine / all;
    };
    const even = heights.filter((h) => h > mid * 0.65 && h < mid * 1.5).length / (heights.length || 1); // chữ cùng câu thì cao gần bằng nhau
    const enough = got0.length >= Math.max(1, chars * 0.35) && (chars < 4 || got0.length <= chars * 5);
    const real = mass && (!chars || (enough && own() >= (box.bubble ? 0.65 : 0.88)
      && (box.bubble || (tall.length < 3 ? chars < 8 : aligned(got0, lineH) >= 0.65 && even >= 0.6))));

    // Bỏ phần thừa của ô AI khoanh: thu từng mép vào tới nét chữ đầu tiên.
    if (picked.size) {
      const has = (x0, x1, y0, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inkMask[y * W + x]) return true; return false; };
      while (t < b && !has(l, r, t, t)) t++;
      while (b > t && !has(l, r, b, b)) b--;
      while (l < r && !has(l, l, t, b)) l++;
      while (r > l && !has(r, r, t, b)) r--;
      // Khoanh lệch thì ô còn dính cả viền bong bóng hay nét vẽ: chỉ giữ phần quanh các nét chữ đã nhận ra.
      const got = all.filter((c) => picked.has(c.id)), k = Math.round(lineH * 0.4);
      l = Math.max(l, Math.min(...got.map((c) => c.l)) - k); r = Math.min(r, Math.max(...got.map((c) => c.r)) + k);
      t = Math.max(t, Math.min(...got.map((c) => c.t)) - k); b = Math.min(b, Math.max(...got.map((c) => c.b)) + k);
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

    const pad = Math.round(4 + lineH * 0.18);
    if (solid) {
      const clean = (s, p) => {
        const from = flat(s) ? l : t, to = flat(s) ? r : b, n = to - from + 1;
        let bad = 0;
        for (let q = from; q <= to; q++) {
          const [x, y] = flat(s) ? [q, p] : [p, q];
          if (off(x, y, pick.fn(x, y)) < 60) continue;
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
    }
    let patch;
    // Không bao giờ phủ hộp: luôn chỉ xóa đúng nét chữ.
    {
      const soft = 6, m = pad + soft + 3;
      if (!solid) { l = Math.max(0, l - pad); t = Math.max(0, t - pad); r = Math.min(W - 1, r + pad); b = Math.min(H - 1, b + pad); }
      // Vùng vá rộng hơn nét chữ một đoạn để mép kịp mờ hết, không bị cắt ngang.
      const X0 = Math.max(0, L - m), Y0 = Math.max(0, T - m), X1 = Math.min(W - 1, R + m), Y1 = Math.min(H - 1, B + m);
      const w = X1 - X0 + 1, h = Y1 - Y0 + 1, rgb = new Float32Array(w * h * 3);
      let hole = new Uint8Array(w * h), n = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y + Y0) * W + x + X0, k = y * w + x;
        for (let c = 0; c < 3; c++) rgb[k * 3 + c] = data[i * 4 + c];
        // Nét chữ dính liền với nét vẽ cùng màu: vẫn xóa phần nằm trong ô AI khoanh.
        const inStart = x + X0 >= Math.max(L, start.l) && x + X0 <= Math.min(R, start.r) && y + Y0 >= Math.max(T, start.t) && y + Y0 <= Math.min(B, start.b);
        if (real && (picked.has(label[i]) || (inStart && inkMask[i]))) { hole[k] = 1; n++; }
      }
      // Không nhận ra nét chữ nào: phủ một lớp mờ, vẫn nhìn xuyên qua được, thay vì xóa.
      // Vùng xóa rộng hơn cả ô chữ thì chắc chắn đã nhầm nền hay tranh là chữ.
      if (n > box.w * box.h * 1.1) { hole.fill(0); n = 0; }
      const veil = real && n > 0 && n < box.w * box.h * 0.03;
      if (veil) for (let y = Math.max(Y0, start.t); y <= Math.min(Y1, start.b); y++) for (let x = Math.max(X0, start.l); x <= Math.min(X1, start.r); x++) hole[(y - Y0) * w + x - X0] = 1;
      const tight = dilate(hole, w, h, 3);
      hole = dilate(hole, w, h, pad);
      /* Nền trơn ngay sau chữ thì giữ nguyên, chỉ xóa nét chữ và phần nhòe của nó; nhờ vậy dải nền hẹp và viền khung không bị xóa lây. */
      let plain = false, dirty = null; // dirty: điểm khác màu nền, không được lấy làm màu vá
      if (real && !veil) {
        const bins = new Map();
        let free = 0;
        const each = (fn) => { for (let y = Math.max(0, T - Y0); y <= Math.min(h - 1, B - Y0); y++) for (let x = Math.max(0, L - X0); x <= Math.min(w - 1, R - X0); x++) if (!tight[y * w + x]) fn(x + X0, y + Y0); };
        each((x, y) => {
          const p = px(x, y), k = ((p[0] >> 5) << 6) | ((p[1] >> 5) << 3) | (p[2] >> 5), e = bins.get(k) || [0, 0, 0, 0];
          e[0] += p[0]; e[1] += p[1]; e[2] += p[2]; e[3]++; free++;
          bins.set(k, e);
        });
        const top = mode(bins, () => true), one = top && mean(top), back = solid ? pick.fn : () => one;
        let same = 0;
        if (top) each((x, y) => { if (off(x, y, back(x, y)) < 45) same++; });
        // Nền trơn còn trải rộng ra ngoài tầm vá thì vá như thường đã đẹp; chỉ dè dặt khi tranh nằm ngay sát.
        const far = ['l', 'r', 't', 'b'].flatMap((q) => { const k = pad + soft, v = { l: L - k, r: R + k, t: T - k, b: B + k }[q], o = []; for (let u = flat(q) ? L : T; u <= (flat(q) ? R : B); u++) o.push(flat(q) ? [u, v] : [v, u]); return o; })
          .filter(([x, y]) => x >= 0 && y >= 0 && x < W && y < H);
        const close = far.filter(([x, y]) => off(x, y, back(x, y)) > 60).length > far.length * 0.1;
        plain = free > 0 && same / free > 0.7 && close;
        // Quầng sáng là màu pha giữa nền và chữ, tức nằm sát đường thẳng nối hai màu đó.
        const glow = (x, y, c) => {
          const p = px(x, y), v = [0, 1, 2].map((k) => fg[k] - c[k]);
          const f = Math.max(0, Math.min(1, v.reduce((n, e, k) => n + e * (p[k] - c[k]), 0) / Math.max(1, v.reduce((n, e) => n + e * e, 0))));
          return dist(p, c.map((e, k) => e + v[k] * f)) < 45;
        };
        if (plain) dirty = new Uint8Array(w * h);
        if (plain) for (let k = 0; k < hole.length; k++) {
          const x = (k % w) + X0, y = ((k / w) | 0) + Y0, c = back(x, y), d = off(x, y, c);
          if (d >= 14) dirty[k] = 1;
          if (!hole[k] || tight[k]) continue;
          const inside = x >= L && x <= R && y >= T && y <= B;
          // Ngoài phạm vi chữ chỉ xóa quầng sáng: màu nằm giữa màu chữ và màu nền.
          if (d < 14 || (!inside && (off(x, y, fg) < 60 || !glow(x, y, c)))) hole[k] = 0;
        }
      }
      // Phần nhòe của nét chữ nằm sát vùng xóa cũng phải đi theo.
      const rim = dilate(hole, w, h, 3);
      for (let k = 0; k < hole.length; k++) if (rim[k] && !hole[k] && (!dirty || dirty[k]) && dist([rgb[k * 3], rgb[k * 3 + 1], rgb[k * 3 + 2]], fg) < 220 && !(label[(((k / w) | 0) + Y0) * W + (k % w) + X0] && !picked.has(label[(((k / w) | 0) + Y0) * W + (k % w) + X0]))) hole[k] = 1;
      // Mép chỗ vá mờ dần ra ngoài để không thấy ranh giới; phần có nét chữ vẫn che hoàn toàn.
      const alpha = new Uint8Array(w * h);
      let wide = hole;
      for (let k = 0; k < hole.length; k++) if (hole[k]) alpha[k] = 255;
      for (let step = 1; step <= soft; step++) {
        wide = dilate(wide, w, h, 1);
        const a = Math.round(255 * (0.5 + 0.5 * Math.cos((Math.PI * step) / (soft + 1))));
        for (let k = 0; k < wide.length; k++) if (wide[k] && !alpha[k]) alpha[k] = a;
      }
      // Nền trơn: chỉ vá từ điểm nền sạch, và không đụng tới tranh nằm ngoài nền đó.
      if (plain) for (let k = 0; k < wide.length; k++) if (wide[k] && !hole[k]) { if (dirty[k]) alpha[k] = 0; else wide[k] = 0; }
      heal(rgb, wide, w, h);
      const px4 = new Uint8ClampedArray(w * h * 4);
      for (let k = 0; k < hole.length; k++) if (alpha[k]) { px4[k * 4] = rgb[k * 3]; px4[k * 4 + 1] = rgb[k * 3 + 1]; px4[k * 4 + 2] = rgb[k * 3 + 2]; px4[k * 4 + 3] = veil ? alpha[k] * 0.6 : alpha[k]; }
      patch = { x: X0, y: Y0, w, h, data: px4 };
    }
    const out = { box: { x: l, y: t, w: r - l + 1, h: b - t + 1 }, bg: pick.bg.map(Math.round), fg, solid, real, mid: (T + B) / 2, size: (est || lineH) * 0.95, patch };
    if (solid && pick.bg2 && dist(pick.bg, pick.bg2) > 20) Object.assign(out, { bg2: pick.bg2.map(Math.round), dir: pick.dir });
    return out;
  };
})();
