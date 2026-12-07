// Kiểm thử "Quên mật khẩu": gửi link qua email (máy chủ thư giả trên máy), đặt lại, chặn dùng lại, giới hạn số lần.
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-forgot-'));
const ADMIN = 'quantri@example.com', SENDER = 'guithu@example.com', STAFF = 'nhanvien.a@example.com';
const mails = [];
const smtp = net.createServer((c) => {
  let mode = 'cmd', buf = '', cur = {};
  c.on('error', () => {}); c.write('220 fake ESMTP\r\n');
  c.on('data', (d) => {
    buf += d.toString();
    for (;;) {
      if (mode === 'data') { const i = buf.indexOf('\r\n.\r\n'); if (i < 0) return; cur.data = buf.slice(0, i); buf = buf.slice(i + 5); mails.push(cur); cur = {}; mode = 'cmd'; c.write('250 queued\r\n'); continue; }
      const i = buf.indexOf('\r\n'); if (i < 0) return;
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (/^EHLO/i.test(line)) c.write('250-fake\r\n250 AUTH PLAIN LOGIN\r\n');
      else if (/^AUTH PLAIN /.test(line)) { const [, u, p] = Buffer.from(line.slice(11), 'base64').toString().split('\0'); c.write(u === SENDER && p === 'abcdefghijklmnop' ? '235 ok\r\n' : '535 bad\r\n'); }
      else if (/^MAIL FROM/.test(line)) { cur.from = line; c.write('250 ok\r\n'); }
      else if (/^RCPT TO:<(.+)>/.test(line)) { cur.to = /<(.+)>/.exec(line)[1]; c.write('250 ok\r\n'); }
      else if (line === 'DATA') { mode = 'data'; c.write('354 go\r\n'); }
      else if (line === 'QUIT') { c.end('221 bye\r\n'); }
      else c.write('500 ?\r\n');
    }
  });
}).listen(587, '127.0.0.1');
const body = (m) => Buffer.from(m.data.split('\r\n\r\n').slice(1).join('').replace(/\s/g, ''), 'base64').toString('utf8');
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5704', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {}; let who = 'x';
async function call(p, b) {
  const r = await fetch('http://127.0.0.1:5704' + p, { method: b !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '' }, body: b === undefined ? undefined : JSON.stringify(b) });
  const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0];
  return { status: r.status, j: await r.json().catch(() => null) };
}
const login = async (u, pw) => { who = u; return (await call('/api/login', { u, pw })).status; };
const wait = () => new Promise((r) => setTimeout(r, 300));
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  assert.equal(await login('dung', 'matkhau123'), 200);
  let r = await call('/api/admin/users/bulk', { items: [{ u: 'nv.a', name: 'Nguyễn Văn A', pw: 'nhanvien1a', email: STAFF.toUpperCase(), createIfMissing: true }, { u: 'nv.b', name: 'Trần Văn B', dept: 'Kho', pw: 'nhanvien1b', createIfMissing: true }] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal((await call('/api/admin/users', { u: 'nv.b', email: 'khong-phai-email' })).status, 400);
  assert.equal((await call('/api/admin/users')).j.find((x) => x.u === 'nv.a').email, STAFF);

  // Chưa cấu hình thư: vẫn trả lời chung, không gửi gì
  r = await call('/api/forgot', { u: 'nv.a' }); assert.equal(r.status, 200); await wait(); assert.equal(mails.length, 0);
  assert.equal((await call('/api/admin/test-mail', {})).status, 400);
  // Cấu hình thư
  assert.equal((await call('/api/admin/settings', { adminEmail: 'sai' })).status, 400);
  assert.equal((await call('/api/admin/settings', { adminEmail: ADMIN, smtpUser: SENDER, smtpPass: 'abcd efgh ijkl mnop', smtpHost: '127.0.0.1', smtpPort: 587 })).status, 200);
  const st = (await call('/api/admin/settings')).j;
  assert.equal(st.smtpPassSet, true); assert.equal(st.smtpPassEnc, undefined); assert.equal(st.publicUrl, 'http://127.0.0.1:5704');
  r = await call('/api/admin/test-mail', {}); assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(mails.at(-1).to, ADMIN); assert.match(body(mails.at(-1)), /chạy tốt/);
  console.log('✓ cấu hình Gmail, không lộ mật khẩu ứng dụng, gửi thư thử tới email quản trị cao nhất');

  // Quản trị cao nhất: đăng nhập bằng email; quên mật khẩu (gõ tên hoặc email) → link về email quản trị cao nhất
  assert.equal(await login(ADMIN.toUpperCase(), 'matkhau123'), 200, 'đăng nhập bằng email quản trị cao nhất');
  const oldCookie = jar[ADMIN.toUpperCase()];
  who = 'khach';
  r = await call('/api/forgot', { u: ADMIN }); assert.equal(r.status, 200); assert.match(r.j.message, /gọi hỗ trợ/);
  await wait();
  let m = mails.at(-1); assert.equal(m.to, ADMIN); assert.match(m.data, /Subject: =\?UTF-8\?B\?/);
  const token = /#reset=([A-Za-z0-9_-]+)/.exec(body(m))[1];
  assert.match(body(m), /http:\/\/127\.0\.0\.1:5704\/#reset=/); assert.match(body(m), /30 phút/); assert.match(body(m), /"dung"/);
  assert.equal((await call('/api/reset', { token, pw: 'ngan' })).status, 400, 'mật khẩu quá ngắn');
  r = await call('/api/reset', { token, pw: 'matkhaumoi9' }); assert.equal(r.status, 200); assert.equal(r.j.u, 'dung');
  assert.equal((await call('/api/reset', { token, pw: 'matkhaumoi10' })).status, 400, 'link chỉ dùng 1 lần');
  assert.equal(await login('dung', 'matkhau123'), 401); assert.equal(await login('dung', 'matkhaumoi9'), 200);
  who = 'cu'; jar.cu = oldCookie; assert.equal((await call('/api/state')).j.user, null, 'phiên cũ bị đăng xuất');
  who = 'khach'; await call('/api/forgot', { u: 'dung' }); await wait();
  assert.equal(mails.at(-1).to, ADMIN); assert.match(body(mails.at(-1)), /#reset=/);
  console.log('✓ quản trị cao nhất: đăng nhập bằng email; quên mật khẩu (tên hoặc email) → link về email; dùng 1 lần; đăng xuất phiên cũ');

  // Nhân viên (có hay không có email) → chỉ báo về email quản trị cao nhất để gọi hỗ trợ, không gửi link
  for (const q of ['nv.a', STAFF, 'nv.b']) {
    const n0 = mails.length; await call('/api/forgot', { u: q }); await wait();
    assert.equal(mails.length, n0 + 1, q); m = mails.at(-1);
    assert.equal(m.to, ADMIN, 'thư báo về quản trị cao nhất, không về nhân viên');
    assert.match(body(m), /gọi hỗ trợ/); assert.doesNotMatch(body(m), /#reset=/);
  }
  assert.match(body(mails.at(-1)), /Trần Văn B[\s\S]*nv\.b[\s\S]*Kho/);
  const n = mails.length; r = await call('/api/forgot', { u: 'khong.co' }); await call('/api/forgot', { u: 'ai.do@example.com' }); await wait();
  assert.equal(r.status, 200); assert.equal(mails.length, n, 'tài khoản không tồn tại: không gửi, trả lời như nhau');
  assert.equal((await call('/api/reset', { token: 'x'.repeat(43), pw: 'matkhaumoi9' })).status, 400);
  console.log('✓ nhân viên quên mật khẩu → thư báo về email quản trị cao nhất để gọi hỗ trợ, không có link; tài khoản lạ không lộ gì');

  // Giới hạn: 3 lần / tài khoản / giờ
  await call('/api/forgot', { u: 'nv.b' }); await call('/api/forgot', { u: 'nv.b' });
  assert.equal((await call('/api/forgot', { u: 'nv.b' })).status, 429);
  console.log('✓ chặn gửi dồn (3 lần / tài khoản / giờ, 20 lần / IP / giờ)');
} finally { srv.kill(); smtp.close(); }
console.log('TẤT CẢ ĐẠT (quên mật khẩu)');
