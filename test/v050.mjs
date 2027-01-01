// 0.50.0: dán danh sách khách theo từng nhân viên (bảng khách hàng Warehouse, 26 cột, có hoặc không dòng tiêu đề).
// Danh sách là gốc cho người giữ khách; dán lại thì thay danh sách cũ của người đó; sau ngày dán, đơn của ai thì khách về người đó.
// Khách chưa lấy hàng (kể cả "Ko mua") vẫn được giao gọi; số điện thoại bấm gọi được; không lưu CCCD, mã số thuế, ngày sinh, email.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { parseStaffList } from '../lib/sales.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v050-'));
const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const iso = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
const vn = (n) => { const d = iso(n); return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4); };
const T = '\t', fmt = (n) => n.toLocaleString('de-DE');
// Bảng khách hàng: Tên | Mã | Nhóm mẹ | Phân hàng | Tỉnh | Huyện | Địa chỉ | Địa chỉ HĐ | NVKD | MST | Email | Điện thoại | Đối tác | ĐT đối tác | Số file | CCCD | Ngày cấp | Nơi cấp | Đơn vị cơ sở | Tên HĐ | Nợ cố định | Vùng | Ngày sửa | Ngày tạo | ID | Tình trạng
const kh = (name, code, cls, nv, phone, contact, cphone) => [name, code, 'HY1', cls, 'Tỉnh Hưng Yên', 'Huyện Văn Lâm', 'Xóm 1, Văn Lâm', 'Xóm 1, Xã Văn Lâm', nv, '0991234567', 'shop@vidu.vn', phone, contact, cphone, '1', '001099012345', '01/01/80', '', '', 'HỘ KINH DOANH THỬ', '70.000.000.00', 'Tỉnh Hưng Yên', '25/12/26', '20/06/24', '7163602', 'Đang liên lạc'].join(T);
const listCuc = [
  kh('Điện Máy Hòa An HY', '0321.001', 'Loại 2', 'Lê Thị Cúc', '0912.345.678', 'Nguyễn Văn An', '0987654321'),
  kh('Điện Máy Sơn Hạnh HY', '0321.009', 'Ko mua', 'Lê Thị Cúc', '0915838870', 'Nguyễn Thị Hạnh', '0357487858'),
  kh('Khách lẻ Cúc bán', '0321.0001', '', 'Lê Thị Cúc', '', '', ''),
].join('\n');
const hdr = 'Tên\tMã\tNhóm mẹ\tPhân hàng khách hàng\tTỉnh\tHuyện\tĐịa chỉ\tĐịa chỉ trên hóa đơn\tNVKD\tMã số thuế\tEmail\tĐiện thoại\tĐối tác\tĐiện thoại đối tác\tSố file\tSố CMT/CCCD\tNgày cấp\tNơi cấp\tĐơn vị cơ sở\tTên\tNợ cố định\tVùng\tNgày sửa gần nhất\tNgày tạo\tID\tTình trạng khách hàng';
const listBinh = [hdr, kh('Điện Máy Minh Châu HY', '0321.002', 'Tổng hợp', 'Trần Văn Bình', '0988 111 222', 'Trần Minh', '')].join('\n');

// đọc bảng: không dòng tiêu đề và có dòng tiêu đề đều ra đúng cột; bỏ khách lẻ; không giữ CCCD, MST, email
let p = parseStaffList(listCuc);
assert.equal(p.list.length, 2); assert.equal(p.retail, 1);
assert.deepEqual(p.list[0], { code: '0321.001', name: 'Điện Máy Hòa An HY', group: 'HY1', cls: 'Loại 2', prov: 'Tỉnh Hưng Yên', dist: 'Huyện Văn Lâm', addr: 'Xóm 1, Văn Lâm', staff: 'Lê Thị Cúc', phone: '0912345678', contact: 'Nguyễn Văn An', cphone: '0987654321', area: 'HY' });
assert.ok(!JSON.stringify(p).includes('001099012345') && !JSON.stringify(p).includes('0991234567') && !JSON.stringify(p).includes('shop@vidu.vn'));
p = parseStaffList(listBinh);
assert.equal(p.list[0].code, '0321.002'); assert.equal(p.list[0].cls, 'Tổng hợp'); assert.equal(p.list[0].phone, '0988111222'); assert.equal(p.list[0].contact, 'Trần Minh');
assert.equal(parseStaffList('Cửa hàng A\t0383.855\tNA3\tLoại 3\t\t\t\t\tPhương\t\t\t0867655686/0982565311').list[0].phone, '0867655686 / 0982565311');

// số bán hàng: Bình lên đơn cho Hòa An và Minh Châu trước ngày dán danh sách
const lines = []; let seq = 1, tq = 0, tn = 0;
const row = (...c) => c.join(T) + T + T + T;
const order = (d, cust, staff) => { const so = `SO12/26-${String(seq++).padStart(5, '0')}`; tq += 1; tn += 5000000; lines.push(row('', '', `Đơn hàng: ${so}`, '', '', '', '', 1, '', fmt(5000000), fmt(5000000) + '.00')); lines.push(row(so, d, cust, staff, 'PL', 'Tủ lạnh Toshiba GR-RT234WE-PMV(52)', 'Chiếc', 1, fmt(5000000) + '.00', fmt(5000000), fmt(5000000) + '.00')); };
for (const n of [40, 30, 20, 10]) { order(vn(-n), 'Điện Máy Hòa An HY', 'Trần Văn Bình'); order(vn(-n), 'Điện Máy Minh Châu HY', 'Trần Văn Bình'); }
order(vn(-50), 'Điện Máy Phú Gia HY', 'Trần Văn Bình');
lines.push(row('', '', 'Tổng cộng:', '', '', '', '', tq, '', fmt(tn), fmt(tn) + '.00'));

const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5750', DATA_DIR: tmp, WEATHER_FIRST_MS: '3600000', WEATHER_TICK_MS: '3600000', WEATHER_TEST_BASE: 'http://127.0.0.1:9' }, stdio: ['ignore', 'pipe', 'inherit'] });
let out = ''; srv.stdout.on('data', (d) => { out += d; });
await new Promise((r) => { const t = setInterval(() => { if (/chạy tại/.test(out)) { clearInterval(t); r(); } }, 50); });
const jar = {}; let who = '';
const call = async (pth, b, raw) => { const r = await fetch('http://127.0.0.1:5750' + pth, { method: b !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': raw ? 'text/plain' : 'application/json', cookie: jar[who] || '' }, body: b === undefined ? undefined : raw ? b : JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0]; const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, j, t }; };
const as = async (u, pw) => { who = u; assert.equal((await call('/api/login', { u, pw })).status, 200); };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  assert.equal((await call('/api/admin/users/bulk', { items: [{ u: 'binh', name: 'Trần Văn Bình', dept: 'Bán buôn', pw: 'binh12345', createIfMissing: true }, { u: 'cuc', name: 'Lê Thị Cúc', dept: 'Bán buôn', pw: 'cuc123456', createIfMissing: true }] })).status, 200);
  assert.equal((await call('/api/admin/sales/import', lines.join('\n'), true)).status, 200);
  let st = (await call('/api/admin/sales')).j;
  assert.equal((await call('/api/admin/sales/staff', { key: st.staff[0].key, u: 'binh' })).status, 200);
  st = (await call('/api/admin/sales')).j;
  const own = (key) => st.customers.find((c) => c.code === key || c.key === key);
  assert.equal(st.customers.filter((c) => c.owner === 'binh').length, 3, 'trước khi dán danh sách: khách theo người lên đơn');

  // chưa chọn người thì không nhận
  assert.equal((await call('/api/admin/sales/stafflist/preview', listCuc, true)).status, 400);
  // xem trước: 2 khách, 1 mới chưa có, 1 đang do Bình giữ sẽ chuyển sang Cúc; số điện thoại che bớt
  let pv = (await call('/api/admin/sales/stafflist/preview?u=cuc', listCuc, true)).j;
  assert.equal(pv.n, 2); assert.equal(pv.fromOthers, 1, 'Hòa An đang do Bình giữ (theo đơn) sẽ chuyển sang Cúc'); assert.equal(pv.fromOthersSample[0].fromName, 'Trần Văn Bình');
  assert.match(pv.sample[0].phone, /^•+678$/);
  let r = (await call('/api/admin/sales/stafflist/import?u=cuc', listCuc, true));
  assert.equal(r.status, 200, r.t); assert.equal(r.j.saved.n, 2); assert.equal(r.j.saved.moved, 1);
  st = (await call('/api/admin/sales')).j;
  assert.equal(own('0321.001').owner, 'cuc', 'danh sách là gốc: Hòa An về Cúc dù Bình lên đơn');
  assert.equal(st.customers.filter((c) => c.name === 'Điện Máy Hòa An HY').length, 1, 'khách tạm từ đơn gộp vào mã');
  assert.equal(own('0321.009').owner, 'cuc'); assert.equal(own('0321.009').cls, 'Ko mua');
  assert.equal(st.listAt.cuc, today);
  // dán danh sách Bình (chỉ Minh Châu): Phú Gia (Bình giữ theo đơn, không có trong danh sách) bị bỏ giữ và không tự quay lại theo đơn cũ
  pv = (await call('/api/admin/sales/stafflist/preview?u=binh', listBinh, true)).j;
  assert.equal(pv.removed, 1, 'Phú Gia bỏ khỏi Bình'); assert.equal(pv.removedSample[0].name, 'Điện Máy Phú Gia HY');
  assert.equal((await call('/api/admin/sales/stafflist/import?u=binh', listBinh, true)).status, 200);
  st = (await call('/api/admin/sales')).j;
  assert.equal(own('0321.002').owner, 'binh');
  assert.equal(st.customers.find((c) => c.name === 'Điện Máy Phú Gia HY').owner, '', 'khách ngoài danh sách không quay lại theo đơn cũ');
  // dán lại số bán hàng (đơn cũ): không đổi người giữ
  assert.equal((await call('/api/admin/sales/import', lines.join('\n'), true)).status, 200);
  st = (await call('/api/admin/sales')).j;
  assert.equal(own('0321.001').owner, 'cuc');
  // sau ngày dán: Bình lên đơn mới cho Hòa An thì khách về Bình (có lịch sử)
  lines.splice(lines.length - 1, 0, row('', '', 'Đơn hàng: SO12/26-09999', '', '', '', '', 1, '', fmt(5000000), fmt(5000000) + '.00'), row('SO12/26-09999', vn(1), 'Điện Máy Hòa An HY', 'Trần Văn Bình', 'PL', 'Tủ lạnh Toshiba GR-RT234WE-PMV(52)', 'Chiếc', 1, fmt(5000000) + '.00', fmt(5000000), fmt(5000000) + '.00'));
  lines[lines.length - 1] = row('', '', 'Tổng cộng:', '', '', '', '', tq + 1, '', fmt(tn + 5000000), fmt(tn + 5000000) + '.00');
  assert.equal((await call('/api/admin/sales/import', lines.join('\n'), true)).status, 200);
  st = (await call('/api/admin/sales')).j;
  assert.equal(own('0321.001').owner, 'binh', 'đơn sau ngày dán của Bình: Hòa An về Bình');
  assert.ok(st.ownerLog.some((l) => l.key === '0321.001' && l.to === 'binh' && /Đảo tuyến/.test(l.why)));
  // dán lại danh sách Cúc: Hòa An về lại Cúc (danh sách mới hơn đơn)
  assert.equal((await call('/api/admin/sales/stafflist/import?u=cuc', listCuc, true)).status, 200);
  st = (await call('/api/admin/sales')).j;
  assert.equal(own('0321.001').owner, 'cuc');
  // không lưu CCCD, mã số thuế, email, nợ cố định ở đâu trên máy chủ
  const dump = (d) => fs.readdirSync(d, { withFileTypes: true }).map((e) => (e.isDirectory() ? dump(path.join(d, e.name)) : /\.(json|db|txt)$/.test(e.name) ? fs.readFileSync(path.join(d, e.name)).toString('latin1') : '')).join('\n');
  const all = dump(tmp);
  for (const s of ['001099012345', '0991234567', 'shop@vidu.vn', 'HỘ KINH DOANH THỬ']) assert.ok(!all.includes(Buffer.from(s).toString('latin1')), 'không lưu ' + s);

  // Cúc: Hòa An đến nhịp (10 ngày một lần), Sơn Hạnh "Ko mua" chưa lấy hàng vẫn được giao gọi, xếp sau; số điện thoại bấm gọi
  await as('cuc', 'cuc123456');
  const c = (await call('/api/calls')).j;
  assert.deepEqual(c.items.map((x) => x.name), ['Điện Máy Sơn Hạnh HY'], 'Hòa An vừa có đơn nên chưa gọi');
  const [son] = c.items;
  assert.match(son.reason, /^6 tháng nay chưa lấy hàng \(phân hàng: Ko mua\)\./);
  assert.deepEqual(son.contact, { phone: '0915838870', contact: 'Nguyễn Thị Hạnh', cphone: '0357487858', addr: 'Xóm 1, Văn Lâm', cls: 'Ko mua', group: 'HY1', code: '0321.009' });
  const hoaCard = (await call('/api/calls/customer?key=0321.001')).j;
  assert.equal(hoaCard.contact.phone, '0912345678'); assert.ok(hoaCard.times >= 4);
  // thẻ khách chưa có đơn: vẫn mở được, có địa chỉ và số
  const card = (await call('/api/calls/customer?key=0321.009')).j;
  assert.equal(card.times, 0); assert.equal(card.contact.phone, '0915838870');
  // Sơn Hạnh gọi rồi: 14 ngày sau mới giao lại
  assert.equal((await call('/api/calls/result', { id: '0321.009', result: 'chua_can', why: 'con_hang', note: 'Chị Hạnh bảo còn hàng, tháng sau gọi lại.' })).status, 200);
  // 0.51.0: Tổng quan > Giao việc: cả đội, mỗi người một dòng
  await as('dung', 'matkhau123');
  const tm = (await call('/api/admin/sales/team')).j;
  assert.equal(tm.day, today); assert.ok(tm.days.includes(today));
  const rc = tm.rows.find((x) => x.u === 'cuc');
  assert.equal(rc.total, 1); assert.equal(rc.called, 1); assert.equal(rc.pct, 100); assert.equal(rc.chua_can, 1); assert.ok(rc.first > 0 && rc.last >= rc.first);
  const rb = tm.rows.find((x) => x.u === 'binh');
  assert.equal(rb.built, false); assert.equal(rb.owned, 1);
  assert.equal(tm.team.called, 1); assert.equal(tm.team.people, 2); assert.equal(tm.team.opened, 1);
  assert.equal((await call('/api/admin/sales/team?day=' + iso(-3))).j.rows.find((x) => x.u === 'cuc').built, false);
  who = 'cuc'; assert.equal((await call('/api/admin/sales/team')).status, 403, 'nhân viên không xem được');
  console.log('✓ 0.50.0: danh sách khách theo nhân viên (26 cột, có hoặc không tiêu đề), danh sách là gốc, dán lại thay danh sách cũ, đơn cũ không kéo khách về, khách chưa lấy hàng vẫn được giao gọi, số điện thoại bấm gọi, không lưu CCCD/MST/email');
} finally { srv.kill(); }
