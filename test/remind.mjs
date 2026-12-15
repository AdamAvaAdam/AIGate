// Kiểm thử nhắc việc (0.22.0): đọc giờ VN, lặp, mã hóa thông báo đẩy đúng chuẩn RFC 8291 + khóa VAPID,
// chặn địa chỉ thông báo lạ, công cụ dat_nhac/xem_nhac/xoa_nhac trong chat, mỗi người chỉ thấy nhắc của mình,
// máy dùng chung chỉ nhận thông báo của người đăng ký sau cùng, máy hủy đăng ký bị xóa, tắt nhắc việc.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { encryptPayload, decryptPayload, genVapid, vapidHeader, allowedEndpoint } from '../lib/push.mjs';
import { Reminders, parseVnTime, fmtVn, nextAt, fromNow } from '../lib/remind.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const VN = 7 * 3600000;

// ---------- 1) Giờ Việt Nam ----------
const t0 = Date.UTC(2026, 11, 16, 15 - 7, 0); // 15:00 16/12/2026 giờ VN
for (const s of ['2026-12-16 15:00', '2026-12-16T15:00', '16/12/2026 15:00', '15:00 16/12/2026', '2026-12-16 15h00', '2026-12-16 15:00:00']) assert.equal(parseVnTime(s), t0, s);
for (const s of ['', 'mai', '2026-02-31 10:00', '2026-13-01 10:00', '2026-12-16 25:00', '31/02/2026 08:00', null]) assert.equal(parseVnTime(s), null, String(s));
assert.equal(fmtVn(t0), '15:00 thứ Tư 16/12/2026');
assert.equal(fmtVn(Date.UTC(2026, 11, 20, 1, 5)), '08:05 Chủ nhật 20/12/2026');
assert.equal(fromNow(t0 + 90 * 60000, t0), 'còn 1 giờ 30 phút');
// lặp: tháng không có ngày 31 → ngày cuối tháng; giữ đúng giờ VN
const jan31 = parseVnTime('2027-01-31 08:00');
assert.equal(fmtVn(nextAt(jan31, 'thang', jan31)), '08:00 Chủ nhật 28/02/2027');
assert.equal(fmtVn(nextAt(t0, 'tuan', t0)), '15:00 thứ Tư 23/12/2026');
assert.equal(nextAt(t0, 'ngay', t0 + 10 * 86400000 + 1), t0 + 11 * 86400000, 'máy chủ tắt lâu: bỏ qua các lần đã qua');
console.log('✓ đọc giờ Việt Nam, thứ trong tuần, lặp ngày/tuần/tháng');

// ---------- 2) Mã hóa thông báo + VAPID ----------
// Mẫu chuẩn trong RFC 8291 phụ lục A
const ec = crypto.createECDH('prime256v1'); ec.setPrivateKey(Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url'));
const rfc = encryptPayload('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', { salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), ec });
assert.equal(rfc.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
const dev = () => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); return { priv: e.getPrivateKey('base64url'), p256dh: e.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') }; };
const d1 = dev();
assert.equal(decryptPayload(encryptPayload('Gọi khách Bình Minh ⏰', d1.p256dh, d1.auth), d1.priv, d1.p256dh, d1.auth), 'Gọi khách Bình Minh ⏰');
assert.throws(() => encryptPayload('x', 'abc', d1.auth), /không hợp lệ/);
const vp = genVapid();
function checkVapid(h, pub, aud) {
  const m = /^vapid t=([^,]+), k=(\S+)$/.exec(h); assert.ok(m, h); assert.equal(m[2], pub);
  const [a, b, sig] = m[1].split('.'); const raw = Buffer.from(pub, 'base64url');
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(a + '.' + b), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')), 'chữ ký VAPID đúng');
  const claims = JSON.parse(Buffer.from(b, 'base64url'));
  assert.equal(claims.aud, aud); assert.ok(claims.exp > Date.now() / 1000 && claims.exp < Date.now() / 1000 + 24 * 3600); assert.match(claims.sub, /^(https:|mailto:)/);
}
checkVapid(vapidHeader('https://fcm.googleapis.com/fcm/send/abc', vp, 'mailto:a@b.vn'), vp.pub, 'https://fcm.googleapis.com');
for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/QAB', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-sg2p.notify.windows.com/w/?token=x']) assert.ok(allowedEndpoint(ok, ''), ok);
for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://evil.example.com/push', 'https://fcm.googleapis.com.evil.com/x', 'https://127.0.0.1/x', 'http://10.0.0.1/x', 'https://u:p@fcm.googleapis.com/x', 'file:///etc/passwd', 'xyz']) assert.ok(!allowedEndpoint(bad, ''), bad);
console.log('✓ mã hóa thông báo khớp mẫu chuẩn RFC 8291, chữ ký VAPID đúng, chỉ gửi tới dịch vụ thông báo của Google/Apple/Mozilla/Microsoft');

// ---------- 3) Kho nhắc ----------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aig-rm-'));
  const R = new Reminders(dir); const now = t0;
  const a = R.add('nv1', { text: '  Gọi   khách A ', at: now + 3600000 }, now);
  assert.equal(a.text, 'Gọi khách A');
  assert.throws(() => R.add('nv1', { text: 'x', at: now - 3600000 }, now), /đã qua/);
  assert.throws(() => R.add('nv1', { text: 'x', at: now + 400 * 86400000 }, now), /1 năm/);
  assert.throws(() => R.add('nv1', { text: '', at: now + 1 }, now), /nội dung/);
  assert.throws(() => R.add('nv1', { text: 'x', at: now + 1, repeat: 'gio' }, now), /lặp/);
  assert.equal(R.remove('nv2', a.id), null, 'người khác không xóa được');
  const b = R.add('nv1', { text: 'Báo cáo ngày', at: now + 60000, repeat: 'ngay' }, now);
  R.add('xoa', { text: 'của tài khoản đã xóa', at: now + 1000 }, now);
  let due = R.takeDue(now + 120000, (u) => u !== 'xoa');
  assert.deepEqual(due.map((x) => x.text), ['Báo cáo ngày']);
  let l = R.list('nv1', now + 120000);
  assert.equal(l.active.length, 2); assert.equal(l.active.find((x) => x.id === b.id).at, b.at + 86400000, 'nhắc hằng ngày hẹn lần sau');
  assert.equal(R.unseen('nv1').length, 1); assert.equal(R.seen('nv1'), 1); assert.equal(R.unseen('nv1').length, 0);
  assert.ok(!JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, 'reminders.json'), 'utf8'))).includes('tài khoản đã xóa'));
  due = R.takeDue(now + 4800000, () => true);
  assert.ok(due.some((x) => x.text === 'Gọi khách A' && x.late), 'báo trễ khi máy chủ khởi động lại sau giờ hẹn');
  l = R.list("nv1", now + 4800000); assert.equal(l.fired.length, 1); assert.equal(l.active.length, 1);
  assert.equal(R.takeDue(now + 9 * 86400000, () => true).length, 1); // lần lặp tiếp (bỏ qua các ngày đã qua)
  assert.equal(R.list('nv1', now + 9 * 86400000).fired.length, 0, 'nhắc đã báo quá 7 ngày tự dọn');
  for (let i = 0; i < 49; i++) R.add('nv3', { text: 'n' + i, at: now + 86400000 }, now);
  R.add('nv3', { text: 'n49', at: now + 86400000 }, now);
  assert.throws(() => R.add('nv3', { text: 'n50', at: now + 86400000 }, now), /50 nhắc/);
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('✓ kho nhắc: chặn giờ đã qua/quá 1 năm, người khác không xóa được, lặp hẹn lần sau, báo trễ, tự dọn, tối đa 50 nhắc/người');

// ---------- 4) Máy chủ thật + AI giả + dịch vụ thông báo giả ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aig-rm-srv-'));
const PUSH_PORT = 5733, AI_PORT = 5734, SRV_PORT = 5735;
const pushes = [];
const pushSrv = http.createServer((req, res) => {
  const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
    pushes.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
    if (req.url.startsWith('/gone')) { res.writeHead(410); return res.end(); }
    res.writeHead(201); res.end();
  });
}).listen(PUSH_PORT);
const bodies = [];
let script = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); bodies.push(body);
    let out;
    if (!body.tools) out = { content: [{ type: 'text', text: '1' }], stop_reason: 'end_turn' };
    else {
      const last = body.messages.at(-1);
      const isResult = Array.isArray(last.content) && last.content[0]?.type === 'tool_result';
      if (isResult) out = { content: [{ type: 'text', text: 'KQ: ' + last.content.map((x) => x.content).join(' | ') }], stop_reason: 'end_turn' };
      else { const calls = script.shift() || []; out = calls.length ? { content: calls.map(([name, input], i) => ({ type: 'tool_use', id: 'c' + i, name, input })), stop_reason: 'tool_use' } : { content: [{ type: 'text', text: 'Dạ.' }], stop_reason: 'end_turn' }; }
    }
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ...out, usage: { input_tokens: 20, output_tokens: 5 } }));
  });
}).listen(AI_PORT);
const PUSH_ORIGIN = `http://127.0.0.1:${PUSH_PORT}`;
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(SRV_PORT), DATA_DIR: tmp, ANTHROPIC_URL: `http://127.0.0.1:${AI_PORT}/`, PUSH_TEST_ORIGIN: PUSH_ORIGIN, REMIND_TICK_MS: '250' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {}; let who = '';
async function call(p, body) {
  const r = await fetch(`http://127.0.0.1:${SRV_PORT}` + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0];
  return { status: r.status, j: await r.json().catch(() => null) };
}
const as = async (u, pw) => { who = u; const r = await call('/api/login', { u, pw }); assert.equal(r.status, 200, u + ' ' + JSON.stringify(r.j)); };
const ask = async (text, calls) => { script.push(calls); const r = await call('/api/chat', { text }); assert.equal(r.status, 200, JSON.stringify(r.j)); return r.j; };
const waitFor = async (fn, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
const vnNow = () => { const d = new Date(Date.now() + VN).toISOString(); return `${d.slice(0, 10)} ${d.slice(11, 16)}`; };
const vnIn = (min) => { const d = new Date(Date.now() + min * 60000 + VN).toISOString(); return `${d.slice(0, 10)} ${d.slice(11, 16)}`; };
const subOf = (name, d) => ({ endpoint: `${PUSH_ORIGIN}/${name}`, keys: { p256dh: d.p256dh, auth: d.auth } });
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  who = 'dung'; await call('/api/setup', { code, u: 'dung', name: 'Dũng', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  let r = await call('/api/admin/users/bulk', { items: [
    { u: 'nv1', name: 'Nguyễn Văn Một', dept: 'Bán hàng', pw: 'banhang111', createIfMissing: true },
    { u: 'nv2', name: 'Trần Thị Hai', dept: 'Bán hàng', pw: 'banhang222', createIfMissing: true },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.j));

  await as('nv1', 'banhang111');
  r = await call('/api/reminders');
  assert.equal(r.status, 200); assert.match(r.j.key, /^[A-Za-z0-9_-]{87}$/); assert.equal(r.j.devices, 0);
  const vapidPub = r.j.key;
  assert.equal((await call('/api/me/usage')).j.remind, true);
  // địa chỉ thông báo lạ / nội bộ bị chặn
  const dA = dev();
  for (const bad of ['http://10.0.0.1/x', 'https://evil.example.com/x', `http://127.0.0.1:${SRV_PORT}/api/admin/settings`]) {
    r = await call('/api/push/subscribe', { endpoint: bad, keys: { p256dh: dA.p256dh, auth: dA.auth } });
    assert.equal(r.status, 400, bad);
  }
  r = await call('/api/push/subscribe', { endpoint: `${PUSH_ORIGIN}/may-a`, keys: { p256dh: 'xx', auth: dA.auth } });
  assert.equal(r.status, 400, 'khóa không hợp lệ');
  r = await call('/api/push/subscribe', subOf('may-a', dA));
  assert.equal(r.status, 200); assert.equal(r.j.devices, 1);
  console.log('✓ bật thông báo: có khóa công khai, chặn địa chỉ lạ/nội bộ và khóa sai');

  // AI đặt nhắc theo lời nói → đến giờ báo lên máy (mã hóa, có chữ ký VAPID)
  let j = await ask('nhắc em gọi khách Bình Minh bây giờ', [['dat_nhac', { noi_dung: 'Gọi khách Điện máy Bình Minh chốt đơn tủ đông', luc: vnNow() }]]);
  let req = bodies.filter((b) => b.tools).at(-1);
  assert.ok(req.tools.some((t) => t.name === 'dat_nhac') && req.tools.some((t) => t.name === 'xem_nhac') && req.tools.some((t) => t.name === 'xoa_nhac'));
  assert.match(req.system, /NHẮC VIỆC: người dùng nhờ nhắc việc/); assert.match(req.system, /"3 giờ chiều" = 15:00/);
  const userMsg = req.messages.find((m) => m.role === 'user');
  assert.ok(userMsg.content.some((b) => /^\[Gửi lúc \d\d:\d\d (thứ \S+|Chủ nhật) \d\d\/\d\d\/\d{4}\]$/.test(b.text || '')), 'tin nhắn có giờ gửi để AI tính "chiều mai"');
  assert.match(j.message.text, /"da_dat":true/); assert.match(j.message.text, /Đến giờ sẽ báo lên 1 máy/);
  assert.ok(await waitFor(() => pushes.some((x) => x.url === '/may-a')), 'đã gửi thông báo');
  const p1 = pushes.find((x) => x.url === '/may-a');
  assert.equal(p1.headers['content-encoding'], 'aes128gcm'); assert.equal(p1.headers.ttl, '86400');
  checkVapid(p1.headers.authorization, vapidPub, PUSH_ORIGIN);
  const msg = JSON.parse(decryptPayload(p1.body, dA.priv, dA.p256dh, dA.auth));
  assert.equal(msg.title, '⏰ Nhắc việc'); assert.equal(msg.body, 'Gọi khách Điện máy Bình Minh chốt đơn tủ đông'); assert.equal(msg.url, '/?nhac=1');
  r = await call('/api/me/usage'); assert.equal(r.j.remindUnseen, 1);
  r = await call('/api/reminders'); assert.equal(r.j.unseen.length, 1); assert.equal(r.j.fired.length, 1); assert.equal(r.j.active.length, 0);
  assert.equal((await call('/api/reminders/seen', {})).j.n, 1); assert.equal((await call('/api/me/usage')).j.remindUnseen, 0);
  console.log('✓ "nhắc em…" → AI dat_nhac → đúng giờ máy nhận thông báo mã hóa, giải mã đúng nội dung; app báo "chưa xem" rồi tắt khi xem');

  // AI đặt nhắc lặp + xem + xóa; giờ sai thì báo lỗi cho AI
  j = await ask('8h sáng mai nhắc gửi báo cáo hằng ngày', [['dat_nhac', { noi_dung: 'Gửi báo cáo bán hàng ngày', luc: vnIn(24 * 60), lap: 'ngay' }]]);
  assert.match(j.message.text, /hằng ngày/);
  j = await ask('nhắc sai giờ', [['dat_nhac', { noi_dung: 'x', luc: 'chiều mai' }], ['dat_nhac', { noi_dung: 'y', luc: vnIn(-180) }]]);
  assert.match(j.message.text, /Không hiểu thời điểm/); assert.match(j.message.text, /đã qua/);
  j = await ask('em có nhắc gì', [['xem_nhac', {}]]);
  assert.match(j.message.text, /Gửi báo cáo bán hàng ngày/); assert.match(j.message.text, /"may_bat_thong_bao":1/);
  const rid = (await call('/api/reminders')).j.active[0].id;

  // nhân viên khác không thấy, không xóa được nhắc của nv1
  await as('nv2', 'banhang222');
  r = await call('/api/reminders'); assert.equal(r.j.active.length + r.j.fired.length, 0);
  assert.equal((await call('/api/reminders/delete', { id: rid })).status, 404);
  j = await ask('xóa nhắc', [['xoa_nhac', { ma: rid }]]);
  assert.match(j.message.text, /Không có nhắc việc mã này/);
  await as('nv1', 'banhang111');
  j = await ask('hủy nhắc báo cáo', [['xoa_nhac', { ma: rid }]]);
  assert.match(j.message.text, /"da_xoa":true/);
  assert.equal((await call('/api/reminders')).j.active.length, 0);
  console.log('✓ nhắc lặp, xem, xóa qua AI; giờ sai báo lỗi; người khác không thấy/không xóa được');

  // thêm tay qua mục Nhắc việc, gửi thử
  r = await call('/api/reminders', { text: 'Thêm tay', at: Date.now() + 3600000, repeat: 'tuan' });
  assert.equal(r.status, 200); assert.equal(r.j.item.repeatName, 'hằng tuần');
  assert.equal((await call('/api/reminders', { text: 'quá khứ', at: Date.now() - 7200000 })).status, 400);
  const n0 = pushes.length;
  r = await call('/api/push/test', {}); assert.equal(r.j.sent, 1);
  assert.ok(await waitFor(() => pushes.length > n0));
  assert.match(JSON.parse(decryptPayload(pushes.at(-1).body, dA.priv, dA.p256dh, dA.auth)).title, /Thử thông báo/);
  console.log('✓ thêm nhắc tay, gửi thử thông báo');

  // máy dùng chung: nv2 đăng ký cùng máy → nv1 không còn nhận trên máy đó; máy đã hủy (410) bị xóa
  await as('nv2', 'banhang222');
  r = await call('/api/push/subscribe', subOf('may-a', dA)); assert.equal(r.j.devices, 1);
  const dG = dev();
  await call('/api/push/subscribe', subOf('gone-b', dG));
  await as('nv1', 'banhang111');
  assert.equal((await call('/api/reminders')).j.devices, 0, 'máy dùng chung chuyển sang người đăng ký sau');
  await as('nv2', 'banhang222');
  const before = pushes.length;
  await ask('nhắc em', [['dat_nhac', { noi_dung: 'Việc của Hai', luc: vnNow() }]]);
  assert.ok(await waitFor(() => pushes.length >= before + 2));
  await new Promise((r2) => setTimeout(r2, 300));
  assert.equal((await call('/api/reminders')).j.devices, 1, 'máy báo đã hủy (410) bị xóa khỏi danh sách');
  assert.equal(JSON.parse(decryptPayload(pushes.filter((x) => x.url === '/may-a').at(-1).body, dA.priv, dA.p256dh, dA.auth)).body, 'Việc của Hai');
  r = await call('/api/push/unsubscribe', { endpoint: `${PUSH_ORIGIN}/may-a` }); assert.equal(r.j.devices, 0);
  console.log('✓ máy dùng chung chỉ nhận nhắc của người đăng ký sau cùng; máy đã hủy tự xóa; tắt trên máy này');

  // tài khoản bị khóa: không gửi thông báo
  await as('nv1', 'banhang111');
  await call('/api/push/subscribe', subOf('may-c', dev()));
  await call('/api/reminders', { text: 'Không được gửi', at: Date.now() + 1500 });
  await as('dung', 'matkhau123');
  r = await call('/api/admin/users', { u: 'nv1', active: false }); assert.equal(r.status, 200, JSON.stringify(r.j));
  await new Promise((r2) => setTimeout(r2, 2500));
  assert.ok(!pushes.some((x) => x.url === '/may-c'), 'tài khoản đã khóa không nhận thông báo');
  console.log('✓ tài khoản đã khóa không nhận thông báo');

  // quản trị tắt nhắc việc → không còn công cụ, đường dẫn bị chặn
  r = await call('/api/admin/settings', { remind: 'off' }); assert.equal(r.status, 200);
  await ask('xin chào', []);
  req = bodies.filter((b) => b.tools).at(-1);
  assert.ok(!req.tools.some((t) => t.name === 'dat_nhac')); assert.doesNotMatch(req.system, /NHẮC VIỆC:/);
  assert.equal((await call('/api/reminders')).status, 403);
  assert.equal((await call('/api/me/usage')).j.remind, false);
  await call('/api/admin/settings', { remind: 'on' });
  assert.equal((await call('/api/reminders')).status, 200);
  console.log('✓ tắt nhắc việc ở Quản trị: không còn công cụ, không còn mục Nhắc việc');

  // trang và service worker có phần nhắc việc
  const html = await (await fetch(`http://127.0.0.1:${SRV_PORT}/`)).text();
  assert.match(html, /id="btn-remind"/); assert.match(html, /id="dlg-remind"/); assert.match(html, /id="research"/);
  const sw = await (await fetch(`http://127.0.0.1:${SRV_PORT}/sw.js`)).text();
  assert.match(sw, /addEventListener\('push'/); assert.match(sw, /notificationclick/);
  console.log('✓ giao diện có mục Nhắc việc, service worker nhận thông báo');
  console.log('TẤT CẢ ĐẠT (nhắc việc)');
} finally {
  srv.kill(); fake.close(); pushSrv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
