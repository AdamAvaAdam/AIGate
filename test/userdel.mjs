// Xóa tài khoản: chỉ quản trị cao nhất; không xóa người đang giữ máy; dữ liệu cất vào lưu trữ, xem lại được; tên đăng nhập dùng lại được.
// Kèm: danh sách bộ phận có Bán hàng, vai trò truongbp hiện là "Trưởng phòng".
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-userdel-'));
const fake = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ content: [{ type: 'text', text: 'Chào anh' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } })); }); }).listen(5713);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5712', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5713/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {}; let who = '';
const call = async (p, b) => { const r = await fetch('http://127.0.0.1:5712' + p, { method: b ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '' }, body: b && JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0]; return { status: r.status, j: await r.json() }; };
const as = (u, pw) => { who = u; return call('/api/login', { u, pw }); };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  await call('/api/admin/users/bulk', { items: [
    { u: 'phuongtk', name: 'Nguyễn Thị Phượng', dept: 'Kho', pw: 'nhanvien1a', createIfMissing: true },
    { u: 'qt.phu', name: 'QT phụ', pw: 'matkhau123', createIfMissing: true },
    { u: 'giumay', name: 'Người giữ máy', dept: 'Kho', pw: 'nhanvien1a', createIfMissing: true },
    { u: 'hoabh', name: 'Trần Thị Hoa', dept: 'Bán hàng', pw: 'nhanvien1a', createIfMissing: true },
  ] });
  await call('/api/admin/users', { u: 'qt.phu', role: 'admin' });

  // bộ phận + trưởng phòng
  const depts = (await call('/api/admin/depts')).j;
  for (const d of ['Bán hàng', 'Kho', 'Kế toán']) assert.ok(depts.includes(d), d);
  const r0 = await call('/api/admin/users', { u: 'hoabh', role: 'truongbp' });
  assert.equal(r0.j.user.roleName, 'Trưởng phòng');
  await call('/api/admin/settings', { departments: 'Bán hàng\nKho' });
  assert.ok((await call('/api/admin/depts')).j.includes('Kế toán') === false);
  await call('/api/admin/users', { u: 'phuongtk', dept: 'Kho Nghệ An' });
  assert.ok((await call('/api/admin/depts')).j.includes('Kho Nghệ An'), 'bộ phận đang dùng vẫn hiện dù không có trong danh sách');
  console.log('✓ danh sách bộ phận có Bán hàng; trưởng bộ phận hiện là Trưởng phòng');

  // nhân viên có trò chuyện
  await as('phuongtk', 'nhanvien1a');
  const convId = (await call('/api/chat', { text: 'tồn kho tủ lạnh' })).j.convId;
  assert.ok(convId);

  // quản trị phụ không xóa được
  await as('qt.phu', 'matkhau123');
  assert.equal((await call('/api/admin/users/delete', { u: 'phuongtk' })).status, 403);
  assert.equal((await call('/api/admin/archived')).status, 403);

  // không xóa người đang giữ máy, không tự xóa
  who = 'dung';
  const mk = await call('/api/assets/save', { isNew: true, type: 'laptop', name: 'Laptop thử', holder: 'giumay', status: 'dang_dung' }); assert.equal(mk.status, 200, JSON.stringify(mk.j));
  const held = await call('/api/admin/users/delete', { u: 'giumay' });
  if (held.status === 200) throw Error('xóa được người đang giữ máy: ' + JSON.stringify(held.j));
  assert.match(held.j.error, /thiết bị/);
  assert.equal((await call('/api/admin/users/delete', { u: 'dung' })).status, 400);

  // xóa
  const del = await call('/api/admin/users/delete', { u: 'phuongtk' });
  assert.equal(del.status, 200, JSON.stringify(del.j));
  assert.ok(del.j.moved.includes('convs'));
  assert.ok(!(await call('/api/admin/users')).j.some((x) => x.u === 'phuongtk'));
  who = 'phuongtk';
  assert.equal((await call('/api/convs')).status, 401, 'phiên cũ bị đăng xuất');
  assert.equal((await call('/api/login', { u: 'phuongtk', pw: 'nhanvien1a' })).status, 401);
  console.log('✓ chỉ quản trị cao nhất xóa; không xóa người giữ máy; người bị xóa bị đăng xuất');

  // lưu trữ xem lại được
  who = 'dung';
  const arch = (await call('/api/admin/archived')).j;
  assert.equal(arch.length, 1); assert.equal(arch[0].u, 'phuongtk'); assert.equal(arch[0].convs, 1);
  const list = (await call(`/api/admin/archived/${arch[0].key}/convs`)).j;
  assert.equal(list[0].id, convId);
  const c = (await call(`/api/admin/archived/${arch[0].key}/convs/${convId}`)).j;
  assert.ok(c.msgs.length >= 1);
  assert.equal((await call(`/api/admin/archived/..%2f..%2fusers/convs`)).status, 404);
  assert.ok(!JSON.stringify(readU(arch[0].key)).includes('hash'), 'không cất mật khẩu băm');
  console.log('✓ dữ liệu cất vào lưu trữ, quản trị cao nhất xem lại được trò chuyện');

  // tên đăng nhập dùng lại, không thấy trò chuyện cũ
  const re = await call('/api/admin/users/bulk', { items: [{ u: 'phuongtk', name: 'Người mới', dept: 'Kho', pw: 'nguoimoi12', createIfMissing: true }] });
  assert.equal(re.status, 200);
  await as('phuongtk', 'nguoimoi12');
  assert.equal((await call('/api/convs')).j.length, 0);
  console.log('✓ tên đăng nhập dùng lại được, người mới không thấy dữ liệu người cũ');
} finally { srv.kill(); fake.close(); }
function readU(key) { return JSON.parse(fs.readFileSync(path.join(tmp, 'archive', key, 'user.json'), 'utf8')); }
console.log('TẤT CẢ ĐẠT (xóa tài khoản)');
