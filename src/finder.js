// Tìm ảnh truyện trong trang, kể cả ảnh chưa tải.
(() => {
  const MT = (globalThis.MT ||= {});
  const LAZY = ['data-src', 'data-lazy-src', 'data-original', 'data-url', 'data-lazy', 'data-cfsrc', 'data-image', 'data-full-url'];
  const loaded = (el) => el.complete && el.naturalWidth >= 200 && el.naturalHeight >= 40;

  MT.imageUrl = (el) => {
    let lazy = null;
    for (const a of LAZY) {
      const v = el.getAttribute(a)?.trim();
      if (v && !v.startsWith('data:')) { try { lazy = new URL(v, document.baseURI).href; break; } catch { /* không phải địa chỉ */ } }
    }
    if (loaded(el)) return { url: el.currentSrc || el.src, lazy: false };
    if (lazy) return { url: lazy, lazy: true };
    const src = el.currentSrc || el.src;
    if (el.complete && el.naturalWidth) return null; // ảnh nhỏ: biểu tượng, vòng xoay chờ
    return src && !src.startsWith('data:') ? { url: src, lazy: true } : null;
  };

  const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

  MT.findPages = () => {
    const all = [...document.images].flatMap((el) => {
      const u = MT.imageUrl(el);
      return u ? [{ el, ...u, rect: el.getBoundingClientRect() }] : [];
    });
    const big = all.filter((p) => p.rect.width >= 300 && (loaded(p.el) ? p.el.naturalHeight >= 150 : true));
    if (!big.length) return [];
    // Khung truyện là phần tử nhỏ nhất chứa phần lớn diện tích ảnh lớn.
    const weight = new Map();
    let total = 0;
    for (const p of big) {
      const w = Math.max(p.rect.height, 200);
      total += w;
      for (let n = p.el.parentElement; n; n = n.parentElement) weight.set(n, (weight.get(n) || 0) + w);
    }
    let box = document.body;
    for (const [n, w] of weight) if (w >= total * 0.8 && box.contains(n)) box = n;
    const width = median(big.filter((p) => box.contains(p.el)).map((p) => p.rect.width));
    return all.filter((p) => box.contains(p.el)
      && !(p.rect.width && p.rect.width < width * 0.6 && loaded(p.el))
      && !(loaded(p.el) && p.el.naturalHeight / p.el.naturalWidth < 0.15));
  };

  // Nhiều trang ghép cả chương thành vài dải rất dài (700 x 30000). Chia mỗi dải thành các đoạn cỡ một nhóm trang,
  // để dịch theo chỗ đang đọc thay vì gửi cả dải một lượt. Trả về số đoạn.
  MT.splitCount = (ratio) => (ratio > 9 ? Math.round(ratio / 6) : 1);

  // Vị trí chỉ đáng tin khi ảnh đã tải hoặc trang đã chừa sẵn chỗ.
  MT.placed = (el, r) => r.width > 1 && r.height > 1 && (loaded(el) || r.height > r.width * 0.3);
})();
