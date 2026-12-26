// Cài bản cũ vào thư mục tạm rồi cho nó tự cập nhật. LIVE=1: tải từ GitHub thật; mặc định dùng tệp trong máy.
// Hộp chọn thư mục của Chrome không tự động hóa được nên được thay bằng cầu nối tới đúng thư mục trên đĩa.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert/strict');
const { createHash } = require('crypto');
const ROOT = path.resolve(__dirname, '..'), DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'old-')), LIVE = !!process.env.LIVE;
const FILES = ['manifest.json', 'README.md', ...['src', 'icons'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).map((f) => `${d}/${f}`))];
const now = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'))).version;
for (const f of FILES) { fs.mkdirSync(path.dirname(path.join(DIR, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(DIR, f)); }
fs.writeFileSync(path.join(DIR, 'manifest.json'), fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8').replace(`"${now}"`, '"1.0.9"'));
fs.writeFileSync(path.join(DIR, 'src/ui.css'), 'cũ');
fs.writeFileSync(path.join(DIR, 'config.local.json'), '{"geminiApiKey":"GIU-NGUYEN"}');

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'prof-')), {
    channel: 'chromium', viewport: { width: 700, height: 680 }, proxy: LIVE && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined,
    args: [`--disable-extensions-except=${DIR}`, `--load-extension=${DIR}`],
  });
  if (!LIVE) {
    const blob = (f) => { const b = fs.readFileSync(path.join(ROOT, f)); return createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex'); };
    await ctx.route(/api\.github\.com/, (r) => r.fulfill(r.request().url().includes('/commits/') ? { body: 'a'.repeat(40) } : { json: { tree: FILES.map((f) => ({ path: f, type: 'blob', sha: blob(f) })) } }));
    await ctx.route(/raw\.githubusercontent\.com/, (r) => r.fulfill({ body: fs.readFileSync(path.join(ROOT, new URL(r.request().url()).pathname.split('/').slice(4).join('/'))) }));
  }
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  // Chrome tắt extension cài từ thư mục khi chế độ nhà phát triển chưa bật.
  const ext = await ctx.newPage(); await ext.goto('chrome://extensions');
  await ext.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true })); await ext.close();
  const id = sw.url().split('/')[2], url = `chrome-extension://${id}/src/options.html`;
  const page = await ctx.newPage();
  await page.exposeFunction('disk', (op, base, f, data) => {
    const p = path.join(base === 'wrong' ? ROOT : DIR, f);
    if (op === 'has') return fs.existsSync(p);
    if (op === 'rm') return fs.rmSync(p);
    fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.from(data));
  });
  await page.goto(url);
  await page.evaluate(() => {
    const file = (base, p) => ({ createWritable: async () => { let d; return { write: async (b) => { d = [...b]; }, close: () => disk('write', base, p, d) }; } });
    const dir = (base, pre) => ({
      queryPermission: async () => 'granted', requestPermission: async () => 'granted',
      getDirectoryHandle: async (n) => dir(base, pre + n + '/'), removeEntry: (n) => disk('rm', base, pre + n),
      getFileHandle: async (n, o) => { if (!o?.create && !(await disk('has', base, pre + n))) throw new Error('NotFound'); return file(base, pre + n); },
    });
    let saved;
    MT.getDir = async () => saved; MT.setDir = async (h) => { saved = h; };
    window.pick = 'wrong';
    window.showDirectoryPicker = async () => dir(window.pick, '');
  });
  await page.click('#dir'); await page.waitForSelector('#umsg.bad');
  console.log('đạt  chọn nhầm thư mục thì báo lỗi');
  assert.ok(!fs.existsSync(path.join(ROOT, 'update-check.txt')));
  await page.evaluate(() => { window.pick = 'right'; });
  await page.click('#dir'); await page.waitForSelector('#umsg.good');
  assert.ok(!fs.existsSync(path.join(DIR, 'update-check.txt')));
  if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
  await page.click('#update');
  await page.waitForFunction(() => /Đã cài|Chưa/.test(document.getElementById('umsg').textContent), null, { timeout: 30000 }).catch(() => {});
  console.log('     ', await page.textContent('#umsg').catch(() => 'đã khởi động lại'));
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'))).version, now);
  assert.equal(fs.readFileSync(path.join(DIR, 'src/ui.css'), 'utf8'), fs.readFileSync(path.join(ROOT, 'src/ui.css'), 'utf8'));
  assert.equal(fs.readFileSync(path.join(DIR, 'config.local.json'), 'utf8'), '{"geminiApiKey":"GIU-NGUYEN"}');
  const p2 = await ctx.newPage(); await p2.goto(url);
  assert.equal(await p2.evaluate(() => chrome.runtime.getManifest().version), now);
  console.log(`đạt  1.0.9 tự lên ${now}, đang chạy bản mới, key giữ nguyên`);
  await ctx.close();
})().catch((e) => { console.error('HỎNG', e.message); process.exit(1); });
