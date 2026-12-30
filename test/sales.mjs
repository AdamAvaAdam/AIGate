// Số bán hàng dán tay (0.45.0): đọc báo cáo bán hàng Warehouse, bỏ ghi chú đầu đơn và đơn chuyển kho,
// so với dòng Tổng cộng, dán lại một ngày thì thay cả ngày, nối tên nhân viên với tài khoản, gợi ý người giữ khách.
// Dữ liệu mẫu ở đây là tên bịa, đúng khuôn báo cáo thật (không đưa số CCCD, số điện thoại thật vào kho mã).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { parseSalesPaste, parseVnNum, parseVnDate, splitProduct, cleanCustomer, productKey, Sales } from '../lib/sales.mjs';

const T = '\t';
const row = (...c) => c.join(T) + T + T + T;
const day = (d, q, g, n) => row('', '', `Ngày: ${d}`, '', '', '', '', q, '', g, n);
const head = (so, q, g, n, note = '') => row('', '', `Đơn hàng: ${so}${note ? ' - ' + note : ''}`, '', '', '', '', q, '', g, n);
const line = (so, d, cust, staff, wh, item, unit, q, price, g, n) => row(so, d, cust, staff, wh, item, unit, q, price, g, n);
const foot = (q, g, n) => row('', '', 'Tổng cộng:', '', '', '', '', q, '', g, n);

const paste = [
  day('29/12/26', 17, '41.660.000', '38.900.000.00'),
  head('SO12/26-00001', 1, '5.630.000', '5.250.000.00'),
  line('SO12/26-00001', '29/12/26', 'Điện Máy Hòa An HN', 'Trần Văn Bình', 'PL', 'Máy giặt Panasonic NA - F90S10BRV', 'Chiếc', 1, '5.250.000.00', '5.630.000', '5.250.000.00'),
  head('SO12/26-00002', 4, '23.500.000', '21.930.000.00', 'Xuất Vat CCCD 000000000001 Nguyễn Văn Mẫu ĐT 0900.000.001'),
  line('SO12/26-00002', '29/12/26', 'Điện Máy Bắc Sơn HY>>>>> gọi khách trước 0900000002', 'Lê Thị Cúc', 'BD', 'Tủ Lạnh Hitachi R-WB640PGV1 ( GMG)', 'Chiếc', 1, '21.930.000.00', '23.500.000', '21.930.000.00'),
  line('SO12/26-00002', '29/12/26', 'Điện Máy Bắc Sơn HY>>>>> gọi khách trước 0900000002', 'Lê Thị Cúc', 'BD', 'Nồi cơm điện cao tần Sharp KS-IH151V-RG', 'Chiếc', 3, '', '', ''),
  head('SO12/26-00003', 2, '12.530.000', '11.720.000.00'),
  line('SO12/26-00003', '29/12/26', 'Kỹ Sư Điện Máy Mẫu', 'Trần Văn Bình', 'PL', 'Dàn lạnh điều hòa Daikin FTKB35ZVMV/RKB35ZVMV', 'Chiếc', 1, '11.720.000.00', '12.530.000', '11.720.000.00'),
  line('SO12/26-00003', '29/12/26', 'Kỹ Sư Điện Máy Mẫu', 'Trần Văn Bình', 'PL', 'Dàn nóng điều hòa Daikin FTKB35ZVMV/RKB35ZVMV', 'Chiếc', 1, '', '', ''),
  head('SO12/26-00004', 10, '', '', 'CD>>>PL'),
  line('SO12/26-00004', '29/12/26', 'Công ty TNHH TM Việt Tuấn (Kho Bồ Đề)', 'Nguyễn Thị Kho', 'CD', 'Máy giặt Toshiba AW-DM1100JV(MK)', 'Chiếc', 10, '', '', ''),
  foot(17, '41.660.000', '38.900.000.00'),
].join('\n');

// --- số, ngày, tên hàng, tên khách ---
{
  assert.equal(parseVnNum('3.211.670.000.00'), 3211670000);
  assert.equal(parseVnNum('5.630.000'), 5630000);
  assert.equal(parseVnNum('5,250,000.00'), 5250000);
  assert.equal(parseVnNum('569'), 569);
  assert.equal(parseVnNum(''), null);
  assert.equal(parseVnDate('29/12/26'), '2026-12-29');
  assert.equal(parseVnDate('1/10/2026'), '2026-10-01');
  assert.equal(parseVnDate('32/12/26'), null);
  assert.deepEqual(splitProduct('Máy giặt Panasonic NA - F90S10BRV'), { cat: 'Máy giặt', brand: 'Panasonic', model: 'NA-F90S10BRV' });
  assert.equal(splitProduct('Máy giặt Electrolux EWF1143R7SC`').model, 'EWF1143R7SC');
  assert.equal(productKey('Máy giặt Panasonic NA - F10S10BRV'), productKey('Máy giặt Panasonic NA-F10S10BRV'));
  assert.equal(cleanCustomer('CÔNG TY TNHH THƯƠNG MẠI HỢP DUYÊN>>>>> gọi khách trước trả hàng kho nào'), 'CÔNG TY TNHH THƯƠNG MẠI HỢP DUYÊN');
  console.log('✓ đọc số kiểu 3.211.670.000.00, ngày dd/mm/yy, tách hãng và mã, bỏ ghi chú sau >>>');
}

// --- đọc cả báo cáo ---
const parsed = parseSalesPaste(paste);
{
  assert.equal(parsed.orders.length, 4);
  assert.deepEqual(parsed.dates, ['2026-12-29']);
  assert.equal(parsed.sum.qty, 17, 'tính cả đơn chuyển kho như dòng Tổng cộng');
  assert.equal(parsed.sum.net, 38900000);
  assert.equal(parsed.check.ok, true, JSON.stringify(parsed.check));
  assert.equal(parsed.transfers.orders, 1);
  assert.equal(parsed.transfers.qty, 10);
  assert.deepEqual(parsed.staffNames, ['Lê Thị Cúc', 'Trần Văn Bình'], 'không có người lên đơn chuyển kho');
  assert.equal(parsed.customers, 3);
  const o2 = parsed.orders.find((o) => o.so === 'SO12/26-00002');
  assert.equal(o2.cust, 'Điện Máy Bắc Sơn HY');
  assert.equal(o2.lines[1].free, true, 'hàng tặng không giá');
  const o3 = parsed.orders.find((o) => o.so === 'SO12/26-00003');
  assert.equal(o3.lines[1].outdoor, true, 'dàn nóng đi kèm dàn lạnh');
  assert.equal(o3.lines[1].free, false);
  const all = JSON.stringify(parsed);
  assert.ok(!all.includes('000000000001') && !all.includes('0900') && !all.includes('Nguyễn Văn Mẫu'), 'không giữ CCCD, số điện thoại, tên trong ghi chú');
  assert.equal(parsed.warnings.length, 0, parsed.warnings.join('; '));
  console.log('✓ đọc báo cáo: 4 đơn, khớp Tổng cộng, bỏ ghi chú đầu đơn, nhận hàng tặng, dàn nóng, chuyển kho');
}

// --- chép thiếu, lệch số ---
{
  const cut = paste.split('\n').slice(0, -3).join('\n');
  const p = parseSalesPaste(cut);
  assert.ok(p.warnings.some((w) => /Tổng cộng/.test(w)), 'báo khi thiếu dòng Tổng cộng');
  assert.equal(p.check.ok, false, 'so với tổng ngày thì lệch');
  const noTab = parseSalesPaste(paste.replace(/\t/g, '   '));
  assert.ok(noTab.warnings.some((w) => /tab/.test(w)));
  assert.equal(noTab.orders.length, 0);
  console.log('✓ báo khi chép thiếu cuối báo cáo hoặc mất cột');
}

// --- lưu, dán lại thay cả ngày, nối tên nhân viên, gợi ý người giữ khách ---
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-sales-'));
  const s = new Sales(dir);
  const r1 = s.ingest(parsed, { by: 'dung' });
  assert.equal(r1.orders, 3, 'không lưu đơn chuyển kho');
  assert.equal(r1.replaced, 0);
  assert.equal(s.orders().length, 3);
  // dán lại ngày 29 chỉ còn 2 đơn (một đơn đã hủy): thay cả ngày
  const again = parseSalesPaste(paste.split('\n').filter((l) => !l.includes('00003')).join('\n'));
  assert.deepEqual(s.impact(again), { replaced: 3, days: 1 });
  const r2 = s.ingest(again, { by: 'dung' });
  assert.equal(r2.replaced, 3);
  assert.equal(s.orders().length, 2, 'đơn hủy không còn sau khi dán lại');
  // ngày khác giữ nguyên
  const other = parseSalesPaste(paste.replace(/29\/12\/26/g, '30/12/26').replace(/SO12\/26-0000/g, 'SO12/26-1000'));
  s.ingest(other);
  assert.equal(s.orders().length, 5);
  assert.equal(s.orders('2026-12-30').length, 3);
  const raw = fs.readFileSync(path.join(dir, 'orders-2026-12.json'), 'utf8');
  assert.ok(!raw.includes('0900') && !raw.includes('CCCD'), 'tệp lưu không có ghi chú');
  // nhân viên
  const cfg = s.config();
  assert.deepEqual(Object.values(cfg.staff).map((x) => x.name).sort(), ['Lê Thị Cúc', 'Trần Văn Bình']);
  s.setStaff('tran van binh', 'binh');
  assert.throws(() => s.setStaff('khong co', 'x'), /Không có/);
  const cs = s.customers();
  const hoaAn = cs.find((x) => x.name === 'Điện Máy Hòa An HN');
  assert.equal(hoaAn.suggest, 'binh', 'gợi ý người lên đơn gần nhất');
  assert.equal(hoaAn.owner, '', 'chưa tự gán');
  s.setOwner([hoaAn.key], 'binh', 'dung');
  assert.equal(s.customers().find((x) => x.key === hoaAn.key).owner, 'binh');
  assert.equal(s.config().pastes.length, 3);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('✓ lưu theo tháng, dán lại thay cả ngày, nối nhân viên, gợi ý chứ không tự gán người giữ khách');
}
