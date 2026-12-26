// Tự cập nhật từ GitHub: tải bản mới rồi ghi vào đúng thư mục cài đặt mà người dùng đã cho phép.
(() => {
  const MT = (globalThis.MT ||= {});
  const REPO = 'DevonReyesDavidJR/JustTrans';
  const API = `https://api.github.com/repos/${REPO}`;
  // Chỉ những tệp này được ghi. config.local.json (chứa key) không bao giờ bị đụng tới.
  const ALLOWED = /^(manifest\.json|README\.md|(src|icons)\/[\w.-]+)$/;

  MT.isNewer = (a, b) => {
    const [x, y] = [a, b].map((v) => String(v).split('.').map(Number));
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  };

  const get = async (url, accept) => {
    const r = await fetch(url, { cache: 'no-store', credentials: 'omit', headers: accept ? { accept } : {}, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`GitHub trả về lỗi ${r.status}`);
    return r;
  };
  const raw = (sha, path) => `https://raw.githubusercontent.com/${REPO}/${sha}/${path}`;

  // Trả về {version, sha} của bản đang có trên nhánh main.
  MT.latest = async () => {
    const sha = (await (await get(`${API}/commits/main`, 'application/vnd.github.sha')).text()).trim();
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('GitHub trả về dữ liệu lạ');
    const { version } = await (await get(raw(sha, 'manifest.json'))).json();
    return { version, sha };
  };

  // Mã kiểm tra của git: bảo đảm tệp tải về nguyên vẹn và thuộc đúng bản này.
  const gitHash = async (bytes) => {
    const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
    const all = new Uint8Array(head.length + bytes.length);
    all.set(head); all.set(bytes, head.length);
    return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map((b) => b.toString(16).padStart(2, '0')).join('');
  };

  MT.download = async (sha) => {
    const { tree, truncated } = await (await get(`${API}/git/trees/${sha}?recursive=1`)).json();
    const files = tree.filter((f) => f.type === 'blob' && ALLOWED.test(f.path));
    if (truncated || !files.some((f) => f.path === 'manifest.json')) throw new Error('Bản mới thiếu tệp');
    return Promise.all(files.map(async (f) => {
      const bytes = new Uint8Array(await (await get(raw(sha, f.path))).arrayBuffer());
      if ((await gitHash(bytes)) !== f.sha) throw new Error('Tệp tải về bị hỏng: ' + f.path);
      return { path: f.path, bytes };
    }));
  };

  const write = async (dir, path, bytes) => {
    const parts = path.split('/'), name = parts.pop();
    for (const p of parts) dir = await dir.getDirectoryHandle(p, { create: true });
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(bytes);
    await w.close();
  };
  // manifest.json ghi cuối cùng: nếu đứt giữa chừng thì lần sau vẫn thấy còn bản mới để ghi lại.
  MT.writeFiles = async (dir, files) => {
    for (const f of [...files].sort((a, b) => (a.path === 'manifest.json') - (b.path === 'manifest.json'))) await write(dir, f.path, f.bytes);
  };

  // Thử ghi một tệp rồi đọc lại qua chính extension: chỉ đúng khi đây là thư mục đang cài.
  MT.isInstallDir = async (dir) => {
    try { await dir.getFileHandle('manifest.json'); } catch { return false; }
    const name = 'update-check.txt', mark = crypto.randomUUID();
    try {
      await write(dir, name, new TextEncoder().encode(mark));
      return (await (await fetch(chrome.runtime.getURL(name), { cache: 'no-store' })).text()) === mark;
    } catch { return false; } finally { await dir.removeEntry(name).catch(() => {}); }
  };

  const db = () => new Promise((ok, no) => {
    const r = indexedDB.open('mt-update', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('h');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const store = async (mode, fn) => {
    const d = await db();
    return new Promise((ok, no) => { const q = fn(d.transaction('h', mode).objectStore('h')); q.onsuccess = () => { ok(q.result); d.close(); }; q.onerror = () => { no(q.error); d.close(); }; });
  };
  MT.getDir = () => store('readonly', (s) => s.get('dir')).catch(() => undefined);
  MT.setDir = (h) => store('readwrite', (s) => s.put(h, 'dir'));

  MT.check = async () => {
    const { version, sha } = await MT.latest();
    const update = MT.isNewer(version, chrome.runtime.getManifest().version) ? { version, sha } : null;
    await chrome.storage.local.set({ update, updateChecked: Date.now() });
    await chrome.action.setBadgeText({ text: update ? 'Mới' : '' });
    await chrome.action.setBadgeBackgroundColor({ color: '#1f5fd0' });
    return update;
  };

  // Trả về 'done', 'permission' (Chrome cần người dùng bấm cho phép lại) hoặc 'nodir'.
  MT.install = async (update) => {
    const dir = await MT.getDir();
    if (!dir) return 'nodir';
    if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') return 'permission';
    if (!(await MT.isInstallDir(dir))) return 'nodir';
    await MT.writeFiles(dir, await MT.download(update.sha));
    await chrome.storage.local.set({ update: null, updatedTo: update.version });
    return 'done';
  };
})();
