// Nhận ra các chương thuộc cùng một bộ từ địa chỉ trang.
(() => {
  const MT = (globalThis.MT ||= {});
  const CH = /(^|[-_.])(chapter|chap|chuong|episode|ep|viewer|detail)([-_.]?\d.*)?$/i;
  MT.seriesKey = (href) => {
    const u = new URL(href);
    const segs = u.pathname.split('/').filter(Boolean);
    const out = [];
    for (const seg of segs) {
      const m = CH.exec(seg);
      if (m) {
        const head = seg.slice(0, m.index);
        if (head) out.push(head);
        break;
      }
      if (out.length >= 2 && /^\d+([-_.]\d+)?$/.test(seg)) break;
      out.push(seg);
    }
    const id = ['titleId', 'title_no', 'manga_id', 'series_id', 'series'].map((k) => u.searchParams.get(k)).find(Boolean);
    return u.hostname.replace(/^www\./, '') + '/' + out.join('/') + (id ? '#' + id : '');
  };
})();
