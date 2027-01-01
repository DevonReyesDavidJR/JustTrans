const $ = (id) => document.getElementById(id);
const FILES = ['tiling', 'schedule', 'finder', 'content'].map((f) => `src/${f}.js`);
const say = (t, bad) => { $('msg').textContent = t; $('msg').className = bad ? 'bad' : ''; };

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let { series = {}, seriesByKey = {}, update } = await chrome.storage.local.get(['series', 'seriesByKey', 'update']);
  if (update) { $('new').hidden = false; $('newlink').textContent = `Có bản ${update.version}. Cập nhật`; $('newlink').onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); }; }
  $('opt').onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
  if (!/^https?:/.test(tab?.url || '')) { say('Hãy mở một chương truyện trước.', true); for (const i of ['go', 'name', 'notes']) $(i).disabled = true; return; }

  const key = MT.seriesKey(tab.url);
  $('name').value = seriesByKey[key] || key.split(/[/#]/).filter(Boolean).slice(1).at(-1)?.replace(/[-_]+/g, ' ') || key;
  $('notes').value = series[seriesByKey[key]]?.notes || '';
  $('names').append(...Object.keys(series).map((n) => new Option(n)));
  let used = $('notes').value;

  // Gõ tên một bộ đã có thì lấy lại ghi chú của bộ đó, tiện khi đọc cùng truyện ở trang khác.
  $('name').onchange = () => { const s = series[$('name').value.trim()]; if (s) $('notes').value = s.notes; save(); showProfile(); };
  const save = () => {
    const name = $('name').value.trim() || key;
    series = { ...series, [name]: { ...series[name], notes: $('notes').value } };
    seriesByKey = { ...seriesByKey, [key]: name };
    return chrome.storage.local.set({ series, seriesByKey });
  };
  $('notes').oninput = save;

  const showProfile = async () => {
    const { profiles = {} } = await chrome.storage.local.get('profiles');
    const p = profiles[$('name').value.trim() || key];
    $('ai').hidden = !p;
    if (p) { $('genre').textContent = p.genre; $('tone').textContent = p.tone; $('rel').textContent = p.relations ? 'Vai vế: ' + p.relations : ''; }
  };
  showProfile();
  $('again').onclick = async () => {
    const name = $('name').value.trim() || key;
    await save();
    series[name] = { ...series[name], rev: (series[name].rev || 0) + 1 };
    const { profiles = {} } = await chrome.storage.local.get('profiles');
    delete profiles[name];
    await chrome.storage.local.set({ series, profiles });
    used = null;
    $('go').click();
  };

  const status = await chrome.tabs.sendMessage(tab.id, { type: 'mt-status' }).catch(() => null);
  if (status?.on) say('Đang dịch trang này. Sửa ghi chú rồi bấm nút để dịch lại.');

  $('go').onclick = async () => {
    $('go').disabled = true;
    try {
      await save();
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES });
      const r = await chrome.tabs.sendMessage(tab.id, { type: 'mt-start', reset: used !== $('notes').value });
      used = $('notes').value;
      if (r.count) window.close(); else say('Không thấy ảnh truyện. Hãy đợi trang tải xong rồi thử lại.', true);
    } catch { say('Trình duyệt không cho extension chạy trên trang này.', true); }
    $('go').disabled = false;
  };
})();
