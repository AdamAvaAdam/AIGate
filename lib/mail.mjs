// Gửi email qua SMTP (vd Gmail: smtp.gmail.com, cổng 465 SSL hoặc 587 STARTTLS, mật khẩu ứng dụng).
// Không cần thư viện ngoài. Chỉ gửi thư chữ thường (UTF-8).
import net from 'node:net';
import tls from 'node:tls';
import os from 'node:os';
import crypto from 'node:crypto';

function session(sock) {
  let buf = '', waiter = null;
  const onData = (d) => { buf += d.toString('utf8'); check(); };
  function check() {
    if (!waiter) return;
    // Trả lời SMTP có thể nhiều dòng: "250-..." rồi dòng cuối "250 ..."
    const lines = buf.split('\r\n');
    for (let i = 0; i < lines.length - 1; i++) {
      if (/^\d{3} /.test(lines[i])) {
        const text = lines.slice(0, i + 1).join('\n');
        buf = lines.slice(i + 1).join('\r\n');
        const w = waiter; waiter = null; w.ok(text); return;
      }
    }
  }
  sock.on('data', onData);
  sock.on('error', (e) => { if (waiter) { const w = waiter; waiter = null; w.no(e); } });
  const read = () => new Promise((ok, no) => { waiter = { ok, no }; check(); });
  async function cmd(line, expect) {
    if (line !== null) sock.write(line + '\r\n');
    const r = await read();
    if (expect && !expect.includes(+r.slice(0, 3))) {
      const safe = /^AUTH/.test(line || '') ? 'AUTH' : (line || '').slice(0, 40);
      throw Object.assign(Error(`Máy chủ thư từ chối (${safe}): ${r.split('\n').pop()}`), { smtp: +r.slice(0, 3) });
    }
    return r;
  }
  return { cmd, detach: () => sock.off('data', onData) };
}

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const hdr = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const addr = (a) => String(a || '').replace(/[\r\n<>]/g, '').trim();
export const validEmail = (e) => /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i.test(String(e || '').trim());

// cfg: {host, port, user, pass, from, fromName}; msg: {to, subject, text}
export async function sendMail(cfg, msg, { timeoutMs = 20000 } = {}) {
  const host = cfg.host || 'smtp.gmail.com', port = +cfg.port || 465;
  const to = addr(msg.to), from = addr(cfg.from || cfg.user);
  if (!validEmail(to)) throw Error('Địa chỉ nhận không hợp lệ');
  if (!cfg.user || !cfg.pass) throw Error('Chưa cấu hình tài khoản gửi thư');
  const implicit = port === 465;
  let sock = implicit ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
  sock.setTimeout(timeoutMs, () => sock.destroy(Error('Hết thời gian chờ máy chủ thư (có thể VPS chặn cổng ' + port + ')')));
  await new Promise((ok, no) => { sock.once(implicit ? 'secureConnect' : 'connect', ok); sock.once('error', no); });
  let s = session(sock);
  try {
    await s.cmd(null, [220]);
    const me = os.hostname().replace(/[^A-Za-z0-9.-]/g, '') || 'aigate';
    let ehlo = await s.cmd('EHLO ' + me, [250]);
    if (!implicit) {
      const loopback = ['127.0.0.1', 'localhost', '::1'].includes(host); // chỉ cho kiểm thử trên máy
      if (!/STARTTLS/i.test(ehlo) && !loopback) throw Error('Máy chủ thư không hỗ trợ STARTTLS');
    }
    if (!implicit && /STARTTLS/i.test(ehlo)) {
      await s.cmd('STARTTLS', [220]);
      s.detach();
      const raw = sock;
      sock = tls.connect({ socket: raw, servername: host });
      await new Promise((ok, no) => { sock.once('secureConnect', ok); sock.once('error', no); });
      s = session(sock);
      ehlo = await s.cmd('EHLO ' + me, [250]);
    }
    // Gmail / Google Workspace nhận PLAIN; Microsoft 365, Mắt Bão, PA… thường chỉ nhận LOGIN
    const auth = (/^250[- ]AUTH[ =](.*)$/im.exec(ehlo)?.[1] || 'PLAIN').toUpperCase().split(/\s+/);
    if (auth.includes('PLAIN') || !auth.includes('LOGIN')) await s.cmd('AUTH PLAIN ' + b64(`\0${cfg.user}\0${cfg.pass}`), [235]);
    else { await s.cmd('AUTH LOGIN', [334]); await s.cmd(b64(cfg.user), [334]); await s.cmd(b64(cfg.pass), [235]); }
    await s.cmd(`MAIL FROM:<${from}>`, [250]);
    await s.cmd(`RCPT TO:<${to}>`, [250, 251]);
    await s.cmd('DATA', [354]);
    const id = `<${crypto.randomBytes(12).toString('hex')}@${from.split('@')[1] || 'aigate'}>`;
    const body = b64(String(msg.text || '')).replace(/.{1,76}/g, '$&\r\n');
    const data = [
      `From: ${cfg.fromName ? hdr(cfg.fromName) + ' ' : ''}<${from}>`, `To: <${to}>`, `Subject: ${hdr(String(msg.subject || ''))}`,
      `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: ${id}`, 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', body,
    ].join('\r\n');
    await s.cmd(data + '\r\n.', [250]);
    await s.cmd('QUIT', [221]).catch(() => {});
    return { ok: true, id };
  } catch (e) {
    if (e.smtp === 535 || /AUTH/.test(e.message)) throw Error(/gmail\.com$|google/i.test(cfg.user + host) ? 'Gmail từ chối đăng nhập: kiểm tra địa chỉ gửi và MẬT KHẨU ỨNG DỤNG 16 ký tự (không phải mật khẩu Gmail thường)' : 'Máy chủ thư từ chối đăng nhập: kiểm tra địa chỉ email gửi, mật khẩu, máy chủ và cổng (hỏi bên cung cấp email doanh nghiệp thông số SMTP)');
    throw e;
  } finally { sock.destroy(); }
}
