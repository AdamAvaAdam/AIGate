// Trưởng phòng xem nhân viên: phòng mình + các phòng "xem thêm" (vd kế toán trưởng xem thêm Kho); trưởng phòng bán hàng xem nhân viên bán hàng.
// Không xem lấn phòng không được giao, không xem quản trị, không xem ghi nhớ riêng.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-heads-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5715', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {}; let who = '';
const call = async (p, b) => { const r = await fetch('http://127.0.0.1:5715' + p, { method: b ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '' }, body: b && JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0]; return { status: r.status, j: await r.json() }; };
const as = async (u) => { who = u; await call('/api/login', { u, pw: u === 'dung' ? 'matkhau123' : 'nhanvien1a' }); };
const see = async (target) => (await call('/api/ledger?u=' + target)).status === 200;
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await as('dung');
  const pw = 'nhanvien1a';
  let r = await call('/api/admin/users/bulk', { items: [
    { u: 'maiktt', name: 'Kế toán trưởng', dept: 'Kế toán', pw, createIfMissing: true },
    { u: 'thaokt', name: 'Kế toán viên', dept: 'Kế toán', pw, createIfMissing: true },
    { u: 'phuongtk', name: 'Thủ kho', dept: 'Kho', pw, createIfMissing: true },
    { u: 'tpbh', name: 'Trưởng phòng bán hàng', dept: 'Bán hàng', pw, createIfMissing: true },
    { u: 'hoabh', name: 'Nhân viên bán hàng', dept: 'Bán hàng', pw, createIfMissing: true },
    { u: 'qt.phu', name: 'QT phụ', pw: 'matkhau123', createIfMissing: true },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  await call('/api/admin/users', { u: 'qt.phu', role: 'admin' });
  r = await call('/api/admin/users/bulk', { items: [
    { u: 'maiktt', role: 'truongbp', manages: 'Kho, Kế toán, kho' },
    { u: 'tpbh', role: 'truongbp' },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const mai = (await call('/api/admin/users')).j.find((x) => x.u === 'maiktt');
  assert.deepEqual(mai.manages, ['Kho'], 'bỏ trùng và bỏ phòng của chính mình');

  // tài sản: máy của thủ kho
  const mk = await call('/api/assets/save', { isNew: true, type: 'laptop', name: 'Laptop kho', holder: 'phuongtk', status: 'dang_dung' });
  assert.equal(mk.status, 200, JSON.stringify(mk.j));
  const mk2 = await call('/api/assets/save', { isNew: true, type: 'laptop', name: 'Laptop bán hàng', holder: 'hoabh', status: 'dang_dung' });
  assert.equal(mk2.status, 200);

  await as('maiktt');
  assert.ok(await see('thaokt'), 'kế toán trưởng xem kế toán viên');
  assert.ok(await see('phuongtk'), 'kế toán trưởng xem thủ kho');
  assert.ok(!(await see('hoabh')), 'kế toán trưởng không xem bán hàng');
  assert.ok(!(await see('qt.phu')), 'không xem quản trị');
  const lg = (await call('/api/ledger?u=phuongtk')).j;
  assert.equal(lg.notesHidden, true, 'không xem ghi nhớ riêng'); assert.equal(lg.readOnly, true);
  const names = (await call('/api/assets')).j.items.map((x) => x.name);
  assert.ok(names.includes('Laptop kho') && !names.includes('Laptop bán hàng'), names.join('|'));
  console.log('✓ kế toán trưởng xem được kế toán viên và thủ kho (sổ số liệu, tài sản), không xem bán hàng');

  await as('tpbh');
  assert.ok(await see('hoabh'), 'trưởng phòng bán hàng xem nhân viên bán hàng');
  assert.ok(!(await see('phuongtk')) && !(await see('thaokt')));
  const n2 = (await call('/api/assets')).j.items.map((x) => x.name);
  assert.deepEqual(n2, ['Laptop bán hàng']);
  await as('dung');
  await call('/api/admin/users/bulk', { items: [{ u: 'lanbh', name: 'NV bán hàng mới', pw, createIfMissing: true }] });
  const rl = await call('/api/admin/users', { u: 'lanbh', role: 'banhang' });
  assert.equal(rl.status, 200, JSON.stringify(rl.j));
  assert.equal(rl.j.user.dept, 'Bán hàng'); assert.equal(rl.j.user.roleName, 'Nhân viên bán hàng');
  await as('tpbh');
  assert.ok(await see('lanbh'), 'trưởng phòng bán hàng xem nhân viên vai trò Nhân viên bán hàng');
  await as('lanbh');
  assert.ok(!(await see('hoabh')) && (await call('/api/admin/users')).status === 403, 'nhân viên bán hàng không có quyền quản trị/xem người khác');
  console.log('✓ trưởng phòng bán hàng xem được nhân viên bán hàng, không xem kho / kế toán');

  await as('hoabh');
  assert.ok(!(await see('tpbh')) && !(await see('phuongtk')));
  // nhân viên không tự cấp "xem thêm"
  const self = await call('/api/admin/users', { u: 'hoabh', manages: 'Kho' });
  assert.equal(self.status, 403);
  console.log('✓ nhân viên không xem người khác, không tự cấp quyền');

  // bỏ "xem thêm" là mất quyền ngay
  await as('dung');
  await call('/api/admin/users', { u: 'maiktt', manages: [] });
  await as('maiktt');
  assert.ok(!(await see('phuongtk')));
  console.log('✓ bỏ phòng xem thêm thì mất quyền xem ngay');
} finally { srv.kill(); }
console.log('TẤT CẢ ĐẠT (quyền xem của trưởng phòng)');
