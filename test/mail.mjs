// Kiểm thử gửi thư qua máy chủ chỉ nhận AUTH LOGIN (Microsoft 365, Mắt Bão, PA…) và báo lỗi khi sai mật khẩu.
import net from 'node:net';
import assert from 'node:assert/strict';
import { sendMail } from '../lib/mail.mjs';

const got = [];
const srv = net.createServer((c) => {
  let step = 'cmd', buf = '', user = '';
  c.on('error', () => {}); c.write('220 fake\r\n');
  c.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (step === 'data') { if (line === '.') { step = 'cmd'; c.write('250 ok\r\n'); } else got.push(line); continue; }
      if (step === 'user') { user = Buffer.from(line, 'base64').toString(); step = 'pass'; c.write('334 UGFzc3dvcmQ6\r\n'); continue; }
      if (step === 'pass') { step = 'cmd'; c.write(user === 'guithu@congty.vn' && Buffer.from(line, 'base64').toString() === 'mk-dung' ? '235 ok\r\n' : '535 bad\r\n'); continue; }
      if (/^EHLO/.test(line)) c.write('250-fake\r\n250 AUTH LOGIN XOAUTH2\r\n');
      else if (/^AUTH PLAIN/.test(line)) c.write('504 khong ho tro\r\n');
      else if (line === 'AUTH LOGIN') { step = 'user'; c.write('334 VXNlcm5hbWU6\r\n'); }
      else if (line === 'DATA') { step = 'data'; c.write('354 go\r\n'); }
      else if (line === 'QUIT') c.end('221 bye\r\n');
      else c.write('250 ok\r\n');
    }
  });
}).listen(5708, '127.0.0.1');
try {
  const cfg = { host: '127.0.0.1', port: 5708, user: 'guithu@congty.vn', pass: 'mk-dung', from: 'guithu@congty.vn' };
  assert.equal((await sendMail(cfg, { to: 'quantri@example.com', subject: 'thử', text: 'xin chào' })).ok, true);
  assert.ok(got.some((l) => /^Subject:/.test(l)));
  console.log('✓ gửi được qua máy chủ chỉ nhận AUTH LOGIN (email doanh nghiệp)');
  await assert.rejects(sendMail({ ...cfg, pass: 'sai' }, { to: 'quantri@example.com', subject: 'x', text: 'x' }), /Máy chủ thư từ chối đăng nhập/);
  console.log('✓ sai mật khẩu email doanh nghiệp: báo lỗi chung, không nhắc Gmail');
} finally { srv.close(); }
console.log('TẤT CẢ ĐẠT (gửi thư)');
