// Kiểm thử giao diện Tài khoản bằng trình duyệt thật: ô Bộ phận là danh sách chọn có Bán hàng, vai trò "Trưởng phòng <bộ phận>",
// nút Xóa cất dữ liệu vào "Tài khoản đã xóa" và xem lại được trò chuyện. Bắt mọi lỗi JS trên trang.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('BỎ QUA (máy không có playwright)'); process.exit(0); }
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-uiu-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5714', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const B = 'http://127.0.0.1:5714';
const post = (p, b, cookie) => fetch(B + p, { method: 'POST', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: cookie || '' }, body: JSON.stringify(b) });
const browser = await chromium.launch();
const errs = [];
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await post('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  const ck = (await post('/api/login', { u: 'dung', pw: 'matkhau123' })).headers.get('set-cookie').split(';')[0];
  await post('/api/admin/users/bulk', { items: [
    { u: 'hoabh', name: 'Trần Thị Hoa', dept: '', pw: 'nhanvien1a', createIfMissing: true },
    { u: 'nv.xoa', name: 'Người sẽ xóa', dept: 'Kho', pw: 'nhanvien1a', createIfMissing: true },
  ] }, ck);
  // nhân viên sắp xóa có 1 trò chuyện (ghi thẳng file như máy chủ lưu)
  fs.mkdirSync(path.join(tmp, 'convs', 'nv.xoa'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'convs', 'nv.xoa', 'abc123def.json'), JSON.stringify({ id: 'abc123def', title: 'Tồn kho tủ lạnh', updated: Date.now(), msgs: [{ role: 'user', text: 'tồn kho tủ lạnh' }, { role: 'assistant', text: 'Còn 5 chiếc' }] }));
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  await ctx.addCookies([{ name: 'aig', value: ck.split('=')[1], url: B }]);
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push(e.message));
  pg.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()));
  pg.on('dialog', (d) => d.type() === 'prompt' ? d.accept('1') : d.accept());
  await pg.goto(B);
  await pg.click('#btn-admin');
  await pg.click('#ad-groups button[data-grp="g-people"]'); // 0.42.0: mục con nằm trong nhóm Người dùng
  await pg.click('button[data-tab="t-users"]');
  const row = 'tr[data-u="hoabh"]';
  await pg.waitForSelector(row);
  const opts = await pg.$$eval(`${row} select[data-k="dept"] option`, (o) => o.map((x) => x.textContent));
  assert.ok(opts.includes('Bán hàng'), opts.join('|'));
  await pg.selectOption(`${row} select[data-k="dept"]`, 'Bán hàng');
  const tp = await pg.$eval(`${row} select[data-k="role"] option[value="truongbp"]`, (o) => o.textContent);
  assert.equal(tp, 'Trưởng phòng Bán hàng');
  await pg.selectOption(`${row} select[data-k="role"]`, 'truongbp');
  await pg.click('#btn-users-save');
  await pg.waitForFunction(() => /Trưởng phòng Bán hàng/.test(document.querySelector('tr[data-u="hoabh"] select[data-k="role"]')?.selectedOptions[0]?.textContent || ''), null, { timeout: 3000 });
  const saved = await (await fetch(B + '/api/admin/users', { headers: { cookie: ck } })).json();
  const hoa = saved.find((x) => x.u === 'hoabh');
  assert.equal(hoa.dept, 'Bán hàng'); assert.equal(hoa.role, 'truongbp');
  console.log('✓ chọn Bộ phận Bán hàng + vai trò "Trưởng phòng Bán hàng", lưu được');
  await pg.click(`${row} button[data-act="manages"]`);
  await pg.waitForSelector('#dlg-manages[open]');
  await pg.check('#mg-list input[value="Kho"]');
  await pg.click('#mg-ok');
  await pg.waitForFunction(() => /Xem thêm: Kho/.test(document.querySelector('tr[data-u="hoabh"] .mg-wrap')?.textContent || ''));
  await pg.click('#btn-users-save');
  await pg.waitForFunction(async () => true);
  await new Promise((r) => setTimeout(r, 600));
  const s2 = await (await fetch(B + '/api/admin/users', { headers: { cookie: ck } })).json();
  assert.deepEqual(s2.find((x) => x.u === 'hoabh').manages, ['Kho']);
  console.log('✓ bấm "Xem thêm phòng khác…", tick Kho, lưu được');
  const row2 = 'tr[data-u="nv.xoa"]';
  await pg.selectOption(`${row2} select[data-k="dept"]`, '');
  await pg.selectOption(`${row2} select[data-k="role"]`, 'banhang');
  assert.equal(await pg.$eval(`${row2} select[data-k="dept"]`, (x) => x.value), 'Bán hàng');
  await pg.selectOption(`${row2} select[data-k="dept"]`, 'Kho');
  await pg.selectOption(`${row2} select[data-k="role"]`, 'user');
  console.log('✓ chọn vai trò Nhân viên bán hàng thì Bộ phận tự thành Bán hàng');

  await pg.click('tr[data-u="nv.xoa"] button[data-act="delete"]');
  await pg.waitForFunction(() => !document.querySelector('tr[data-u="nv.xoa"]'), null, { timeout: 3000 });
  await pg.waitForSelector('#archived-box:not([hidden])', { timeout: 3000 });
  assert.match(await pg.textContent('#archived-sum'), /Tài khoản đã xóa \(1\)/);
  await pg.click('#archived-box summary');
  await pg.click('#tbl-archived button[data-arch]');
  await pg.waitForFunction(() => /tài khoản đã xóa/.test(document.querySelector('#chat-title')?.textContent || ''), null, { timeout: 3000 });
  assert.match(await pg.textContent('#msgs'), /Còn 5 chiếc/);
  console.log('✓ bấm Xóa: tài khoản biến mất, hiện ở "Tài khoản đã xóa", mở lại được trò chuyện cũ');
  assert.deepEqual(errs, [], 'lỗi JS: ' + errs.join(' | '));
  console.log('✓ không có lỗi JS');
} finally { await browser.close(); srv.kill(); }
console.log('TẤT CẢ ĐẠT (giao diện tài khoản)');
