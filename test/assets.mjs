// Kiểm thử mục Tài sản: quyền xem theo vai trò, thêm/nhập Excel, cấp phát/thu hồi kèm biên bản, khóa TK → nhắc thu hồi, tem QR, AI tra tài sản.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { qrMatrix } from '../lib/qr.mjs';
import { parseDay, parseMoney, typeCode, statusCode } from '../lib/assets.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-assets-'));

// Hàm nhỏ
assert.equal(parseDay('15/03/2025'), '2025-03-15'); assert.equal(parseDay('1-2-26'), '2026-02-01'); assert.equal(parseDay(45731), '2025-03-15'); assert.equal(parseDay('31/02/2025'), null); assert.equal(parseDay(''), '');
assert.equal(parseMoney('18.500.000'), 18500000); assert.equal(parseMoney('18,5tr'), 18500000); assert.equal(parseMoney('18500000đ'), 18500000); assert.ok(Number.isNaN(parseMoney('abc')));
assert.equal(typeCode('Laptop'), 'LT'); assert.equal(typeCode('máy in'), 'MI'); assert.equal(typeCode('Điện thoại'), 'DT'); assert.equal(typeCode('máy tính bảng'), 'MB'); assert.equal(typeCode('Máy tính bàn'), 'PC'); assert.equal(typeCode('LT'), 'LT');
assert.equal(statusCode('Đang dùng'), 'dang_dung'); assert.equal(statusCode('chưa giao'), 'trong_kho'); assert.equal(statusCode('hỏng'), 'hong'); assert.equal(statusCode('xyz'), null);
assert.equal(qrMatrix('https://x.sslip.io/#ts=VT-LT-0001').length, 29); // phiên bản 3, dễ quét khi in nhỏ
console.log('✓ đọc ngày, tiền, loại, tình trạng; kích thước QR');

// AI giả: gọi tra_tai_san rồi trả lại kết quả
const script = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b), last = body.messages.at(-1);
    const isResult = Array.isArray(last.content) && last.content[0]?.type === 'tool_result';
    const calls = isResult ? [] : script.shift() || [];
    const out = calls.length ? { content: calls.map((c, i) => ({ type: 'tool_use', id: 't' + i, name: c[0], input: c[1] })), stop_reason: 'tool_use' } : { content: [{ type: 'text', text: isResult ? 'KQ: ' + last.content.map((x) => x.content).join(' || ') : 'ok' }], stop_reason: 'end_turn' };
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ...out, usage: { input_tokens: 10, output_tokens: 5 } }));
  });
}).listen(5697);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5698', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5697/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {};
let who = 'dung';
async function call(p, body, extra = {}) {
  const r = await fetch('http://127.0.0.1:5698' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie: jar[who] || '', ...(extra.headers || { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : extra.headers ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, j: ct.includes('json') ? await r.json() : null, text: ct.includes('html') ? await r.text() : null, buf: !ct.includes('json') && !ct.includes('html') ? Buffer.from(await r.arrayBuffer()) : null };
}
const as = async (u, pw) => { who = u; const r = await call('/api/login', { u, pw }); assert.equal(r.status, 200, JSON.stringify(r.j)); };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', name: 'Nguyễn Tiến Dũng', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  let r = await call('/api/admin/users/bulk', { items: [
    { u: 'kt.lan', name: 'Kế toán Lan', dept: 'Kế toán', pw: 'ketoan123', assetRole: 'ketoan', createIfMissing: true },
    { u: 'kho.truong', name: 'Trưởng kho Hùng', dept: 'Kho', pw: 'truong123', assetRole: 'truongbp', createIfMissing: true },
    { u: 'kho.nv', name: 'Thủ kho Nam', dept: 'Kho', pw: 'khonv1234', createIfMissing: true },
    { u: 'bh.ha', name: 'Trần Thị Hà', dept: 'Bán hàng', pw: 'banhang123', createIfMissing: true },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal((await call('/api/admin/users', { u: 'bh.ha', assetRole: 'sep' })).status, 400);
  assert.equal((await call('/api/admin/users')).j.find((x) => x.u === 'kt.lan').assetRole, 'ketoan');
  console.log('✓ quyền tài sản theo tài khoản (kế toán / trưởng bộ phận)');

  // File mẫu + nhập Excel (dán từ Excel)
  r = await call('/api/assets/template');
  assert.equal(r.status, 200); assert.equal(r.buf.subarray(0, 2).toString(), 'PK');
  const head = 'Loại\tTên thiết bị\tHãng\tModel\tSố serial\tNgày mua\tGiá mua (đ)\tBảo hành đến\tVị trí\tBộ phận\tNgười giữ (tên đăng nhập)\tTình trạng';
  const bad = [head, 'Laptop\tLaptop HP 240\tHP\t240 G8\tCND1\t31/02/2025\t12.000.000\t\tVP\tBán hàng\tbh.ha\t', 'Máy in\tCanon 2900\tCanon\tLBP2900\t\t\t\t\tKho Nghệ An\tKho\tai.do\t'].join('\n');
  r = await call('/api/assets/import?dry=1', { text: bad });
  assert.equal(r.status, 200); assert.equal(r.j.ok, false); assert.equal(r.j.errors.length, 2, JSON.stringify(r.j.errors));
  assert.match(r.j.errors.join(' '), /Ngày mua/); assert.match(r.j.errors.join(' '), /ai\.do/);
  const good = [head,
    'Laptop\tLaptop HP 240\tHP\t240 G8\tCND1\t15/03/2025\t12.000.000\t15/03/2027\tVP Hưng Yên\tBán hàng\tbh.ha\t',
    'Máy in\tCanon 2900\tCanon\tLBP2900\tMI-77\t\t3,2tr\t' + new Date(Date.now() + 10 * 86400000 + 7 * 3600000).toISOString().slice(0, 10) + '\tKho Nghệ An\tKho\t\tĐang dùng',
    'Điện thoại\tSamsung A15\tSamsung\tA15\tR58\t01/10/2026\t4500000\t\tVP\tBán hàng\t\tChưa giao', ''].join('\n');
  r = await call('/api/assets/import?dry=1', { text: good });
  assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.deepEqual(r.j.rows.map((x) => x.id), ['VT-LT-0001', 'VT-MI-0001', 'VT-DT-0001']);
  assert.equal((await call('/api/assets')).j.items.length, 0, 'xem trước không ghi gì');
  r = await call('/api/assets/import', { text: good }); assert.equal(r.j.added, 3);
  console.log('✓ nhập Excel: lỗi thì không nhập dòng nào, xem trước rồi mới nhập, tự cấp mã');

  // Thêm tay một laptop chưa giao
  r = await call('/api/assets/save', { isNew: true, type: 'LT', name: 'Laptop Dell Latitude 5420', brand: 'Dell', serial: '5CG1', price: '18500000', buyDate: '2025-05-01', warrantyUntil: '2027-05-01', dept: 'Kho' });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.item.id, 'VT-LT-0002'); assert.equal(r.j.item.status, 'trong_kho');
  assert.equal((await call('/api/assets/save', { isNew: true, type: 'LT', name: 'x', holder: 'bh.ha', status: 'Chưa giao' })).status, 400);
  r = await call('/api/assets/save', { id: 'VT-LT-0002', location: 'Kho Nghệ An', price: '19.000.000' });
  assert.equal(r.j.item.location, 'Kho Nghệ An'); assert.match(r.j.item.history.at(-1).text, /Giá mua: 18\.500\.000đ → 19\.000\.000đ/);
  console.log('✓ thêm / sửa tay, lịch sử ghi rõ thay đổi');

  // Cấp phát → biên bản
  r = await call('/api/assets/handover', { kind: 'giao', ids: ['VT-LT-0002', 'VT-DT-0001'], user: 'kho.nv', condition: 'Bình thường, có sạc', day: '2026-12-07' });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.record.id, 'BG-2026-0001'); assert.equal(r.j.record.n, 2);
  assert.equal((await call('/api/assets/handover', { kind: 'giao', ids: ['VT-LT-0002'], user: 'bh.ha' })).status, 400, 'đang ở chỗ người khác thì không giao');
  r = await call('/api/assets/bb?id=BG-2026-0001');
  assert.equal(r.status, 200); assert.match(r.text, /BIÊN BẢN BÀN GIAO TÀI SẢN/); assert.match(r.text, /Thủ kho Nam/); assert.match(r.text, /VT-DT-0001/); assert.match(r.text, /CÔNG TY TNHH THƯƠNG MẠI VIỆT TUẤN/);
  let x = (await call('/api/assets/item?id=VT-LT-0002')).j.item;
  assert.equal(x.holder, 'kho.nv'); assert.equal(x.status, 'dang_dung'); assert.equal(x.price, 19000000);
  console.log('✓ cấp phát nhiều máy một biên bản, in biên bản, chặn giao trùng');

  // Quyền xem
  await as('kho.nv', 'khonv1234');
  r = await call('/api/assets');
  assert.deepEqual(r.j.items.map((y) => y.id).sort(), ['VT-DT-0001', 'VT-LT-0002']); assert.equal(r.j.items[0].price, undefined, 'nhân viên không thấy giá');
  assert.equal(r.j.handovers.length, 1); assert.equal((await call('/api/assets/bb?id=BG-2026-0001')).status, 200, 'người nhận xem được biên bản của mình');
  r = await call('/api/assets/item?id=VT-LT-0001'); assert.equal(r.j.limited, true); assert.equal(r.j.item.holderName, 'Trần Thị Hà'); assert.equal(r.j.item.price, undefined);
  assert.equal((await call('/api/assets/save', { id: 'VT-LT-0002', note: 'x' })).status, 403);
  assert.equal((await call('/api/assets/handover', { kind: 'thu', ids: ['VT-LT-0002'] })).status, 403);
  assert.equal((await call('/api/assets/export')).status, 403);
  await as('bh.ha', 'banhang123');
  assert.equal((await call('/api/assets/bb?id=BG-2026-0001')).status, 404, 'người khác không xem được biên bản');
  await as('kho.truong', 'truong123');
  r = await call('/api/assets');
  assert.deepEqual(r.j.items.map((y) => y.id).sort(), ['VT-DT-0001', 'VT-LT-0002', 'VT-MI-0001'], 'trưởng kho thấy máy bộ phận Kho');
  await as('kt.lan', 'ketoan123');
  r = await call('/api/assets');
  assert.equal(r.j.items.length, 4); assert.equal(r.j.items.find((y) => y.id === 'VT-LT-0001').price, 12000000);
  r = await call('/api/assets/export'); assert.equal(r.status, 200); assert.equal(r.buf.subarray(0, 2).toString(), 'PK');
  assert.equal((await call('/api/assets/labels')).status, 403);
  console.log('✓ quyền: nhân viên thấy máy mình; trưởng bộ phận thấy bộ phận; kế toán thấy hết kèm giá; ai quét tem cũng biết máy của ai');

  // AI tra tài sản
  await as('kho.nv', 'khonv1234');
  script.push([['tra_tai_san', { cua_toi: true }]]);
  r = await call('/api/chat', { text: 'laptop em đang giữ còn bảo hành không?' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.match(r.j.message.text, /VT-LT-0002/); assert.match(r.j.message.text, /01\/05\/2027/); assert.doesNotMatch(r.j.message.text, /gia_mua/);
  script.push([['tra_tai_san', { tu_khoa: 'Canon' }]]);
  r = await call('/api/chat', { text: 'máy in canon ai giữ' });
  assert.match(r.j.message.text, /"tong":0/, 'nhân viên không tra được máy ngoài phạm vi');
  console.log('✓ AI tra máy mình giữ, không lộ máy ngoài phạm vi, không lộ giá');

  // Thu hồi + khóa TK → nhắc thu hồi
  await as('dung', 'matkhau123');
  assert.equal((await call('/api/assets/handover', { kind: 'thu', ids: ['VT-LT-0002', 'VT-LT-0001'] })).status, 400, 'hai người giữ khác nhau');
  r = await call('/api/assets/handover', { kind: 'thu', ids: ['VT-LT-0002'], after: 'hong', condition: 'Vỡ bản lề', day: '2026-12-08' });
  assert.equal(r.j.record.id, 'TH-2026-0002');
  x = (await call('/api/assets/item?id=VT-LT-0002')).j.item;
  assert.equal(x.holder, null); assert.equal(x.status, 'hong'); assert.equal(x.history.length, 4);
  assert.match((await call('/api/assets/bb?id=TH-2026-0002')).text, /BIÊN BẢN THU HỒI TÀI SẢN[\s\S]*Vỡ bản lề[\s\S]*Hỏng/);
  r = await call('/api/admin/users', { u: 'bh.ha', active: false });
  assert.deepEqual(r.j.heldAssets, ['VT-LT-0001']);
  r = await call('/api/assets');
  assert.deepEqual(r.j.orphans.map((o) => o.id), ['VT-LT-0001']); assert.equal(r.j.items.find((y) => y.id === 'VT-LT-0001').holderLocked, true);
  r = await call('/api/assets/handover', { kind: 'thu', ids: ['VT-LT-0001'] }); assert.equal(r.status, 200, 'thu hồi được từ TK đã khóa');
  assert.equal((await call('/api/assets')).j.orphans.length, 0);
  console.log('✓ thu hồi kèm biên bản; khóa TK báo máy còn giữ; thu hồi xong hết cảnh báo');

  // Tem QR
  r = await call('/api/assets/labels?ids=VT-MI-0001,VT-DT-0001');
  assert.equal(r.status, 200); assert.equal((r.text.match(/<svg/g) || []).length, 2); assert.match(r.text, /VT-MI-0001/);
  const svg = r.text.match(/<svg[\s\S]*?<\/svg>/)[0];
  // Quét thử bằng OpenCV nếu máy có (máy phát triển); máy chủ không có thì bỏ qua bước này
  const py = spawnSync('python3', ['-I', '-c', `
import sys, re, numpy as np, cv2
s = sys.stdin.read(); n = int(re.search(r'viewBox="0 0 (\\d+)', s).group(1))
img = np.full((n, n), 255, np.uint8)
for x, y, w in re.findall(r'M(\\d+) (\\d+)h(\\d+)', s): img[int(y), int(x):int(x)+int(w)] = 0
img = np.kron(img, np.ones((8, 8), np.uint8))
print(cv2.QRCodeDetector().detectAndDecode(img)[0])`], { input: svg, encoding: 'utf8' });
  if (py.status === 0) { assert.equal(py.stdout.trim(), 'http://127.0.0.1:5698/#ts=VT-MI-0001'); console.log('✓ tem QR quét ra đúng địa chỉ mở máy'); }
  else console.log('· bỏ qua quét thử QR (máy không có python3 + OpenCV)');
} finally { srv.kill(); fake.close(); }
console.log('TẤT CẢ ĐẠT (tài sản)');
