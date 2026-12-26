const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
require('../src/updater.js');
const MT = globalThis.MT;

test('so sánh phiên bản theo số', () => {
  assert.ok(MT.isNewer('1.10.0', '1.9.9'));
  assert.ok(MT.isNewer('1.1', '1.0.5'));
  assert.ok(!MT.isNewer('1.1.0', '1.1'));
  assert.ok(!MT.isNewer('1.0.0', '1.1.0'));
  assert.ok(!MT.isNewer(undefined, '1.1.0'));
});

const repo = (files, tamper) => async (url) => {
  const u = String(url), ok = (b) => new Response(b);
  if (u.includes('/git/trees/')) return ok(JSON.stringify({ tree: Object.entries(files).map(([path, c]) => ({ path, type: 'blob', sha: createHash('sha1').update(`blob ${Buffer.byteLength(c)}\0${c}`).digest('hex') })) }));
  const path = u.split('/').slice(6).join('/');
  return path in files ? ok(path === tamper ? 'hỏng' : files[path]) : new Response('', { status: 404 });
};
test('chỉ tải tệp của extension, không đụng tới key và tệp lạ', async () => {
  globalThis.fetch = repo({ 'manifest.json': '{}', 'src/a.js': 'xin chào', 'config.local.json': 'KEY', 'src/../x.js': '1', 'test/t.js': '1', 'src/b/c.js': '1' });
  assert.deepEqual((await MT.download('s')).map((f) => f.path).sort(), ['manifest.json', 'src/a.js']);
});
test('tệp hỏng thì dừng, không trả về gì để ghi', async () => {
  globalThis.fetch = repo({ 'manifest.json': '{}', 'src/a.js': 'x' }, 'src/a.js');
  await assert.rejects(MT.download('s'), /hỏng/);
});
test('ghi manifest.json sau cùng', async () => {
  const order = [];
  const dir = (pre) => ({ getDirectoryHandle: async (n) => dir(pre + n + '/'), getFileHandle: async (n) => ({ createWritable: async () => ({ write: async () => {}, close: async () => order.push(pre + n) }) }) });
  await MT.writeFiles(dir(''), [{ path: 'manifest.json' }, { path: 'src/a.js' }, { path: 'icons/1.png' }]);
  assert.deepEqual(order, ['src/a.js', 'icons/1.png', 'manifest.json']);
});
