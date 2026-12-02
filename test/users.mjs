// Kiểm thử sửa / thêm nhiều tài khoản một lần.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-users-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5694', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body) {
  const r = await fetch('http://127.0.0.1:5694' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  let r = await call('/api/admin/users/bulk', { items: [
    { u: 'kho.nghean', name: 'Nguyễn Văn A', dept: 'Kho', createIfMissing: true },
    { u: 'bh.hatinh', name: 'Trần Thị B', dept: 'Bán hàng', pw: 'banhang123', createIfMissing: true },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.created.length, 2);
  const genPw = r.j.created.find((c) => c.u === 'kho.nghean').pw;
  assert.match(genPw, /^[a-z]{4}\d{4}$/);
  console.log('✓ tạo nhiều tài khoản, tự sinh mật khẩu');
  // một dòng lỗi → không lưu dòng nào
  r = await call('/api/admin/users/bulk', { items: [{ u: 'kho.nghean', dept: 'Kho Nghệ An' }, { u: 'Sai Ten', name: 'x' }] });
  assert.equal(r.status, 400); assert.match(r.j.error, /Dòng 2/);
  let list = (await call('/api/admin/users')).j;
  assert.equal(list.find((x) => x.u === 'kho.nghean').dept, 'Kho');
  console.log('✓ một dòng lỗi thì không lưu gì');
  r = await call('/api/admin/users/bulk', { items: [
    { u: 'kho.nghean', dailyVnd: 15000, imagesPerDay: 0, allowDeep: true },
    { u: 'bh.hatinh', dailyVnd: 15000, dept: 'Bán hàng' },
    { u: 'dung', dailyVnd: null },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.saved, 3); assert.equal(r.j.created.length, 0);
  list = (await call('/api/admin/users')).j;
  const k = list.find((x) => x.u === 'kho.nghean');
  assert.equal(k.dailyVnd, 15000); assert.equal(k.imagesPerDay, 0); assert.equal(k.allowDeep, true);
  assert.equal((await call('/api/me/usage')).status, 200, 'quản trị vẫn đăng nhập');
  const as = await call('/api/admin/as', { u: 'kho.nghean' }); assert.equal(as.status, 200);
  const me2 = await (await fetch('http://127.0.0.1:5694/api/state', { headers: { authorization: 'Bearer ' + as.j.token } })).json();
  assert.equal(me2.user.u, 'kho.nghean');
  assert.equal((await call('/api/admin/users')).status, 200, 'phiên quản trị không đổi');
  assert.equal((await call('/api/admin/as', { u: 'dung' })).status, 400);
  console.log('✓ quản trị dùng thử với tư cách nhân viên (không đổi phiên quản trị)');
  r = await call('/api/login', { u: 'kho.nghean', pw: genPw }); assert.equal(r.status, 200);
  console.log('✓ sửa nhiều tài khoản một lần, mật khẩu tự sinh đăng nhập được');
} finally { srv.kill(); }
console.log('TẤT CẢ ĐẠT (tài khoản hàng loạt)');
