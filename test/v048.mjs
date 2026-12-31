// 0.48.0: máy anh tự gửi số Warehouse (đơn, khách, công nợ) bằng khóa đẩy; Thu nợ trong Việc hôm nay.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { parsePush, debtOf, debtDue, vnDay, orderNo } from '../lib/whsync.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const iso = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
const utc = (n) => iso(n) + 'T12:00:00.250Z'; // Warehouse ghi 12:00 UTC = 19:00 giờ Việt Nam

// --- phần tính, không cần máy chủ ---
assert.equal(vnDay('2026-12-29T12:00:00.250Z'), '2026-12-29');
assert.equal(vnDay('2026-12-29T18:30:00Z'), '2026-12-30', '18:30 UTC là 01:30 sáng hôm sau ở Việt Nam');
assert.equal(orderNo({ id: 9, ref: 'so12/26-14123' }), 'SO12/26-14123');
assert.equal(orderNo({ id: 9, ref: 'APP-77' }), 'WH9');
{
  const p = parsePush({ orders: [
    { id: 1, ref: 'SO12/26-1', date: utc(-1), cust: '0218.090', staff: 'luong', total: 18000000, st: '4', lines: [{ code: 'A', name: 'Tủ lạnh Toshiba GR-RT234WE', qty: 2, price: 5000000 }, { code: 'B', name: 'Điều hòa Toshiba RAS-H10', qty: 1, price: 10000000 }, { code: 'Q', name: 'Quạt tặng', qty: 1, price: 0, gift: 1 }] },
    { id: 2, ref: 'SO12/26-2', date: utc(-1), cust: '0218.091', staff: 'LUONG', total: 5000000, st: '9', lines: [{ name: 'Quạt', qty: 1, price: 5000000 }] },
    { id: 3, ref: 'SO12/26-3', date: utc(-1), cust: '0218.092', staff: 'LUONG', st: '4', lines: [] },
    { id: 4, date: '', cust: 'x' },
  ] }, { cancel: ['9'], custName: (c) => ({ '0218.090': 'Điện Máy Hòa An HY' })[c] || '' });
  assert.equal(p.orders.length, 1); assert.deepEqual(p.cancelled, ['SO12/26-2']); assert.deepEqual(p.noLines, ['SO12/26-3']); assert.equal(p.skipped, 1);
  assert.deepEqual(p.counts, { 4: 2, 9: 1 });
  const o = p.orders[0];
  assert.equal(o.cust, 'Điện Máy Hòa An HY'); assert.equal(o.cKey, '0218.090'); assert.equal(o.staff, 'LUONG'); assert.equal(o.sKey, 'luong');
  assert.equal(o.net, 18000000, 'chiết khấu cả đơn chia theo dòng, cộng lại đúng tổng đơn');
  assert.equal(o.lines[2].free, true); assert.equal(o.qty, 4);
}
{
  const t = today;
  const d = debtOf([['KPT1', iso(-40), iso(-11), 12500000], ['KPT2', iso(-5), iso(2), 8000000], ['KPT3', iso(-1), iso(20), 3000000], ['CK', iso(-1), '', -500000]], t);
  assert.equal(d.total, 23000000); assert.equal(d.overdue, 12500000); assert.equal(d.days, 11); assert.equal(d.soon, 8000000); assert.equal(d.soonDue, iso(2));
  assert.equal(d.oldest.no, 'KPT1'); assert.ok(debtDue(d));
  assert.ok(!debtDue(debtOf([['KPT9', iso(-40), iso(-11), 400000]], t)), 'dưới 500.000đ bỏ qua');
  assert.ok(!debtDue(debtOf([['KPT9', iso(-1), iso(10), 9000000]], t)), 'chưa đến hạn trong 3 ngày thì chưa nhắc');
}
console.log('✓ đổi số Warehouse: ngày Việt Nam, mã đơn SO, chiết khấu, hàng tặng, đơn hủy theo trạng thái, đơn chưa có dòng hàng giữ bản cũ; công nợ quá hạn, sắp đến hạn, dưới 500.000đ bỏ qua');

// --- qua máy chủ ---
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v048-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5749', DATA_DIR: tmp, PUBLIC_URL: 'https://ai.vidu.vn', WEATHER_FIRST_MS: '3600000', WEATHER_TICK_MS: '3600000', WEATHER_TEST_BASE: 'http://127.0.0.1:9' }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; srv.stdout.on('data', (d) => { out += d; }); srv.stderr.on('data', (d) => { out += d; });
await new Promise((r) => { const t = setInterval(() => { if (/chạy tại/.test(out)) { clearInterval(t); r(); } }, 50); });
const jar = {}; let who = '';
const call = async (p, b, raw, headers = {}) => { const r = await fetch('http://127.0.0.1:5749' + p, { method: b !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': raw ? 'text/plain' : 'application/json', cookie: jar[who] || '', 'x-forwarded-host': 'ai.vidu.vn', ...headers }, body: b === undefined ? undefined : raw ? b : JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0]; const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, j, text: t }; };
const push = (token, b) => fetch('http://127.0.0.1:5749/api/wh/push', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, j: await r.json() }));
const as = async (u, pw) => { who = u; assert.equal((await call('/api/login', { u, pw })).status, 200); };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  assert.equal((await call('/api/admin/users/bulk', { items: [{ u: 'luong', name: 'Nguyễn Văn Lương', dept: 'Bán buôn', pw: 'luong1234', createIfMissing: true }] })).status, 200);
  // chưa có khóa: máy anh gửi bị từ chối
  assert.equal((await push('x'.repeat(40), { orders: [] })).status, 401);
  const k = (await call('/api/admin/sales/wh-key', {})).j;
  assert.ok(k.token && k.url.startsWith('https://'));
  // gửi khách (đã bỏ số điện thoại trên máy anh), rồi đơn 6 tháng theo từng tháng, rồi công nợ
  const customers = [{ code: '0321.001', name: 'Điện Máy Hòa An HY', staff: 'LUONG', region: 'HY', tier: 'A', status: 1 }, { code: '0321.002', name: 'Điện Máy Minh Châu HN', staff: 'LUONG', status: 1 }, { code: '0321.003', name: 'Điện Lạnh Tân Phát HY', staff: 'LUONG', status: 1 }];
  let r = await push(k.token, { tool: 'thu', part: 'khach', customers });
  assert.equal(r.status, 200); assert.equal(r.j.customers.added, 3);
  let id = 100;
  const ord = (n, cust, items, st = '4') => ({ id: id++, ref: `SO12/26-${id}`, date: utc(-n), cust, staff: 'LUONG', st, total: items.reduce((a, x) => a + x[1] * x[2], 0), lines: items.map(([name, qty, price]) => ({ code: name.slice(0, 6), name, qty, price, wh: 'PL' })) });
  const orders = [];
  for (const n of [70, 60, 50, 40, 30, 20, 10]) orders.push(ord(n, '0321.001', [['Điều hòa Toshiba RAS-H10C4KCVG-V', 2, 9000000]]));
  for (const n of [60, 45, 30, 15]) orders.push(ord(n, '0321.002', [['Máy giặt Toshiba AW-DM1600LV', 1, 9000000]]));
  orders.push(ord(1, '0321.003', [['Tủ lạnh Toshiba GR-RT234WE', 1, 4350000]]));
  const cancelled = ord(3, '0321.002', [['Máy giặt Toshiba AW-DM1600LV', 5, 9000000]], '9');
  orders.push(cancelled);
  r = await push(k.token, { tool: 'thu', part: 'don', window: { from: iso(-75), to: today, complete: true }, orders, statusCounts: { 4: 12, 9: 1 } });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.orders.orders, 13, 'chưa chọn trạng thái hủy thì giữ mọi đơn');
  let st = (await call('/api/admin/sales')).j;
  assert.deepEqual(st.wh.counts, { 4: 12, 9: 1 });
  assert.ok(st.staff.some((s) => s.key === 'luong' && s.name === 'LUONG'), 'mã nhân viên Warehouse hiện ở bảng nối tên');
  // anh chọn 9 là đơn hủy; lần gửi sau bỏ đơn đó
  assert.equal((await call('/api/admin/sales/wh-cancel', { values: ['9'] })).status, 200);
  r = await push(k.token, { part: 'don', window: { from: iso(-7), to: today, complete: true }, orders: orders.filter((o) => Date.parse(o.date) >= Date.parse(iso(-7))) });
  assert.equal(r.j.orders.cancelled, 1);
  st = (await call('/api/admin/sales')).j;
  const minh = st.customers.find((c) => c.code === '0321.002');
  assert.equal(minh.orders, 4, 'đơn trạng thái 9 bị bỏ');
  assert.equal(st.customers.find((c) => c.code === '0321.001').orders, 7, 'đơn ngoài khung 7 ngày giữ nguyên');
  assert.equal((await call('/api/admin/sales/staff', { key: 'luong', u: 'luong' })).status, 200);
  // Công nợ: Hòa An quá hạn, Tân Phát sắp đến hạn (vừa lấy hàng, không đến lượt gọi), Minh Châu nợ ít bỏ qua; một khách nợ chưa có đơn
  r = await push(k.token, { part: 'congno', debts: { batch: 'b2', full: 'b1', list: [
    { code: '0321.001', no: 'KPT12/26-001', date: utc(-40), due: utc(-11), bal: 12500000 },
    { code: '0321.003', no: 'KPT12/26-050', date: utc(-1), due: utc(2), bal: 4350000 },
    { code: '0321.002', no: 'KPT12/26-060', date: utc(-50), due: utc(-20), bal: 300000 },
  ] } });
  assert.equal(r.j.debts.customers, 3);
  st = (await call('/api/admin/sales')).j;
  assert.equal(st.wh.debts.due, 2); assert.equal(st.wh.last.part, 'congno');
  assert.ok(!JSON.stringify(st).includes(k.token), 'khóa gửi không hiện lại');

  await as('luong', 'luong1234');
  let c = (await call('/api/calls')).j;
  const names = c.items.map((x) => `${x.name}|${x.kind || 'goi'}`);
  assert.deepEqual(names, ['Điện Máy Hòa An HY|ca_hai', 'Điện Lạnh Tân Phát HY|no', 'Điện Máy Minh Châu HN|goi'], 'thu nợ trước (quá hạn lâu nhất trước), gộp với gọi hàng nếu cả hai, rồi gọi hàng');
  const [hoa, tan] = c.items;
  assert.match(hoa.debt.line, /^Nhắc nợ: Nợ 12,5 triệu, quá hạn 12,5 triệu, lâu nhất 11 ngày$/);
  assert.match(hoa.debt.why, /KPT12\/26-001/);
  assert.match(hoa.reason, /Đã 10 ngày chưa nhập hàng/, 'việc gộp vẫn có câu gọi hàng');
  assert.match(tan.debt.line, /4,4 triệu đến hạn/);
  assert.match(tan.debt.zalo, /NPP Hương Anh kính chào Quý Đối Tác Điện Lạnh Tân Phát HY\. Khoản công nợ 4\.350\.000đ đến hạn ngày/);
  assert.ok(c.debtResults.includes('hen_tra'));
  // hẹn trả: phải chọn ngày; số nợ lúc gọi được ghi lại để hôm sau đối chiếu
  assert.equal((await call('/api/calls/result', { id: '0321.001', result: 'hen_tra', note: 'Khách hẹn chuyển khoản' })).status, 400);
  r = await call('/api/calls/result', { id: '0321.001', result: 'hen_tra', payBy: today, note: 'Khách hẹn chuyển khoản chiều nay' });
  assert.equal(r.status, 200); assert.equal(r.j.item.done, true);
  assert.equal((await call('/api/calls/result', { id: '0321.002', result: 'hen_tra', payBy: today, note: 'Khách hẹn trả trong ngày' })).status, 400, 'khách không có việc thu nợ thì không chọn được hẹn trả');
  c = (await call('/api/calls')).j;
  assert.equal(c.summary.thu_no, 2); assert.equal(c.summary.hen_tra, 1);
  // Tân Phát trả hết: lần gửi công nợ sau không còn → việc tự gạch "Đã trả nợ"
  await as('dung', 'matkhau123');
  await push(k.token, { part: 'congno', debts: { batch: 'b3', list: [{ code: '0321.001', no: 'KPT12/26-001', date: utc(-40), due: utc(-11), bal: 12500000 }] } });
  await as('luong', 'luong1234');
  c = (await call('/api/calls')).j;
  assert.equal(c.items.find((x) => x.id === '0321.003').auto, 'Đã trả nợ');
  // chốt an toàn: Warehouse bảo trì trả thiếu số → không bỏ đơn; anh cho phép (force) thì mới bỏ
  await as('dung', 'matkhau123');
  const many = []; for (let i = 0; i < 30; i++) many.push(ord(40 + (i % 5), '0321.009', [['Quạt Toshiba F-LSA10', 1, 1500000]]));
  r = await push(k.token, { part: 'don', window: { from: iso(-50), to: iso(-35), complete: true }, orders: many });
  assert.equal(r.j.orders.orders, 30);
  r = await push(k.token, { part: 'don', window: { from: iso(-50), to: iso(-35), complete: true }, orders: many.slice(0, 2) });
  assert.ok(r.j.orders.guard?.would > 20, 'lần gửi thiếu số: giữ số cũ'); assert.equal(r.j.orders.dropped, 0);
  const would = r.j.orders.guard.would;
  st = (await call('/api/admin/sales')).j;
  assert.equal(st.customers.find((c) => c.code === '0321.009').orders, 30);
  r = await push(k.token, { part: 'don', window: { from: iso(-50), to: iso(-35), complete: true }, orders: many.slice(0, 2), force: true });
  assert.equal(r.j.orders.dropped, would); assert.equal(r.j.orders.guard, undefined);
  // công nợ: bản mới ít hơn nửa số khách nợ của bản cũ thì giữ bản cũ
  const big = []; for (let i = 0; i < 40; i++) big.push({ code: `09${String(i).padStart(2, '0')}.000`, no: 'K' + i, date: utc(-30), due: utc(-5), bal: 1000000 });
  await push(k.token, { part: 'congno', debts: { batch: 'b4', list: big } });
  r = await push(k.token, { part: 'congno', debts: { batch: 'b5', list: big.slice(0, 5) } });
  assert.deepEqual(r.j.debts.guard, { prev: 40, next: 5 });
  assert.equal((await call('/api/admin/sales')).j.wh.debts.debtors, 40);
  r = await push(k.token, { part: 'congno', debts: { batch: 'b5', list: big.slice(0, 5) }, force: true });
  assert.equal(r.j.debts.guard, undefined); assert.equal((await call('/api/admin/sales')).j.wh.debts.debtors, 5);
  // sai khóa nhiều lần thì khóa tạm
  for (let i = 0; i < 5; i++) await push('y'.repeat(40), {});
  assert.equal((await push(k.token, {})).status, 429);
  console.log('✓ máy anh gửi khách, đơn theo khung ngày, công nợ bằng khóa đẩy; anh chọn trạng thái đơn hủy; Thu nợ xếp trước và gộp với gọi hàng; hẹn trả ghi ngày; trả hết thì tự gạch; lần gửi thiếu số (Warehouse bảo trì) thì giữ số cũ');
} finally { srv.kill(); }
