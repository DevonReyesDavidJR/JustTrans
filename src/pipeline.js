// Từ danh sách ảnh tới danh sách ô chữ đã dịch.
(() => {
  const MT = (globalThis.MT ||= {});
  const MAX_W = 1000, PER_REQUEST = 10, EDGE = 400, S = 4;

  const hex = async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const base64 = (blob) => blob.arrayBuffer().then((b) => {
    const u = new Uint8Array(b);
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    return btoa(s);
  });

  /* Truyện đã có sẵn tiếng Việt: giữ nguyên. Nhận ra bằng chữ cái chỉ tiếng Việt mới có; câu dịch ra y như cũ thì cũng không cần vẽ lại. */
  const plain = (v) => String(v || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  MT.isViet = (v) => !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(v) && /[ăđĩũơưạ-ỹ]/i.test(String(v || '').normalize('NFC'));
  const keep = (b) => MT.isViet(b.src) || plain(b.src) === plain(b.vi);

  const open = async (src, download) => {
    const blob = await download(src);
    const [bitmap, hash] = await Promise.all([createImageBitmap(blob), blob.arrayBuffer().then(hex)]);
    return { bitmap, hash };
  };
  // Dải ảnh dài được nhiều nhóm dùng chung: giữ lại ít lâu để không tải và giải nén lại cho từng đoạn.
  const strips = new Map();
  let sweep;
  const forget = (url) => { strips.get(url)?.then((v) => v.bitmap.close(), () => {}); strips.delete(url); };
  const strip = (src, download) => {
    const got = strips.get(src.url) || open(src, download);
    strips.delete(src.url);
    strips.set(src.url, got); // dùng gần nhất nằm cuối
    got.catch(() => strips.delete(src.url));
    if (strips.size > 2) forget(strips.keys().next().value);
    clearTimeout(sweep);
    sweep = setTimeout(() => [...strips.keys()].forEach(forget), 60000);
    return got;
  };
  const load = async (src, download) => {
    try {
      if (!src.part) return await open(src, download);
      const v = await (src.url ? strip(src, download) : open(src, download)), H = v.bitmap.height;
      const y0 = Math.round(src.part[0] * H), y1 = Math.round(src.part[1] * H);
      const bitmap = await createImageBitmap(v.bitmap, 0, y0, v.bitmap.width, y1 - y0);
      if (!src.url) v.bitmap.close();
      return { bitmap, hash: `${v.hash}:${y0}-${y1}` };
    } catch { return null; }
  };

  const draw = (spans, width, x, y, w, h, scale = 1) => {
    const c = new OffscreenCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    for (const s of spans) {
      const a = Math.max(y, s.y0), b = Math.min(y + h, s.y0 + s.h);
      if (b <= a) continue;
      const k = s.bitmap.width / width;
      g.drawImage(s.bitmap, x * k, s.srcY + (a - s.y0) * k, w * k, (b - a) * k, 0, (a - y) * scale, w * scale, (b - a) * scale);
    }
    return [c, g];
  };

  const uniformRows = (spans, width, total) => {
    const flags = [];
    for (let y = 0; y < total; y += 8000) {
      const h = Math.min(8000, total - y);
      const [c, g] = draw(spans, width, 0, y, width, h, 1 / S);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      for (let r = 0; r < c.height; r++) {
        let ok = true;
        const o = r * c.width * 4;
        for (let i = o; ok && i < o + c.width * 4; i += 4) {
          ok = Math.abs(d[i] - d[o]) + Math.abs(d[i + 1] - d[o + 1]) + Math.abs(d[i + 2] - d[o + 2]) < 36;
        }
        flags.push(ok);
      }
    }
    return flags;
  };

  // onRegions: nhận từng ô chữ ngay khi AI đọc xong; kết quả trả về mới là bản đầy đủ.
  // images: [{url} | {dataUrl}], kèm part [từ, tới] nếu chỉ lấy một đoạn của dải dài; prev/next: ảnh liền kề, chỉ tải khi mép nhóm cắt ngang tranh.
  MT.translateBatch = async ({ images, prev, next, notes = '', rev = 0, context, download, ask, cache, onRegions, fresh = false }) => {
    const loaded = await Promise.all(images.map((s) => load(s, download)));
    const failed = loaded.flatMap((v, i) => (v ? [] : [i]));
    const good = loaded.flatMap((v, i) => (v ? [{ ...v, img: i }] : []));
    if (!good.length) return { regions: [], failed, blocked: [] };

    const tall = images.flatMap((s, i) => { const b = loaded[i]?.bitmap, ratio = b ? b.height / b.width : 1; return !s.part && s.url && ratio > 12 ? [{ img: i, ratio }] : []; });
    if (tall.length) { good.forEach((v) => v.bitmap.close()); return { regions: [], failed: [], blocked: [], tall }; }

    const key = await hex(new TextEncoder().encode(JSON.stringify([13, notes, rev, loaded.map((v) => v?.hash)])));
    // fresh: người đọc bấm thử lại phần bị từ chối, nên không lấy bản đã lưu.
    const hit = !fresh && (await cache.get(key));
    if (hit) return { ...(Array.isArray(hit) ? { regions: hit, blocked: [] } : hit), failed, cached: true };

    const width = Math.min(MAX_W, Math.max(...good.map((v) => v.bitmap.width)));
    let y = 0;
    let spans = good.map((v) => {
      const s = { img: v.img, bitmap: v.bitmap, srcY: 0, y0: y, h: (v.bitmap.height * width) / v.bitmap.width };
      y += s.h;
      return s;
    });
    let rows = uniformRows(spans, width, y);
    const extra = async (src, atEnd) => {
      const v = src && (await load(src, download));
      if (!v) return;
      const k = v.bitmap.width / width;
      const h = Math.min(EDGE, v.bitmap.height / k);
      const s = { img: -1, bitmap: v.bitmap, srcY: atEnd ? 0 : v.bitmap.height - h * k, y0: 0, h };
      spans = atEnd ? [...spans, s] : [s, ...spans];
    };
    const [top, bottom] = [rows[0] && rows[1], rows.at(-1) && rows.at(-2)];
    if (!top && loaded[0]) await extra(prev, false);
    if (!bottom && loaded.at(-1)) await extra(next, true);
    if (spans.length !== good.length) {
      y = 0;
      for (const s of spans) { s.y0 = y; y += s.h; }
      rows = uniformRows(spans, width, y);
    }
    const uniform = (v) => rows[Math.floor(v / S)] ?? false;

    const tiles = MT.planTiles(y, uniform, { step: S }).filter((t) => {
      for (let v = t.y0; v < t.y1; v += S) if (!uniform(v)) return true;
      return false; // đoạn trống trơn, không cần gửi
    });
    const count = Math.ceil(tiles.length / PER_REQUEST), chunks = [];
    for (let i = 0; i < count; i++) chunks.push(tiles.slice(Math.round((i * tiles.length) / count), Math.round(((i + 1) * tiles.length) / count)));

    const cropOf = (b) => {
      const mx = Math.max(80, b.w * 0.4) + 40, my = Math.max(100, b.h) + 40;
      const x0 = Math.max(0, b.x - mx), y0 = Math.max(0, b.y - my);
      return { x: x0, y: y0, w: Math.min(width, b.x + b.w + mx) - x0, h: Math.min(y, b.y + b.h + my) - y0 };
    };
    // Xóa nét chữ gốc của một câu và tính chỗ đặt câu dịch. Chỉ làm lại khi sau đó có thêm câu khác nằm sát bên.
    const made = new Map();
    const toRegion = (b, all) => {
      const crop = cropOf(b), old = made.get(b);
      const near = all.filter((o) => o !== b && MT.overlap(o, crop) > 0);
      if (!old || near.length !== old.near.length || near.some((o) => !old.near.includes(o))) made.set(b, { near, region: build(b, near, crop) });
      return made.get(b).region;
    };
    const build = async (b, near, { x: x0, y: y0, w, h }) => {
      // Bong bóng vắt qua hai nhóm: mỗi nhóm nhận một ô AI khoanh hơi khác nhau, nên quyết định theo nét chữ thật,
      // kẻo nhóm nào cũng tưởng câu này thuộc nhóm bên cạnh rồi bỏ sót.
      const cy = b.y + b.h / 2;
      if (![-80, 0, 80].some((d) => MT.toImageRegion(b, spans, width, cy + d))) return null;
      const [c, g] = draw(spans, width, x0, y0, w, h);
      const r = MT.refine(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { x: b.x - x0, y: b.y - y0, w: b.w, h: b.h, sure: b.sure, bubble: b.bubble, ink: b.ink }, b.c,
        near.map((o) => ({ x: o.x - x0, y: o.y - y0, w: o.w, h: o.h })), b.src.replace(/\s/g, '').length);
      const pos = MT.toImageRegion({ ...r.box, x: r.box.x + x0, y: r.box.y + y0 }, spans, width, r.mid + y0);
      if (!pos) return null;
      const p = new OffscreenCanvas(r.patch.w, r.patch.h);
      p.getContext('2d').putImageData(new ImageData(r.patch.data, r.patch.w, r.patch.h), 0, 0);
      const patch = 'data:image/webp;base64,' + (await base64(await p.convertToBlob({ type: 'image/webp', quality: 0.85 })));
      const ky = pos.h / r.box.h, dx = r.patch.x - r.box.x, dy = r.patch.y - r.box.y;
      return { ...pos, patch, at: { x: pos.x + dx / width, y: pos.y + dy * ky, w: r.patch.w / width, h: r.patch.h * ky }, size: r.size / width, src: b.src, who: b.who, vi: b.vi, bg: r.bg, bg2: r.bg2, dir: r.dir, fg: r.fg, solid: r.solid, bubble: !!b.bubble || r.solid };
    };
    const toRegions = async (list, all) => {
      const out = [];
      for (const b of list) { const r = await toRegion(b, all); if (r) out.push(r); }
      return out;
    };

    // Một đoạn bị AI từ chối làm hỏng cả lượt: chia đôi rồi gửi lại cho tới khi chỉ còn bỏ đúng đoạn đó.
    // Lượt gửi lại không kèm thoại phía trước, vì chính phần thoại ấy cũng có thể là thứ bị chặn.
    const refused = [];
    let viet = 0;
    const translate = async (chunk, context) => {
      try { return await once(chunk, context); } catch (e) {
        if (e.kind !== 'blocked') throw e;
        if (chunk.length === 1) { refused.push({ ...chunk[0], reason: e.message }); return []; }
        const half = chunk.length >> 1;
        return (await Promise.all([chunk.slice(0, half), chunk.slice(half)].map((c) => translate(c, [])))).flat();
      }
    };
    const once = async (chunk, context) => {
      const data = await Promise.all(chunk.map(async (t) => {
        const [c] = draw(spans, width, 0, t.y0, width, t.y1 - t.y0);
        return base64(await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 }));
      }));
      const placed = new Map(), key = (b) => JSON.stringify(b);
      const place = (b, far) => {
        const t = chunk[b.i], h = t.y1 - t.y0;
        const box = { x: b.x * width, y: t.y0 + b.y * h, w: b.w * width, h: b.h * h };
        // Khoanh lệch thì kéo ô về đúng chữ thật: dò quanh đó trước, không thấy thì dò cả đoạn ảnh AI đã xem.
        const chars = b.src.replace(/\s/g, '').length, latin = /^[\x20-\u024f\u2010-\u2027]+$/.test(b.src), 
          taken = [...placed.values()].filter((o) => o.tile === t || o.src !== b.src); // cùng một câu đọc từ hai đoạn gối nhau thì được nhận chung chỗ
        const seek = (x0, y0, x1, y1, far) => {
          [x0, y0, x1, y1] = [Math.max(0, x0), Math.max(0, y0), Math.min(width, x1), Math.min(y, y1)].map(Math.round);
          const [c, g] = draw(spans, width, x0, y0, x1 - x0, y1 - y0), shift = (o, k) => ({ ...o, x: o.x + k * x0, y: o.y + k * y0 });
          return shift(MT.locate(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, shift(box, -1), b.c, taken.map((o) => shift(o, -1)), chars, { far, latin }), 1);
        };
        const mx = box.w * 0.5 + 40, my = Math.max(200, box.h * 1.2);
        let found = far ? seek(0, t.y0, width, t.y1, true) : seek(box.x - mx, box.y - my, box.x + box.w + mx, box.y + box.h + my, false);
        if (far && !found.sure) found = box;
        // Quanh đó không có chữ nào: đợi mọi câu khác nhận xong chữ của mình rồi mới dò xa, kẻo lấy nhầm chữ của câu khác.
        if (!far && chars >= 4 && !found.sure && found.x === box.x && found.y === box.y) return null;
        return { ...found, tile: t, c: b.c, src: b.src, who: b.who, vi: b.vi };
      };
      const same = (b) => { const k = key(b); if (!placed.has(k)) { const r = place(b, false); if (!r) return null; placed.set(k, r); } return placed.get(k); };
      const settle = (list) => {
        const first = list.map(same);
        return list.map((b, i) => first[i] || placed.get(key(b)) || (placed.set(key(b), place(b, true)), placed.get(key(b))));
      };

      // Câu vừa về là vẽ ngay. Câu chạm vào phần gối giữa hai đoạn có thể bị cắt cụt nên để lại cho bản đầy đủ.
      const seen = [];
      let queue = Promise.resolve();
      const onBox = (raw) => {
        if (keep(raw)) return;
        const b = same(raw), own = chunk[raw.i];
        if (!b) return;
        if (seen.some((o) => MT.overlap(o, b) > 0.5)) return;
        seen.push(b);
        if (tiles.some((t) => t !== own && t.y0 < b.y + b.h && t.y1 > b.y)) return;
        queue = queue.then(async () => { const r = await toRegion(b, seen); if (r) onRegions([r]); }).catch(() => {});
      };
      /* Kết quả AI được lưu theo từng đoạn ảnh, tách khỏi phần xóa chữ: sau này đổi cách vẽ, đổi cách gộp nhóm
         hay dịch lại sau khi lỗi giữa chừng đều không tốn lượt cho những đoạn đã có. */
      const ids = await Promise.all(data.map((d) => hex(new TextEncoder().encode(JSON.stringify(['ai', 1, notes, rev, d])))));
      const known = await Promise.all(ids.map((id) => (fresh ? null : cache.get(id))));
      const boxes = known.flatMap((list, i) => (list || []).map((b) => ({ ...b, i }))), todo = [...data.keys()].filter((i) => !known[i]);
      if (onRegions) boxes.forEach(onBox);
      if (todo.length) {
        const back = (b) => ({ ...b, i: todo[b.i] });
        const got = (await ask({ tiles: todo.map((i) => data[i]), notes, context, onBox: onRegions && ((b) => onBox(back(b))) })).map(back);
        boxes.push(...got);
        for (const i of todo) await cache.set(ids[i], got.filter((b) => b.i === i));
      }
      await queue;
      viet += boxes.filter((b) => MT.isViet(b.src)).length;
      return settle(boxes.filter((b) => !keep(b)));
    };
    const parts = await Promise.all(chunks.map((c) => translate(c, context)));

    const unique = MT.dedupe(parts.flat());
    const regions = await toRegions(unique, unique);
    // Ảnh nào có phần bị từ chối: [{img, reason}]
    const blocked = spans.filter((s) => s.img >= 0).flatMap((s) => {
      const t = refused.find((v) => Math.min(v.y1, s.y0 + s.h) - Math.max(v.y0, s.y0) > 40);
      return t ? [{ img: s.img, reason: t.reason }] : [];
    });
    for (const s of spans) s.bitmap.close();
    if (!failed.length) await cache.set(key, blocked.length ? { regions, blocked } : regions);
    return { regions, failed, blocked, viet };
  };
})();
