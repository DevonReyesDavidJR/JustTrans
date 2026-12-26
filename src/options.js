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
