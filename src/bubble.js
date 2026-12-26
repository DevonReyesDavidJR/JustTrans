// Tìm màu nền quanh chữ và nới ô chữ ra tới mép bong bóng.
(() => {
  const MT = (globalThis.MT ||= {});
  const near = (d, i, c) => Math.abs(d[i] - c[0]) + Math.abs(d[i + 1] - c[1]) + Math.abs(d[i + 2] - c[2]) < 60;

  // data: điểm ảnh RGBA rộng W cao H; box {x,y,w,h} tính bằng điểm ảnh trong vùng đó.
  MT.refine = (data, W, H, box) => {
    let l = Math.max(0, Math.round(box.x)), t = Math.max(0, Math.round(box.y));
    let r = Math.min(W - 1, Math.round(box.x + box.w)), b = Math.min(H - 1, Math.round(box.y + box.h));
    const bins = new Map();
    // Lấy cả vành 8px quanh ô, để chữ in đậm không bị nhầm là nền.
    for (let y = Math.max(0, t - 8); y <= Math.min(H - 1, b + 8); y++) for (let x = Math.max(0, l - 8); x <= Math.min(W - 1, r + 8); x++) {
      const i = (y * W + x) * 4;
      const k = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
      const e = bins.get(k) || [0, 0, 0, 0];
      e[0] += data[i]; e[1] += data[i + 1]; e[2] += data[i + 2]; e[3]++;
      bins.set(k, e);
    }
    let top = [255, 255, 255, 1];
    let best = 0;
    for (const e of bins.values()) if (e[3] > best) { best = e[3]; top = e; }
    const bg = [0, 1, 2].map((c) => Math.round(top[c] / top[3]));

    let hit = 0, all = 0;
    for (let y = t; y <= b; y += 2) for (let x = l; x <= r; x += 2) { all++; if (near(data, (y * W + x) * 4, bg)) hit++; }
    const solid = all > 0 && hit / all > 0.5;

    // Một hàng/cột: có sạch chữ không, và nét mực có chạm hai đầu không (viền bong bóng thì chạm, chữ thì không).
    const line = (side, p, m = 0) => { // m: đọc dư hai đầu, vì ô AI khoanh thường sát nét chữ
      const horizontal = side === 't' || side === 'b';
      const from = Math.max(0, (horizontal ? l : t) - m), to = Math.min(horizontal ? W - 1 : H - 1, (horizontal ? r : b) + m), n = to - from + 1, end = Math.max(2, Math.round(n * 0.04));
      let ink = 0, touches = false;
      for (let q = from; q <= to; q++) {
        if (near(data, (horizontal ? p * W + q : q * W + p) * 4, bg)) continue;
        ink++;
        if (q - from < end || to - q < end) touches = true;
      }
      return { clean: !touches && ink <= n * 0.004, touches };
    };
    const last = { t: 0, l: 0, b: H - 1, r: W - 1 };
    const inside = (side, p) => p >= 0 && p <= last[side === 't' || side === 'b' ? 'b' : 'r'];

    // AI có thể khoanh hụt vào nét chữ hoặc sót một ký tự: dời mép ra tới khi chữ nằm trọn bên trong.
    const settle = (side, p, dir, gap) => {
      let edge = null, idle = 0, run = 0;
      for (let q = p; inside(side, q); q += dir) {
        const v = line(side, q, 8);
        if (v.clean) {
          if (edge === null || run) edge = q;
          run = 0;
          if (++idle > gap) break;
        } else {
          if (++run > (edge === null ? 18 : 48) || (edge !== null && v.touches)) break;
          idle = 0;
        }
      }
      return edge ?? Math.max(0, Math.min(last[side === 't' || side === 'b' ? 'b' : 'r'], p + dir * 5));
    };
    const limX = Math.round(box.w * 0.35 + 24), limY = Math.round(box.h * 0.45 + 24);
    if (solid) {
      l = settle('l', l, -1, 16); r = settle('r', r, 1, 16);
      t = settle('t', t, -1, 10); b = settle('b', b, 1, 10);
      // Nới đều bốn phía tới khi chạm viền, để chữ Việt có thêm chỗ.
      const open = { l: limX, r: limX, t: limY, b: limY };
      for (let more = true; more;) {
        more = false;
        for (const [side, dir] of [['l', -1], ['r', 1], ['t', -1], ['b', 1]]) {
          if (open[side] <= 0) continue;
          const q = { l, r, t, b }[side] + dir;
          if (!inside(side, q) || !line(side, q).clean) { open[side] = 0; continue; }
          open[side]--; more = true;
          if (side === 'l') l = q; else if (side === 'r') r = q; else if (side === 't') t = q; else b = q;
        }
      }
    } else {
      l = Math.max(0, l - 6); t = Math.max(0, t - 6); r = Math.min(W - 1, r + 6); b = Math.min(H - 1, b + 6);
    }
    return { box: { x: l, y: t, w: r - l + 1, h: b - t + 1 }, bg, solid };
  };
})();
