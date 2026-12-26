// Từ danh sách ảnh tới danh sách ô chữ đã dịch.
(() => {
  const MT = (globalThis.MT ||= {});
  const MAX_W = 1000, PER_REQUEST = 4, EDGE = 400, S = 4;

  const hex = async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const base64 = (blob) => blob.arrayBuffer().then((b) => {
    const u = new Uint8Array(b);
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    return btoa(s);
  });

  const load = async (src, download) => {
    try {
      const blob = await download(src);
      const bytes = await blob.arrayBuffer();
      const bitmap = await createImageBitmap(blob);
      return { bitmap, hash: await hex(bytes) };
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

  // images: [{url} | {dataUrl}]; prev/next: ảnh liền kề, chỉ tải khi mép nhóm cắt ngang tranh.
  MT.translateBatch = async ({ images, prev, next, notes = '', rev = 0, context, download, ask, cache }) => {
    const loaded = await Promise.all(images.map((s) => load(s, download)));
    const failed = loaded.flatMap((v, i) => (v ? [] : [i]));
    const good = loaded.flatMap((v, i) => (v ? [{ ...v, img: i }] : []));
    if (!good.length) return { regions: [], failed };

    const key = await hex(new TextEncoder().encode(JSON.stringify([7, notes, rev, loaded.map((v) => v?.hash)])));
    const hit = await cache.get(key);
    if (hit) return { regions: hit, failed, cached: true };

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
    const chunks = [];
    for (let i = 0; i < tiles.length; i += PER_REQUEST) chunks.push(tiles.slice(i, i + PER_REQUEST));
    const boxes = [];
    for (const chunk of chunks) {
      const data = await Promise.all(chunk.map(async (t) => {
        const [c] = draw(spans, width, 0, t.y0, width, t.y1 - t.y0);
        return base64(await c.convertToBlob({ type: 'image/jpeg', quality: 0.88 }));
      }));
      for (const b of await ask({ tiles: data, notes, context })) {
        const t = chunk[b.i], h = t.y1 - t.y0;
        boxes.push({ x: b.x * width, y: t.y0 + b.y * h, w: b.w * width, h: b.h * h, c: b.c, src: b.src, vi: b.vi });
      }
    }

    const regions = [];
    const unique = MT.dedupe(boxes);
    for (const b of unique) {
      if (!MT.toImageRegion(b, spans, width)) continue; // thuộc về nhóm bên cạnh
      const mx = Math.max(80, b.w * 0.4) + 40, my = Math.max(100, b.h) + 40;
      const x0 = Math.max(0, b.x - mx), y0 = Math.max(0, b.y - my);
      const x1 = Math.min(width, b.x + b.w + mx), y1 = Math.min(y, b.y + b.h + my);
      const [c, g] = draw(spans, width, x0, y0, x1 - x0, y1 - y0);
      const r = MT.refine(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { x: b.x - x0, y: b.y - y0, w: b.w, h: b.h }, b.c,
        unique.filter((o) => o !== b).map((o) => ({ x: o.x - x0, y: o.y - y0, w: o.w, h: o.h })), b.src.replace(/\s/g, '').length);
      const at = { ...r.box, x: r.box.x + x0, y: r.box.y + y0 };
      const pos = MT.toImageRegion(at, spans, width);
      let patch;
      {
        const p = new OffscreenCanvas(r.patch.w, r.patch.h);
        p.getContext('2d').putImageData(new ImageData(r.patch.data, r.patch.w, r.patch.h), 0, 0);
        patch = 'data:image/webp;base64,' + (await base64(await p.convertToBlob({ type: 'image/webp', quality: 0.85 })));
      }
      if (pos) {
        const ky = pos.h / r.box.h, dx = r.patch.x - r.box.x, dy = r.patch.y - r.box.y;
        regions.push({ ...pos, patch, at: { x: pos.x + dx / width, y: pos.y + dy * ky, w: r.patch.w / width, h: r.patch.h * ky }, size: r.size / width, src: b.src, vi: b.vi, bg: r.bg, bg2: r.bg2, dir: r.dir, fg: r.fg, solid: r.solid });
      }
    }
    for (const s of spans) s.bitmap.close();
    if (!failed.length) await cache.set(key, regions);
    return { regions, failed };
  };
})();
