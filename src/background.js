importScripts('tiling.js', 'series.js', 'bubble.js', 'gemini.js', 'cache.js', 'pipeline.js', 'updater.js');

// Trang web và phần chạy trong trang không đọc được bộ nhớ chứa key.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

const getKey = async () => {
  const { apiKey } = await chrome.storage.local.get('apiKey');
  if (apiKey !== undefined) return apiKey;
  try {
    const { geminiApiKey } = await (await fetch(chrome.runtime.getURL('config.local.json'))).json();
    if (geminiApiKey) await chrome.storage.local.set({ apiKey: geminiApiKey });
    return geminiApiKey;
  } catch { return undefined; }
};
chrome.runtime.onInstalled.addListener(getKey);

// Nhiều máy chủ ảnh chỉ trả ảnh khi yêu cầu ghi rõ đến từ trang truyện.
const refererSet = new Map();
const setReferer = async (host, referer) => {
  if (refererSet.get(host) === referer) return;
  let id = 7;
  for (const ch of host) id = (id * 31 + ch.charCodeAt(0)) % 1e9;
  id++;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [id],
    addRules: [{
      id,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'set', value: referer }] },
      condition: { requestDomains: [host], initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest'] },
    }],
  });
  refererSet.set(host, referer);
};

const downloader = (pageUrl) => async ({ url, dataUrl }) => {
  if (dataUrl) {
    if (!dataUrl.startsWith('data:')) throw new Error('bad data');
    return (await fetch(dataUrl)).blob();
  }
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error('unsupported');
  await setReferer(u.hostname, new URL(pageUrl).origin + '/');
  const res = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.blob();
};

const seriesFor = async (pageUrl) => {
  const { series = {}, seriesByKey = {} } = await chrome.storage.local.get(['series', 'seriesByKey']);
  const key = MT.seriesKey(pageUrl), name = seriesByKey[key];
  const pairs = series[name]?.pairs || [];
  const notes = [series[name]?.notes || '', pairs.length ? 'Vai vế đã chốt: ' + pairs.map(MT.pairText).join('. ') : ''].filter(Boolean).join('\n');
  return { id: name || key, key, name, title: name || '', notes, pairs, rev: series[name]?.rev || 0 };
};

// Lời giới thiệu trên trang của bộ thường nói rõ ai là gì của ai, nên đọc một lần trước khi dịch.
const reading = new Map();
const aboutOf = (id, pageUrl) => {
  if (!reading.has(id)) reading.set(id, (async () => {
    const { abouts = {} } = await chrome.storage.local.get('abouts');
    if (id in abouts) return abouts[id];
    const url = MT.seriesPage(pageUrl);
    if (!url) return '';
    try {
      const res = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(4000) });
      if (res.status >= 500 || res.status === 429) throw new Error('HTTP ' + res.status);
      const text = res.ok && /html/.test(res.headers.get('content-type') || '') ? MT.synopsis(await res.text()) : '';
      const now = (await chrome.storage.local.get('abouts')).abouts || {};
      await chrome.storage.local.set({ abouts: { ...now, [id]: text } });
      return text;
    } catch { reading.delete(id); return ''; }
  })());
  return reading.get(id);
};

// Hồ sơ từng bộ (thể loại, nhân vật, vai vế), do AI lập và bổ sung ngay trong các lượt dịch nên không tốn thêm lượt.
// Quan hệ giữa các nhân vật thường lộ dần, nên những lượt đầu lượt nào cũng bổ sung, về sau thì thỉnh thoảng.
const STUDY = 30;
// Hồ sơ lập trước khi có mục vai vế (relations) hay ghi sai xưng hô, nên bỏ và phân tích lại.
const profileOf = async (id) => { const p = (await chrome.storage.local.get('profiles')).profiles?.[id]; return p?.relations === undefined ? null : p; };
const saveProfile = async (id, profile, base) => {
  const { profiles = {} } = await chrome.storage.local.get('profiles');
  const now = profiles[id];
  // Các lượt chạy song song cùng bổ sung: đừng để lượt về sau xóa mất quan hệ mà lượt khác vừa ghi.
  if (now?.relations && now.n !== base && now.relations.length > profile.relations.length) profile = { ...profile, characters: now.characters, relations: now.relations, pairs: now.pairs };
  await chrome.storage.local.set({ profiles: { ...profiles, [id]: { ...profile, n: (profiles[id]?.n || 0) + 1 } } });
};
const studying = new Map();
const askWithProfile = async (s, run) => {
  // Bộ mới: lượt đầu nhận diện thể loại, các lượt sau chờ tới khi có hồ sơ (AI viết hồ sơ trước tiên) rồi dịch theo cùng một hồ sơ.
  let profile = await profileOf(s.id);
  while (!profile && studying.has(s.id)) profile = (await studying.get(s.id)) || (await profileOf(s.id));
  let done;
  if (!profile) studying.set(s.id, new Promise((ok) => { done = ok; }));
  try {
    const study = !profile || !profile.relations || (profile.n || 0) < STUDY || Math.random() < 0.2;
    const r = await run({ profile, title: s.title, about: s.about, study, onProfile: (p) => done?.(p) });
    if (study && r.profile && r.boxes.length) await saveProfile(s.id, r.profile, profile?.n);
    s.used = MT.pronouns((profile || r.profile)?.relations);
    return r.boxes;
  } finally { if (done) { studying.delete(s.id); done(); } }
};

const busy = {};
const translate = async (msg, sender) => {
  const [key, s, { exhausted = {} }] = await Promise.all([getKey(), seriesFor(sender.tab.url), chrome.storage.session.get('exhausted')]);
  const about = aboutOf(s.id, sender.tab.url); // chạy cùng lúc với việc tải ảnh
  const partial = (regions) => chrome.tabs.sendMessage(sender.tab.id, { type: 'mt-part', job: msg.job, regions }, { frameId: sender.frameId }).catch(() => {});
  try {
    const r = await MT.translateBatch({
      ...msg, notes: s.notes, rev: s.rev, download: downloader(sender.tab.url), cache: MT.cache, onRegions: msg.job && partial,
      ask: async (q) => (s.about = await about, askWithProfile(s, (extra) => MT.translateTiles({ key, ...q, ...extra, exhausted, busy, fetch: (...a) => fetch(...a) }))),
    });
    return { ...r, used: s.used, now: MT.pronouns((await profileOf(s.id))?.relations) };
  } finally {
    if (Object.keys(exhausted).length) await chrome.storage.session.set({ exhausted });
  }
};

// Ảnh không tải được thì chụp phần đang hiện trên màn hình và cắt lấy đúng ảnh đó.
const capture = async ({ rect, viewW }, sender) => {
  if (!sender.tab.active) throw new Error('inactive');
  const shot = await createImageBitmap(await (await fetch(await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' }))).blob());
  const k = shot.width / viewW;
  const c = new OffscreenCanvas(Math.round(rect.w * k), Math.round(rect.h * k));
  c.getContext('2d').drawImage(shot, rect.x * k, rect.y * k, rect.w * k, rect.h * k, 0, 0, c.width, c.height);
  const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return { dataUrl: 'data:image/png;base64,' + btoa(s) };
};

const checkKey = async ({ key }) => {
  await MT.translateTiles({ key: key || (await getKey()), tiles: [], fetch: (...a) => fetch(...a) });
  return {};
};

// Bảng vai vế trên trang truyện: cặp người đọc đã chốt đứng trước, rồi tới các cặp AI đề xuất.
const getPairs = async (_m, sender) => {
  const s = await seriesFor(sender.tab.url), fixed = new Set(s.pairs.map(MT.pairKey));
  return { pairs: [...s.pairs.map((p) => ({ ...p, fixed: true })), ...((await profileOf(s.id))?.pairs || []).filter((p) => !fixed.has(MT.pairKey(p)))] };
};
const setPairs = async ({ pairs }, sender) => {
  const s = await seriesFor(sender.tab.url), id = s.id;
  const { series = {}, seriesByKey = {} } = await chrome.storage.local.get(['series', 'seriesByKey']);
  await chrome.storage.local.set({ series: { ...series, [id]: { ...series[id], pairs: MT.cleanPairs(pairs) } }, seriesByKey: { ...seriesByKey, [s.key]: id } });
  return {};
};

const handlers = {
  translate, capture, checkKey, getPairs, setPairs,
  openOptions: async () => { await chrome.runtime.openOptionsPage(); return {}; },
  cacheCount: async () => ({ count: await MT.cache.count() }),
  clearCache: async () => { await MT.cache.clear(); return {}; },
};

// Kiểm tra bản mới mỗi 6 giờ và khi mở trình duyệt. Không cài khi đang dịch dở, vì cài xong extension phải khởi động lại.
let active = 0, beat, lastUse = 0;
const autoUpdate = async () => {
  try {
    const update = await MT.check();
    if (!update || active || Date.now() - lastUse < 10 * 60000) return;
    if ((await MT.install(update)) === 'done') chrome.runtime.reload();
  } catch { /* mất mạng hoặc Chrome không cho ghi: giữ dấu "Mới", lần sau thử lại */ }
};
chrome.runtime.onStartup.addListener(autoUpdate);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'update') autoUpdate(); });
chrome.alarms.get('update').then((a) => a || chrome.alarms.create('update', { delayInMinutes: 1, periodInMinutes: 360 }));

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const fn = Object.hasOwn(handlers, msg?.type) && handlers[msg.type];
  if (!fn) return false;
  if (msg.type === 'translate') lastUse = Date.now();
  // Giữ phần nền không bị trình duyệt tắt giữa chừng khi đang chờ AI.
  if (active++ === 0) beat = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  fn(msg, sender).then(
    (r) => reply({ ok: true, ...r }),
    (e) => reply({ ok: false, kind: e.kind || 'network', message: String(e.message || e), retryMs: e.retryMs || 0 }),
  ).finally(() => { if (--active === 0) clearInterval(beat); });
  return true;
});
