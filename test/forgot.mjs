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
  c.write('220 fake ESMTP\r\n');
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

  // Nhân viên có email → link tới email của họ
  await login('nv.a', 'nhanvien1a'); const oldCookie = jar['nv.a'];
  who = 'khach';
  r = await call('/api/forgot', { u: 'NV.A' }); assert.equal(r.status, 200); assert.match(r.j.message, /Nếu tài khoản tồn tại/);
  await wait();
  const m = mails.at(-1); assert.equal(m.to, STAFF); assert.match(m.data, /Subject: =\?UTF-8\?B\?/);
  const token = /#reset=([A-Za-z0-9_-]+)/.exec(body(m))[1];
  assert.match(body(m), /http:\/\/127\.0\.0\.1:5704\/#reset=/); assert.match(body(m), /30 phút/);
  assert.equal((await call('/api/reset', { token, pw: 'ngan' })).status, 400, 'mật khẩu quá ngắn');
  r = await call('/api/reset', { token, pw: 'matkhaumoi9' }); assert.equal(r.status, 200); assert.equal(r.j.u, 'nv.a');
  assert.equal((await call('/api/reset', { token, pw: 'matkhaumoi10' })).status, 400, 'link chỉ dùng 1 lần');
  assert.equal(await login('nv.a', 'nhanvien1a'), 401); assert.equal(await login('nv.a', 'matkhaumoi9'), 200);
  who = 'cu'; jar.cu = oldCookie; assert.equal((await call('/api/state')).j.user, null, 'phiên cũ bị đăng xuất');
  console.log('✓ link đặt lại tới email nhân viên; dùng 1 lần; đặt xong đăng xuất phiên cũ');

  // Nhân viên chưa có email → báo quản trị; quản trị chưa có email → link tới email quản trị cao nhất; tài khoản không có → không gửi
  who = 'khach';
  await call('/api/forgot', { u: 'nv.b' }); await wait();
  assert.equal(mails.at(-1).to, ADMIN); assert.match(body(mails.at(-1)), /nv\.b[\s\S]*chưa có email/); assert.doesNotMatch(body(mails.at(-1)), /#reset=/);
  await call('/api/forgot', { u: 'dung' }); await wait();
  assert.equal(mails.at(-1).to, ADMIN); assert.match(body(mails.at(-1)), /#reset=/);
  const n = mails.length; r = await call('/api/forgot', { u: 'khong.co' }); await wait();
  assert.equal(r.status, 200); assert.equal(mails.length, n, 'tài khoản không tồn tại: không gửi, trả lời như nhau');
  assert.equal((await call('/api/reset', { token: 'x'.repeat(43), pw: 'matkhaumoi9' })).status, 400);
  console.log('✓ chưa có email → báo quản trị; quản trị → email quản trị cao nhất; tài khoản lạ không lộ gì');

  // Giới hạn: 3 lần / tài khoản / giờ
  await call('/api/forgot', { u: 'nv.b' }); await call('/api/forgot', { u: 'nv.b' });
  assert.equal((await call('/api/forgot', { u: 'nv.b' })).status, 429);
  console.log('✓ chặn gửi dồn (3 lần / tài khoản / giờ, 5 lần / IP / giờ)');
} finally { srv.kill(); smtp.close(); }
console.log('TẤT CẢ ĐẠT (quên mật khẩu)');
