// Lưu kết quả dịch trên máy để đọc lại không tốn lượt.
(() => {
  const MT = (globalThis.MT ||= {});
  const MAX = 5000;
  let dbp;
  const open = () => (dbp ||= new Promise((ok, no) => {
    const r = indexedDB.open('mt-cache', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('r', { keyPath: 'k' }).createIndex('t', 't');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { dbp = null; no(r.error); };
  }));
  const run = async (mode, fn) => {
    const store = (await open()).transaction('r', mode).objectStore('r');
    return new Promise((ok, no) => { const q = fn(store); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  };
  MT.cache = {
    get: (k) => run('readonly', (s) => s.get(k)).then((r) => r?.v, () => undefined),
    async set(k, v) {
      try {
        await run('readwrite', (s) => s.put({ k, v, t: Date.now() }));
        let extra = (await run('readonly', (s) => s.count())) - MAX;
        if (extra > 0) {
          await run('readwrite', (s) => {
            const q = s.index('t').openCursor();
            q.addEventListener('success', () => { const c = q.result; if (c && extra-- > 0) { c.delete(); c.continue(); } });
            return q;
          });
        }
      } catch { /* hết chỗ lưu thì vẫn đọc được, chỉ là không lưu lại */ }
    },
    count: () => run('readonly', (s) => s.count()),
    clear: () => run('readwrite', (s) => s.clear()),
  };
})();
