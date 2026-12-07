// Kiểm thử phân quyền 5 vai trò: quản trị cao nhất, quản trị, trưởng bộ phận, kế toán, nhân viên; và chuyển dữ liệu từ bản cũ.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-roles-'));
const script = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const last = JSON.parse(b).messages.at(-1);
    const isResult = Array.isArray(last.content) && last.content[0]?.type === 'tool_result';
    const calls = isResult ? [] : script.shift() || [];
    const out = calls.length ? { content: calls.map((c, i) => ({ type: 'tool_use', id: 't' + i, name: c[0], input: c[1] })), stop_reason: 'tool_use' } : { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' };
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ...out, usage: { input_tokens: 10, output_tokens: 5 } }));
  });
}).listen(5705);
let srv;
const start = async () => { srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5706', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5705/' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise((r) => srv.stdout.once('data', r)); };
const jar = {}; let who = '';
async function call(p, body) {
  const r = await fetch('http://127.0.0.1:5706' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0];
  return { status: r.status, j: await r.json().catch(() => null) };
}
const as = async (u, pw) => { who = u; const r = await call('/api/login', { u, pw }); assert.equal(r.status, 200, u + ' ' + JSON.stringify(r.j)); };
const st = async (p, body) => (await call(p, body)).status;
try {
  // Dữ liệu bản cũ: hai quản trị, nhân viên có "quyền tài sản"
  fs.writeFileSync(path.join(tmp, 'users.json'), JSON.stringify([]));
  await start();
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  who = 'dung'; await call('/api/setup', { code, u: 'dung', name: 'Dũng', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  assert.equal((await call('/api/state')).j.user.role, 'owner', 'người tạo cổng là quản trị cao nhất');
  srv.kill(); await new Promise((r) => setTimeout(r, 200));
  const old = JSON.parse(fs.readFileSync(path.join(tmp, 'users.json'), 'utf8'));
  old[0].role = 'admin'; old[0].created = 1;
  const pw = old[0];
  old.push({ ...pw, u: 'cu.admin', name: 'Quản trị cũ', role: 'admin', created: 5 }, { ...pw, u: 'cu.kt', name: 'Kế toán cũ', role: 'user', assetRole: 'ketoan', dept: 'Kế toán', created: 6 });
  fs.writeFileSync(path.join(tmp, 'users.json'), JSON.stringify(old));
  await start();
  await as('dung', 'matkhau123');
  let us = (await call('/api/admin/users')).j;
  assert.deepEqual(us.map((x) => [x.u, x.role]), [['dung', 'owner'], ['cu.admin', 'admin'], ['cu.kt', 'ketoan']]);
  assert.ok(!fs.readFileSync(path.join(tmp, 'users.json'), 'utf8').includes('assetRole'));
  console.log('✓ chuyển từ bản cũ: quản trị đầu tiên → quản trị cao nhất; quyền tài sản → vai trò');

  // Quản trị cao nhất tạo đủ vai trò
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  let r = await call('/api/admin/users/bulk', { items: [
    { u: 'qt.phu', name: 'Quản trị phụ', pw: 'quantri123', role: 'admin', dailyVnd: 50000, createIfMissing: true },
    { u: 'tk.truong', name: 'Trưởng kho', dept: 'Kho', pw: 'truongkho1', role: 'truongbp', createIfMissing: true },
    { u: 'kho.nv', name: 'Thủ kho', dept: 'Kho', pw: 'thukho123', createIfMissing: true },
    { u: 'bh.nv', name: 'Bán hàng', dept: 'Bán hàng', pw: 'banhang123', createIfMissing: true },
    { u: 'kt.lan', name: 'Kế toán Lan', dept: 'Kế toán', pw: 'ketoan123', role: 'ketoan', createIfMissing: true },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal((await call('/api/admin/users', { u: 'bh.nv', role: 'truongbp', dept: '' })).status, 400, 'trưởng bộ phận phải có bộ phận');
  assert.equal((await call('/api/admin/users', { u: 'bh.nv', role: 'owner' })).status, 400, 'không tạo quản trị cao nhất thứ hai');
  assert.equal((await call('/api/admin/users', { u: 'dung', role: 'user' })).status, 400, 'không tự hạ quyền');
  console.log('✓ quản trị cao nhất tạo đủ 5 vai trò; chặn vai trò sai');

  // Thủ kho ghi số liệu + ghi nhớ riêng
  await as('kho.nv', 'thukho123');
  script.push([['ghi_so_lieu', { mau: 'Báo cáo kho ngày', ngay: '06/12/2026', so_lieu: { 'Số phiếu xuất': 12 } }], ['ghi_nho', { noi_dung: 'Vợ tên Hoa, hay đón con 17h', nhan: 'Cá nhân' }]]);
  assert.equal((await call('/api/chat', { text: 'ghi số' })).status, 200);
  // Thủ kho đề xuất kiến thức cho bộ phận
  script.push([['de_xuat_kien_thuc', { noi_dung: 'Xe tải 2 tấn kho chỉ chạy được trước 6h sáng vào nội thành', pham_vi: 'bo_phan' }]]);
  await call('/api/chat', { text: 'ghi lại cho bộ phận' });
  script.push([['de_xuat_kien_thuc', { noi_dung: 'Giờ làm toàn công ty từ 8h', pham_vi: 'toan_cong_ty' }]]);
  await call('/api/chat', { text: 'ghi lại cho công ty' });
  assert.equal(await st('/api/admin/users'), 403); assert.equal(await st('/api/admin/kb'), 403);
  assert.equal(await st('/api/ledger?u=bh.nv'), 403, 'nhân viên không xem sổ người khác');

  // Trưởng bộ phận
  await as('tk.truong', 'truongkho1');
  assert.equal((await call('/api/state')).j.user.role, 'truongbp');
  let led = (await call('/api/ledger?u=kho.nv')).j;
  assert.equal(led.u, 'kho.nv'); assert.equal(led.books.length, 1); assert.deepEqual(led.notes, []); assert.equal(led.notesHidden, true); assert.equal(led.readOnly, true);
  assert.deepEqual(led.users.map((x) => x.u).sort(), ['kho.nv', 'tk.truong'], 'chỉ thấy người cùng bộ phận');
  assert.equal(await st('/api/ledger?u=bh.nv'), 403); assert.equal(await st('/api/ledger?u=dung'), 403);
  assert.equal(await st('/api/ledger/day', { u: 'kho.nv', book: 'Báo cáo kho ngày', day: '2026-12-06' }), 403, 'chỉ xem, không xóa');
  assert.equal(await st('/api/ledger/note', { u: 'kho.nv', add: 'x' }), 403);
  let kbv = (await call('/api/admin/kb')).j;
  assert.equal(kbv.deptOnly, true); assert.deepEqual(kbv.scopes, ['Kho']);
  assert.deepEqual(kbv.items.map((x) => x.text), ['Xe tải 2 tấn kho chỉ chạy được trước 6h sáng vào nội thành'], 'chỉ thấy kiến thức bộ phận mình');
  const kId = kbv.items[0].id;
  const allId = (await (async () => { who = 'dung'; const x = (await call('/api/admin/kb')).j.items.find((i) => /toàn công ty/.test(i.text)).id; who = 'tk.truong'; return x; })());
  assert.equal(await st('/api/admin/kb/item', { id: allId, status: 'da_duyet' }), 403, 'không duyệt kiến thức toàn công ty');
  assert.equal(await st('/api/admin/kb/item', { id: kId, scope: 'Toàn công ty', status: 'da_duyet' }), 403, 'không đẩy lên toàn công ty');
  assert.equal(await st('/api/admin/kb/item', { id: kId, scope: 'Kho', status: 'da_duyet' }), 200);
  r = await call('/api/admin/kb/item', { text: 'Kho mở cửa 7h30', scope: 'Toàn công ty' }); assert.equal(r.status, 200); assert.equal(r.j.scope, 'Kho', 'tự thêm: phạm vi ép về bộ phận');
  assert.equal(await st('/api/admin/kb/doc', { del: 'x' }), 403); assert.equal(await st('/api/admin/users'), 403); assert.equal(await st('/api/admin/settings'), 403);
  r = (await call('/api/assets')).j; assert.equal(r.caps.role, 'truongbp');
  console.log('✓ trưởng bộ phận: xem số liệu (không ghi nhớ riêng) của bộ phận, duyệt kiến thức bộ phận, không gì hơn');

  // Kế toán
  await as('kt.lan', 'ketoan123');
  r = (await call('/api/assets')).j; assert.equal(r.caps.all, true); assert.equal(r.caps.money, true); assert.equal(r.caps.edit, false);
  assert.equal(await st('/api/assets/export'), 200); assert.equal(await st('/api/admin/kb'), 403); assert.equal(await st('/api/ledger?u=kho.nv'), 403);
  assert.equal((await call('/api/ledger')).j.limit, 3000, 'hạn mức ghi nhớ kế toán');
  console.log('✓ kế toán: toàn bộ tài sản kèm giá, xuất Excel; không vào quản trị');

  // Quản trị phụ
  await as('qt.phu', 'quantri123');
  for (const p of ['/api/admin/settings', '/api/admin/usage', '/api/admin/diag', '/api/admin/convs/kho.nv']) assert.equal(await st(p), 403, p);
  assert.equal(await st('/api/admin/as', { u: 'kho.nv' }), 403, 'không dùng thử tư cách nhân viên');
  assert.equal(await st('/api/admin/update', {}), 403); assert.equal(await st('/api/admin/test-mail', {}), 403);
  us = (await call('/api/admin/users')).j; assert.equal(us.find((x) => x.u === 'qt.phu').dailyVnd, undefined, 'không thấy hạn mức tiền');
  assert.equal(await st('/api/admin/users', { u: 'kho.nv', dailyVnd: 1 }), 400);
  assert.equal(await st('/api/admin/users', { u: 'kho.nv', role: 'admin' }), 400, 'không cấp quản trị');
  assert.equal(await st('/api/admin/users', { u: 'cu.admin', active: false }), 400, 'không khóa quản trị khác');
  assert.equal(await st('/api/admin/users', { u: 'dung', pw: 'hack12345' }), 400, 'không đổi mật khẩu quản trị cao nhất');
  assert.equal(await st('/api/admin/users', { u: 'kho.nv', role: 'ketoan', imagesPerDay: 2 }), 200, 'sửa được nhân viên');
  assert.equal(await st('/api/admin/users', { u: 'kho.nv', role: 'user' }), 200);
  assert.equal(await st('/api/admin/users', { u: 'moi.nv', name: 'NV mới', dept: 'Kho', pw: 'nhanvien12' }), 200, 'tạo được nhân viên');
  led = (await call('/api/ledger?u=kho.nv')).j; assert.equal(led.books.length, 1); assert.deepEqual(led.notes, []);
  assert.equal(await st('/api/ledger?u=dung'), 403);
  assert.equal((await call('/api/admin/kb')).j.items.length >= 3, true, 'duyệt kiến thức toàn công ty');
  assert.equal((await call('/api/assets')).j.caps.edit, true);
  assert.equal(await st('/api/doc/abc?u=kho.nv'), 404);
  const me = (await call('/api/me/usage')).j; assert.equal(me.used, undefined, 'không thấy số tiền đã dùng');
  console.log('✓ quản trị phụ: nhân viên, tài sản, kiến thức; không khóa API, chi phí, trò chuyện, quản trị khác');

  // Quản trị cao nhất vẫn toàn quyền
  await as('dung', 'matkhau123');
  led = (await call('/api/ledger?u=kho.nv')).j; assert.equal(led.notes.length, 1); assert.equal(led.readOnly, false);
  assert.equal(await st('/api/admin/convs/kho.nv'), 200); assert.equal(await st('/api/admin/usage'), 200);
  assert.equal(await st('/api/admin/users', { u: 'qt.phu', role: 'user' }), 200, 'gỡ quyền quản trị');
  assert.equal(await st('/api/admin/users', { u: 'dung', active: false }), 400);
  console.log('✓ quản trị cao nhất: xem ghi nhớ riêng, trò chuyện, chi phí; cấp/gỡ quản trị');
} finally { srv?.kill(); fake.close(); }
console.log('TẤT CẢ ĐẠT (phân quyền)');
