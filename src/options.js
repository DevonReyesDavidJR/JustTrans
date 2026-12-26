const $ = (id) => document.getElementById(id);
const say = (t, c = '') => { $('msg').textContent = t; $('msg').className = c; };
const WHY = { key: 'Google không nhận key này.', quota: 'Key đúng nhưng đã hết lượt miễn phí hôm nay.', rate: 'Key đúng nhưng đang gọi quá nhanh. Đợi khoảng một phút.' };
const count = async () => { const r = await chrome.runtime.sendMessage({ type: 'cacheCount' }); $('count').textContent = r.ok ? `${r.count} nhóm ảnh. Đọc lại các ảnh này không tốn lượt.` : 'Không đọc được bộ nhớ.'; };

chrome.storage.local.get('apiKey').then(({ apiKey }) => { $('key').value = apiKey || ''; });
count();
$('show').onclick = () => { const hide = $('key').type === 'text'; $('key').type = hide ? 'password' : 'text'; $('show').textContent = hide ? 'Hiện key' : 'Ẩn key'; };
$('save').onclick = async () => {
  const key = $('key').value.trim();
  if (!key) return say('Hãy dán key vào ô trên.', 'bad');
  $('save').disabled = true;
  say('Đang kiểm tra…');
  await chrome.storage.local.set({ apiKey: key });
  const r = await chrome.runtime.sendMessage({ type: 'checkKey', key });
  say(r.ok ? 'Đã lưu. Key hoạt động.' : 'Đã lưu. ' + (WHY[r.kind] || 'Chưa kết nối được tới Google, hãy thử lại.'), r.ok ? 'good' : 'bad');
  $('save').disabled = false;
};
$('clear').onclick = async () => { await chrome.runtime.sendMessage({ type: 'clearCache' }); count(); };

/* ---------- Cập nhật ---------- */
const tell = (t, c = '') => { $('umsg').textContent = t; $('umsg').className = c; };
let pending = null;
const showUpdate = async () => {
  const { update } = await chrome.storage.local.get('update');
  const dir = await MT.getDir();
  pending = update || null;
  $('ver').textContent = `Đang dùng bản ${chrome.runtime.getManifest().version}. ` + (dir
    ? 'Tự kiểm tra mỗi 6 giờ và tự cài khi bạn không dịch.'
    : 'Chọn thư mục cài đặt một lần để extension tự cài bản mới.');
  $('update').textContent = pending ? `Cập nhật lên ${pending.version}` : 'Kiểm tra bản mới';
  $('dir').textContent = dir ? 'Đổi thư mục cài đặt' : 'Chọn thư mục cài đặt';
  $('dir').className = dir ? '' : 'main';
};
showUpdate();

$('dir').onclick = async () => {
  let dir;
  try { dir = await showDirectoryPicker({ id: 'justtrans', mode: 'readwrite', startIn: 'desktop' }); } catch { return; }
  if (!(await MT.isInstallDir(dir))) return tell('Đây không phải thư mục JustTrans đang cài. Chọn thư mục có tệp manifest.json mà bạn đã nạp vào Chrome.', 'bad');
  await MT.setDir(dir);
  tell('Đã bật tự cập nhật. Nếu Chrome hỏi, hãy chọn "Cho phép trong mọi lần truy cập".', 'good');
  showUpdate();
};

$('update').onclick = async () => {
  $('update').disabled = true;
  try {
    // Xin quyền ngay khi bấm, vì Chrome chỉ cho hỏi quyền ngay sau thao tác của người dùng.
    const dir = await MT.getDir();
    if (pending && dir) await dir.requestPermission({ mode: 'readwrite' });
    tell('Đang kiểm tra…');
    const update = await MT.check();
    await showUpdate();
    if (!update) tell('Bạn đang dùng bản mới nhất.', 'good');
    else {
      tell(`Đang cài bản ${update.version}…`);
      const r = await MT.install(update);
      if (r === 'done') { tell(`Đã cài bản ${update.version}. Extension đang khởi động lại.`, 'good'); setTimeout(() => chrome.runtime.reload(), 800); return; }
      tell(r === 'nodir' ? `Có bản ${update.version}. Hãy chọn thư mục cài đặt trước.` : `Có bản ${update.version}. Bấm "Cập nhật" lần nữa và cho phép Chrome ghi vào thư mục.`);
    }
  } catch (e) { tell('Chưa cập nhật được. ' + e.message, 'bad'); }
  $('update').disabled = false;
};
