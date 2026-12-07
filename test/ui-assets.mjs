// Kiểm thử giao diện Tài sản bằng trình duyệt thật: bấm Thêm thiết bị, lưu, mở lại, sửa, lập biên bản. Bắt mọi lỗi JS trên trang.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('BỎ QUA (máy không có playwright)'); process.exit(0); }
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-ui-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5706', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const B = 'http://127.0.0.1:5706';
const post = (p, b, cookie) => fetch(B + p, { method: 'POST', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: cookie || '' }, body: JSON.stringify(b) });
const browser = await chromium.launch();
const errs = [];
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await post('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  const ck = (await post('/api/login', { u: 'dung', pw: 'matkhau123' })).headers.get('set-cookie').split(';')[0];
  await post('/api/admin/users/bulk', { items: [{ u: 'nv.a', name: 'Nguyễn Văn A', dept: 'Kho', pw: 'nhanvien1a', createIfMissing: true }] }, ck);
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  await ctx.addCookies([{ name: 'aig', value: ck.split('=')[1], url: B }]);
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push(e.message));
  pg.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()));
  await pg.goto(B);
  await pg.click('#btn-assets');
  await pg.click('#as-new');
  await pg.waitForSelector('#dlg-asset[open]', { timeout: 3000 });
  assert.equal(await pg.textContent('#fa-title'), 'Thêm thiết bị');
  await pg.fill('#f-asset [name=name]', 'Laptop Dell Latitude 5420');
  await pg.fill('#f-asset [name=serial]', 'SN-UI-001');
  await pg.fill('#f-asset [name=price]', '15.500.000');
  await pg.click('#fa-save');
  await pg.waitForFunction(() => /VT-LT-0001/.test(document.querySelector('#fa-title')?.textContent || ''), null, { timeout: 3000 });
  console.log('✓ bấm "Thêm thiết bị" mở form, lưu được, tự mở lại máy VT-LT-0001');
  await pg.fill('#f-asset [name=location]', 'Showroom Phúc Lợi');
  await pg.click('#fa-save');
  await pg.waitForFunction(() => !document.querySelector('#dlg-asset').open, null, { timeout: 3000 });
  const item = (await (await fetch(B + '/api/assets/item?id=VT-LT-0001', { headers: { 'x-aig': '1', cookie: ck } })).json()).item;
  assert.equal(item.location, 'Showroom Phúc Lợi'); assert.equal(+item.price, 15500000);
  console.log('✓ mở lại, sửa, lưu đúng (giá 15.500.000 → 15500000)');
  await pg.click('tr[data-id="VT-LT-0001"]');
  await pg.waitForSelector('#dlg-asset[open]');
  await pg.click('#fa-give');
  await pg.waitForSelector('#dlg-ho[open]', { timeout: 3000 });
  console.log('✓ từ máy bấm "Giao cho nhân viên" mở được biên bản');
  for (const id of ['#as-import', '#as-export']) assert.ok(await pg.isVisible(id), id);
  assert.deepEqual(errs, [], 'lỗi JS trên trang: ' + errs.join(' | '));
  console.log('✓ không có lỗi JS trên trang');
} finally { await browser.close(); srv.kill(); }
console.log('TẤT CẢ ĐẠT (giao diện tài sản)');
