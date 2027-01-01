// 0.45.0: Giao việc gọi hàng — quản trị dán báo cáo bán hàng Warehouse, nối tên nhân viên, giao khách cho tài khoản;
// nhân viên mở Việc hôm nay, ghi kết quả + note; người khác không xem được; quản trị xem bảng từng người.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v045-'));
const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const ago = (n) => { const d = new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10); return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4); };
const T = '\t';
const row = (...c) => c.join(T) + T + T + T;
const fmt = (n) => n.toLocaleString('de-DE');
let seq = 1;
const lines = []; let tq = 0, tn = 0;
const order = (d, cust, staff, items) => {
  const so = `SO12/26-${String(seq++).padStart(5, '0')}`;
  const q = items.reduce((a, x) => a + x[1], 0), n = items.reduce((a, x) => a + x[1] * x[2], 0);
  tq += q; tn += n;
  lines.push(row('', '', `Đơn hàng: ${so} - CCCD 000000000009`, '', '', '', '', q, '', fmt(n), fmt(n) + '.00'));
  for (const [name, qty, price] of items) lines.push(row(so, d, cust, staff, 'PL', name, 'Chiếc', qty, fmt(price) + '.00', fmt(qty * price), fmt(qty * price) + '.00'));
};
// Hòa An: 12 ngày một lần, nay 18 ngày; Bắc Sơn: vừa lấy hôm qua; Thu Hà: của người khác
for (const n of [90, 78, 66, 54, 42, 30, 18]) order(ago(n), 'Điện Máy Hòa An HY', 'Trần Văn Bình', [['Tủ lạnh Toshiba GR-RT234WE-PMV(52)', 2, 4350000]]);
for (const n of [40, 20, 1]) order(ago(n), 'Điện Máy Bắc Sơn HY', 'Trần Văn Bình', [['Máy giặt Panasonic NA-F90S10BRV', 1, 5250000]]);
for (const n of [60, 35, 10]) order(ago(n), 'Điện Máy Thu Hà HD', 'Lê Thị Cúc', [['Máy sấy Electrolux EDV804H3WC', 1, 7300000]]);
lines.push(row('', '', 'Tổng cộng:', '', '', '', '', tq, '', fmt(tn), fmt(tn) + '.00'));
const paste = lines.join('\n');

const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5745', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {}; let who = '';
const call = async (p, b, raw) => { const r = await fetch('http://127.0.0.1:5745' + p, { method: b !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': raw ? 'text/plain' : 'application/json', cookie: jar[who] || '' }, body: b === undefined ? undefined : raw ? b : JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0]; const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, j, text: t }; };
const as = async (u, pw) => { who = u; assert.equal((await call('/api/login', { u, pw })).status, 200); };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  await call('/api/admin/users/bulk', { items: [
    { u: 'binh', name: 'Trần Văn Bình', dept: 'Bán hàng', pw: 'nhanvien1a', createIfMissing: true },
    { u: 'cuc', name: 'Lê Thị Cúc', dept: 'Bán hàng', pw: 'nhanvien1b', createIfMissing: true },
  ] });

  // Xem trước không ghi gì
  let r = await call('/api/admin/sales/preview', paste, true);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.j.orders, 13); assert.equal(r.j.check.ok, true); assert.equal(r.j.impact.replaced, 0);
  assert.deepEqual(r.j.staff.map((x) => x.name), ['Lê Thị Cúc', 'Trần Văn Bình']);
  assert.ok(!r.text.includes('000000000009'), 'không trả lại CCCD');
  assert.equal((await call('/api/admin/sales')).j.span, null, 'xem trước chưa lưu');
  assert.equal((await call('/api/admin/sales/preview', 'linh tinh', true)).status, 400);
  r = await call('/api/admin/sales/import', paste, true);
  assert.equal(r.j.saved.orders, 13);
  r = await call('/api/admin/sales/import', paste, true);
  assert.equal(r.j.saved.replaced, 13, 'dán lại thay đơn cũ, không nhân đôi');
  console.log('✓ dán báo cáo: xem trước, lưu, dán lại không nhân đôi, không giữ CCCD');

  // Nối tên nhân viên, giao khách theo gợi ý
  let st = (await call('/api/admin/sales')).j;
  for (const s of st.staff) assert.equal((await call('/api/admin/sales/staff', { key: s.key, u: s.name.startsWith('Trần') ? 'binh' : 'cuc' })).status, 200);
  st = (await call('/api/admin/sales')).j;
  assert.equal(st.customers.length, 3);
  assert.ok(st.customers.every((c) => c.owner && c.auto), 'nhận khách theo đơn');
  assert.equal((await call('/api/admin/sales/owner', { keys: ['x'], u: 'khongco' })).status, 400);
  // danh sách khách có mã: dán một lần, khách trên đơn gộp vào mã, khách chưa có đơn vẫn hiện để giao tay
  const list = ['Mã điểm\tTên điểm\tĐịa chỉ\tKinh độ\tVĩ độ', '0321.001\tĐiện Máy Hòa An HY\t\t106.05\t20.65', '0321.002\tĐiện Máy Ngọc Lan HY\t\t106.1\t20.7'].join('\n');
  r = await call('/api/admin/sales/custlist/preview', list, true);
  assert.equal(r.j.n, 2); assert.equal(r.j.isNew, 2);
  r = await call('/api/admin/sales/custlist/import', list, true);
  assert.equal(r.j.saved.merged, 1);
  st = (await call('/api/admin/sales')).j;
  assert.equal(st.customers.find((c) => c.code === '0321.001').owner, 'binh');
  const ngocLan = st.customers.find((c) => c.code === '0321.002');
  assert.equal(ngocLan.orders, 0); assert.equal(ngocLan.owner, '');
  assert.equal((await call('/api/admin/sales/owner', { keys: [ngocLan.key], u: 'binh' })).j.n, 1);
  assert.ok(st.ownerLog.some((x) => /Nhận theo đơn/.test(x.why)));
  console.log('✓ nối tên nhân viên, nhận khách theo đơn, danh sách khách có mã, giao tay khách chưa có đơn');

  // Bình mở Việc hôm nay: Hòa An quá nhịp, Bắc Sơn vừa lấy nên không có, không thấy khách của Cúc
  await as('binh', 'nhanvien1a');
  r = await call('/api/calls');
  assert.equal(r.status, 200, r.text);
  // 0.50.0: Ngọc Lan (giao tay, chưa có đơn) cũng được giao gọi, xếp sau khách đến nhịp
  assert.deepEqual(r.j.items.map((x) => x.name), ['Điện Máy Hòa An HY', 'Điện Máy Ngọc Lan HY']);
  assert.match(r.j.items[0].reason, /Đã 18 ngày chưa nhập hàng, thường 12 ngày lấy một lần/);
  assert.equal((await call('/api/calls?u=cuc')).status, 403);
  const id = r.j.items[0].id;
  assert.equal((await call('/api/calls/result', { id, result: 'co_don', note: 'ok' })).status, 400);
  r = await call('/api/calls/result', { id, result: 'hen_lay', follow: '2099-01-01', product: 'GR-RT234', note: 'khách hẹn thứ Hai lấy 2 tủ' });
  assert.equal(r.status, 200, r.text); assert.equal(r.j.item.done, true);
  const book = (await call('/api/customers')).j.list;
  assert.match(book[0].log.at(-1).text, /Gọi hàng: Hẹn lấy ngày 01\/01\/2099\. khách hẹn thứ Hai lấy 2 tủ/);
  r = await call('/api/calls/customer?key=' + encodeURIComponent(id));
  assert.equal(r.j.times, 7); assert.equal(r.j.calls.length, 1);
  const thuHa = (await (async () => { who = 'dung'; await as('dung', 'matkhau123'); const x = (await call('/api/admin/sales')).j.customers.find((c) => c.name.startsWith('Điện Máy Thu Hà')).key; await as('binh', 'nhanvien1a'); return x; })());
  assert.equal((await call('/api/calls/customer?key=' + encodeURIComponent(thuHa))).status, 403, 'không xem thẻ khách người khác');
  r = await call('/api/calls/filter?q=RT234');
  assert.deepEqual(r.j.list.map((x) => x.name), ['Điện Máy Hòa An HY']);
  assert.equal((await call('/api/admin/sales')).status, 403);
  console.log('✓ nhân viên: việc hôm nay, note bắt buộc, ghi vào sổ tay khách, chỉ thấy khách mình');

  // Quản trị xem bảng
  await as('dung', 'matkhau123');
  st = (await call('/api/admin/sales')).j;
  const b = st.board.find((x) => x.u === 'binh');
  assert.equal(b.done, 1); assert.equal(b.hen_lay, 1);
  r = await call('/api/calls?u=binh');
  assert.equal(r.j.items[0].note, 'khách hẹn thứ Hai lấy 2 tủ');
  assert.ok(r.j.people.some((x) => x.u === 'cuc'));
  console.log('✓ quản trị xem bảng từng người và từng dòng note');
} finally { srv.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
