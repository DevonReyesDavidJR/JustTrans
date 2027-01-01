// Cắt cột ảnh thành từng đoạn vừa cho AI đọc, và quy đổi tọa độ trở lại ảnh gốc.
(() => {
  const MT = (globalThis.MT ||= {});

  // uniform(y) = true khi hàng y chỉ có một màu, tức là cắt ở đó không chạm vào chữ.
  MT.planTiles = (total, uniform, { target = 1400, min = 700, max = 1800, overlap = 260, step = 4 } = {}) => {
    const tiles = [];
    let y = 0;
    while (total - y > max) {
      let cut = null;
      for (let d = 0; d <= Math.max(target - min, max - target) && cut === null; d += step) {
        for (const c of [y + target + d, y + target - d]) {
          if (c >= y + min && c <= y + max && uniform(c)) { cut = c; break; }
        }
      }
      tiles.push({ y0: y, y1: cut ?? y + target });
      y = cut ?? y + target - overlap;
    }
    if (total > y) tiles.push({ y0: y, y1: total });
    return tiles;
  };

  const area = (r) => r.w * r.h;
  MT.overlap = (a, b) => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? (w * h) / Math.max(1e-9, Math.min(area(a), area(b))) : 0;
  };

  // Cùng một câu, vị trí lệch nhau chút ít vì được đọc từ hai đoạn ảnh khác nhau.
  const same = (a, b) => a.src && a.src === b.src && Math.abs(a.y + a.h / 2 - b.y - b.h / 2) < Math.max(a.h, b.h) && MT.overlap({ ...a, y: 0, h: 1 }, { ...b, y: 0, h: 1 }) > 0.5;

  // Bong bóng nằm ở phần gối nhau xuất hiện hai lần: giữ bản đầy đủ hơn.
  MT.dedupe = (regions) => {
    const kept = [];
    for (const r of [...regions].sort((a, b) => area(b) - area(a))) {
      if (!kept.some((k) => MT.overlap(k, r) > 0.5 || same(k, r))) kept.push(r);
    }
    return kept.sort((a, b) => a.y - b.y || a.x - b.x);
  };

  // spans: các ảnh xếp dọc trong cột, {img, y0, h}. Trả về tỉ lệ theo ảnh chứa tâm của ô chữ;
  // y có thể âm hoặc vượt 1 khi bong bóng nằm vắt qua hai ảnh.
  // cy: tâm của chữ, khi đã biết chính xác hơn tâm ô.
  MT.toImageRegion = (box, spans, width, cy = box.y + box.h / 2) => {
    const s = spans.find((v) => cy >= v.y0 && cy < v.y0 + v.h);
    if (!s || s.img < 0) return null;
    return { img: s.img, x: box.x / width, y: (box.y - s.y0) / s.h, w: box.w / width, h: box.h / s.h };
  };
})();
