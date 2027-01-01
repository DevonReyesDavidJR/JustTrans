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

  // Trang giới thiệu của bộ: phần địa chỉ đứng trước số chương. Không suy ra được thì null.
  MT.seriesPage = (href) => {
    const u = new URL(href), path = MT.seriesKey(href).replace(/#.*$/, '').split('/').slice(1).join('/');
    return path && u.pathname.replace(/^\/|\/$/g, '') !== path ? `${u.origin}/${path}` : null;
  };
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  const plain = (s) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => {
    if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
  }).replace(/\s+/g, ' ').trim();
  // Lời giới thiệu dài nhất trong các thẻ meta của trang.
  MT.synopsis = (html) => (html.match(/<meta\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi) || [])
    .filter((m) => /(?:name|property)\s*=\s*["']?(?:og:|twitter:)?description\b/i.test(m))
    .map((m) => { const c = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m); return plain(c?.[1] ?? c?.[2] ?? ''); })
    .reduce((a, b) => (b.length > a.length ? b : a), '').slice(0, 1200);

  // Các từ xưng hô có trong phần vai vế.
  const PRONOUN = /(?<!\p{L})(con|mẹ|má|bố|ba|cha|ông|bà|cháu|anh|chị|em|cô|chú|bác|dì|cậu|tớ|tôi|bạn|ta|ngươi|mày|tao|trẫm|khanh|thần|hắn|nàng|chàng|thiếp|sếp)(?!\p{L})/giu;
  MT.pronouns = (relations = '') => (/^chưa rõ/i.test(relations) ? [] : [...new Set((relations.replace(/\([^)]*\)/g, '').match(/(?:xưng|gọi)[^;.,:–]*|[^\s]+\/[^\s]+/gi) || []).join(' ').toLowerCase().match(PRONOUN) || [])]);
})();
