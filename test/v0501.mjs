// 0.50.1: bảng dán lệch cột (thiếu cột Nhóm/Phân hàng/Tỉnh…) không được đọc bừa; cột NVKD chỉ nhận tên người;
// nút Hoàn tác đưa lần dán gần nhất của một người về như trước (kể cả lần dán làm bằng bản 0.50.0, chưa có ảnh chụp).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Sales, parseStaffList, parseSalesPaste, looseName, personLike } from '../lib/sales.mjs';

const T = '\t';
const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const iso = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
const vn = (n) => { const d = iso(n); return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4); };
const fmt = (n) => n.toLocaleString('de-DE');
const kh = (name, code, cls, nv, phone) => [name, code, 'HY1', cls, 'Tỉnh Hưng Yên', 'Huyện Văn Lâm', 'Xóm 1, Văn Lâm', 'Xóm 1, Xã Văn Lâm', nv, '0991234567', 'shop@vidu.vn', phone, 'Nguyễn Văn An', '0987654321', '1', '001099012345', '01/01/80', '', '', 'HỘ KD', '70.000.000.00', 'Tỉnh Hưng Yên', '25/12/26', '20/06/24', '7163602', 'Đang liên lạc'];
// bảng lệch: bỏ 3 cột Phân hàng, Tỉnh, Huyện (như lần dán của Phương Anh) → cột 8 là điện thoại
const shifted = (r) => [r[0], r[1], 'HN', ...r.slice(6)].join(T);

assert.ok(personLike('Nguyễn Thị Phương Anh') && !personLike('039.729.1911') && !personLike('Kt.trandinh@gmail.com') && !personLike('02422131962'));
const good = [kh('Điện Máy Hòa An HY', '0321.001', 'Loại 2', 'Lê Thị Cúc', '0912.345.678'), kh('Điện Máy Sơn Hạnh HY', '0321.009', 'Ko mua', 'Lê Thị Cúc', '0915838870')];
// bảng không tiêu đề mà lệch cột: báo lỗi, không đọc
const bad = Array.from({ length: 6 }, (_, i) => shifted(kh(`Điện Máy Số ${i} HN`, `0400.${100 + i}`, 'Loại 3', 'Nguyễn Thị Phương Anh', `09${i}1234567`)));
assert.throws(() => parseStaffList(bad.join('\n')), /cột khác mẫu/);
// cùng bảng lệch nhưng có dòng tiêu đề của chính bảng đó: đọc theo tên cột, ra đúng
const hdrFull = 'Tên\tMã\tNhóm mẹ\tPhân hàng khách hàng\tTỉnh\tHuyện\tĐịa chỉ\tĐịa chỉ trên hóa đơn\tNVKD\tMã số thuế\tEmail\tĐiện thoại\tĐối tác\tĐiện thoại đối tác'.split(T);
const hdrShift = [hdrFull[0], hdrFull[1], hdrFull[2], ...hdrFull.slice(6)].join(T);
let p = parseStaffList([hdrShift, ...bad].join('\n'));
assert.equal(p.header, true); assert.deepEqual(p.staffNames, ['Nguyễn Thị Phương Anh']); assert.equal(p.list[0].phone, '0901234567'); assert.equal(p.list[0].cls, '');
assert.ok(!JSON.stringify(p).includes('0991234567'), 'không giữ mã số thuế');
// 0.50.2: bảng Bravo xếp cột khác thứ tự (Tên, Mã, Nhóm mẹ, Địa chỉ, MST, Email, Điện thoại, Đối tác, ĐT đối tác, …, Vùng, Phân hàng, Tỉnh, Huyện, NVKD, …), không tiêu đề: tự nhận cột
const bravo = (name, code, cls, nv, phone, contact) => [name, code, 'HN', 'Số 1 Ngõ 2 phố Thử, Quận Thử', '0199990001', 'shop@vidu.vn', phone, contact, '', '1', '001099012345', '', '', '', 'CÔNG TY TNHH THỬ', '', '7000001', 'Thành phố Hà Nội', cls, 'Hà Nội', 'Quận Thử', nv, '10/11/25', '20/06/24', '', 'Số 9 ngõ 21, Quận Thử'].join(T);
const bravoRows = [bravo('Điện Máy Thử Một HN', '0499.001', 'Loại 2', 'Nguyễn Thị Phương Anh', '0912000001', 'TRẦN VĂN THỬ'), bravo('Khách Lẻ Phương Anh bán', '0499.002', 'Loại 2', 'Nguyễn Thị Phương Anh', '', ''), bravo('Điện Máy Thử Hai HN', '0499.003', '', 'Nguyễn Thị Phương Anh', '0912000003', 'LÊ THỊ THỬ'), bravo('Điện Máy Thử Ba HN', '0499.004', 'Bán buôn', 'Nguyễn Thị Phương Anh', '0912000004', 'PHẠM VĂN THỬ')];
for (const known of [['Nguyễn Thị Phương Anh'], []]) {
  p = parseStaffList(bravoRows.join('\n'), { knownStaff: known });
  assert.equal(p.guessed, true); assert.equal(p.list.length, 3); assert.equal(p.retail, 1);
  assert.deepEqual(p.staffNames, ['Nguyễn Thị Phương Anh']);
  assert.deepEqual(p.list[0], { code: '0499.001', name: 'Điện Máy Thử Một HN', group: 'HN', cls: 'Loại 2', prov: 'Hà Nội', dist: 'Quận Thử', addr: 'Số 1 Ngõ 2 phố Thử, Quận Thử', staff: 'Nguyễn Thị Phương Anh', phone: '0912000001', contact: 'TRẦN VĂN THỬ', cphone: '', area: 'HN' });
  assert.equal(p.list[2].cls, 'Bán buôn');
  assert.ok(!/0199990001|001099012345|shop@vidu/.test(JSON.stringify(p)), 'không giữ MST, CCCD, email');
}
// cột NVKD lẫn số điện thoại: bỏ qua, có cảnh báo
p = parseStaffList([hdrFull.join(T), kh('A HY', '0321.010', 'Loại 1', '0971234567', '0912000111').join(T), ...good.map((r) => r.join(T))].join('\n'));
assert.deepEqual(p.staffNames, ['Lê Thị Cúc']); assert.ok(p.warnings.some((w) => /không phải tên người/.test(w)));

// Hoàn tác
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v0501-'));
const s = new Sales(dir);
const lines = []; let seq = 1, tq = 0, tn = 0;
const row = (...c) => c.join(T) + T + T + T;
const order = (d, cust, staff) => { const so = `SO12/26-${String(seq++).padStart(5, '0')}`; tq += 1; tn += 5000000; lines.push(row('', '', `Đơn hàng: ${so}`, '', '', '', '', 1, '', fmt(5000000), fmt(5000000) + '.00')); lines.push(row(so, d, cust, staff, 'PL', 'Tủ lạnh Toshiba GR-RT234WE-PMV(52)', 'Chiếc', 1, fmt(5000000) + '.00', fmt(5000000), fmt(5000000) + '.00')); };
for (const n of [30, 20]) { order(vn(-n), 'Điện Máy Số 0 HN', 'Nguyễn Thị Phương Anh'); order(vn(-n), 'Điện Máy Hòa An HY', 'Lê Thị Cúc'); }
lines.push(row('', '', 'Tổng cộng:', '', '', '', '', tq, '', fmt(tn), fmt(tn) + '.00'));
s.ingest(parseSalesPaste(lines.join('\n')), { by: 'dung' });
const st0 = s.customers();
const k0 = st0.find((c) => c.name === 'Điện Máy Số 0 HN').key;
let c = s.config(); c.staff[looseName('Nguyễn Thị Phương Anh')] = { name: 'Nguyễn Thị Phương Anh', u: 'panh' }; c.staff[looseName('Lê Thị Cúc')] = { name: 'Lê Thị Cúc', u: 'cuc' }; s.syncOwners(c); s.saveConfig(c);
assert.equal(s.config().owners[k0]?.u, 'panh');
// Cúc dán đúng trước
s.importStaffList(parseStaffList(good.map((r) => r.join(T)).join('\n')), 'cuc', { by: 'dung', today });
const before = JSON.stringify({ cat: s.catalog().list, owners: s.config().owners, staff: s.config().staff });
// lần dán mới (có ảnh chụp) rồi hoàn tác: về y như cũ
s.importStaffList(parseStaffList([hdrShift, ...bad].join('\n')), 'panh', { by: 'dung', today });
assert.equal(Object.values(s.config().owners).filter((o) => o.u === 'panh').length, 6);
let r = s.undoStaffList('panh', { by: 'dung' });
assert.equal(r.legacy, false);
const after = s.config();
assert.deepEqual(after.owners, JSON.parse(before).owners);
assert.deepEqual(after.staff, JSON.parse(before).staff);
assert.equal(Object.values(s.catalog().list).filter((x) => x.src === 'nv').length, 2, 'danh sách Cúc vẫn giữ');
assert.ok(s.config().staffLists[0].undone);
assert.throws(() => s.undoStaffList('panh'), /Không có lần dán/);

// lần dán kiểu 0.50.0 (đọc lệch, không ảnh chụp): dựng lại từ dấu vết
const junk = bad.map((line) => { const a = line.split(T); return { code: a[1], name: a[0], group: a[2], cls: a[3], prov: a[4], dist: a[5], addr: a[6], staff: a[8], phone: '', contact: a[12], cphone: a[13], area: 'HN' }; });
s.importStaffList({ list: junk, staffNames: [], classes: [], warnings: [] }, 'panh', { by: 'dung', today });
c = s.config(); for (const x of junk) c.staff[looseName(x.staff)] = { name: x.staff, u: 'panh' }; delete c.undo.panh; s.saveConfig(c);
assert.equal(Object.values(s.config().staff).filter((x) => x.u === 'panh').length, 7);
r = s.undoStaffList('panh', { by: 'dung' });
assert.equal(r.legacy, true);
c = s.config();
assert.deepEqual(Object.values(c.staff).filter((x) => x.u === 'panh').map((x) => x.name), ['Nguyễn Thị Phương Anh'], 'bỏ hết tên rác');
assert.equal(c.owners['0400.100']?.u, 'panh', 'khách có đơn của Phương Anh vẫn về Phương Anh theo đơn');
assert.equal(c.owners['0321.001']?.u, 'cuc'); assert.equal(c.owners['0321.009']?.u, 'cuc');
assert.equal(c.listAt.panh, undefined); assert.equal(c.listAt.cuc, today);
const x = s.catalog().list['0400.101'];
assert.ok(x && !x.cls && !x.group && !x.contact && !x.nv && x.src === 'list', 'bỏ các cột đọc lệch');
assert.ok(!JSON.stringify(s.catalog().list).includes('0991234567'), 'không còn mã số thuế bị đọc vào địa chỉ');
assert.equal(Object.values(c.owners).filter((o) => o.u === 'panh').length, 1);
fs.rmSync(dir, { recursive: true, force: true });
console.log('v0501 ok');
