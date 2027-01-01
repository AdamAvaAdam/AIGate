// Số bán hàng dán tay từ báo cáo bán hàng của Warehouse (0.45.0).
// Izi chặn API Warehouse từ 30/12/2026, nên quản trị chép bảng "Báo cáo bán hàng" trên Warehouse rồi dán vào Quản trị.
// Báo cáo có dạng (cột cách nhau bằng tab):
//   \t\tNgày: 29/12/26 ... <số lượng> <tiền trước CK> <tiền sau CK>        ← dòng tổng ngày
//   \t\tĐơn hàng: SO12/26-14123[ - ghi chú] ... <số lượng> <tiền> <tiền>    ← đầu đơn (ghi chú có thể có CCCD, số điện thoại: không lưu)
//   SO12/26-14123  29/12/26  <khách>  <nhân viên>  <kho>  <hàng>  <ĐVT>  <SL>  <đơn giá>  <thành tiền>  <sau CK>
//   \t\tTổng cộng: ... <số lượng> <tiền> <tiền>
// Không có mã khách, mã nhân viên: AIGate nhận theo tên. Dán lại một ngày thì thay cả ngày đó.
// Dữ liệu: DATA_DIR/sales/orders-YYYY-MM.json và DATA_DIR/sales/config.json — chỉ nằm trên máy chủ (có trong sao lưu).
import { FileSalesStore } from './gvstore.mjs';

export const looseName = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const clean = (s, n = 200) => String(s ?? '').normalize('NFC').replace(/[\u0000-\u0008\u000b-\u001f\u007f`]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

const SO_RE = /^[A-Z]{1,5}\d{1,2}\/\d{2}-\d{1,8}$/i;
const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/;
export const MAX_PASTE = 12 * 1024 * 1024;
export const MAX_LINES = 120000;

// "3.211.670.000.00" → 3211670000; "5.630.000" → 5630000; "5,250,000.00" → 5250000; "" → null
export function parseVnNum(v) {
  const s = String(v ?? '').replace(/[\s₫đ]/g, '');
  if (!s) return null;
  let m;
  if ((m = /^(-?)(\d{1,3}(?:\.\d{3})*)(?:\.(\d{1,2}))?$/.exec(s))) return +(m[1] + m[2].replace(/\./g, '')) + (m[3] ? +('0.' + m[3]) * (m[1] ? -1 : 1) : 0);
  if (/^-?\d{1,3}(?:,\d{3})*(?:\.\d+)?$/.test(s)) return parseFloat(s.replace(/,/g, ''));
  if (/^-?\d{1,3}(?:\.\d{3})*,\d+$/.test(s)) return parseFloat(s.replace(/\./g, '').replace(',', '.'));
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return parseFloat(s);
  return null;
}
const money = (v) => { const n = parseVnNum(v); return n == null ? null : Math.round(n); };

export function parseVnDate(s) {
  const m = DATE_RE.exec(String(s ?? '').trim());
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  const mo = +m[2], d = +m[1];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export const vnDate = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '');

const BRANDS = ['Panasonic', 'Toshiba', 'Sharp', 'Electrolux', 'Hitachi', 'Daikin', 'Aufit', 'Midea', 'LG', 'Samsung', 'Casper', 'Funiki', 'Aqua', 'Beko', 'Sanaky', 'Kangaroo', 'Sunhouse', 'Mitsubishi', 'Gree', 'Nagakawa', 'Comfee', 'Philips', 'Bosch', 'Hafele', 'Karofi', 'Alaska', 'Darling', 'Sony', 'TCL', 'Coex', 'Hisense', 'Whirlpool', 'Inverter'];
const BRAND_RE = new RegExp(`(^|\\s)(${BRANDS.join('|')})(?=\\s|$)`, 'i');

// "Máy giặt Panasonic NA - F90S10BRV" → { cat: 'Máy giặt', brand: 'Panasonic', model: 'NA-F90S10BRV' }
export function splitProduct(name) {
  const n = clean(name, 200);
  const m = BRAND_RE.exec(n);
  if (!m) return { cat: '', brand: '', model: n };
  const at = m.index + m[1].length;
  const brand = BRANDS.find((b) => b.toLowerCase() === m[2].toLowerCase()) || m[2];
  const model = n.slice(at + m[2].length).replace(/\s*-\s*/g, '-').replace(/^[-\s]+/, '').trim();
  return { cat: n.slice(0, at).trim(), brand, model };
}
// Khóa so khớp mặt hàng: bỏ dấu, bỏ cách, để "NA - F10S10BRV" và "NA-F10S10BRV" là một
export const productKey = (name) => looseName(name).replace(/ /g, '');

// Tên khách trong báo cáo có thể kèm ghi chú: "CÔNG TY ... HỢP DUYÊN>>>>> gọi khách trước ..."; bỏ ghi chú và số điện thoại, CCCD lỡ dính vào.
export function cleanCustomer(s) {
  return clean(String(s ?? '').split(/>{2,}/)[0].replace(/(\+?84|\b0)\d(?:[\d. ]{7,12})\d\b/g, '').replace(/\b\d{9,12}\b/g, ''), 160).replace(/[\s,.;:-]+$/, '');
}
export const customerKey = (s) => looseName(cleanCustomer(s));
const isTransfer = (custKey) => /\bviet tuan\b/.test(custKey) && /\bkho\b/.test(custKey);
export const isRetail = (custKey) => /^khach le\b/.test(custKey);

function headerNums(cells, from) {
  const nums = cells.slice(from + 1).filter((x) => x !== '').map(money).filter((x) => x != null);
  // [số lượng, tiền trước CK, tiền sau CK] — đơn chuyển kho chỉ có số lượng
  return { qty: nums[0] ?? null, gross: nums[1] ?? null, net: nums[2] ?? null };
}

// Đọc cả khối dán. Không ném lỗi vì dòng lạ: dòng không nhận ra thì đếm vào `ignored`.
export function parseSalesPaste(text) {
  const src = String(text ?? '');
  if (src.length > MAX_PASTE) throw Object.assign(Error('Khối dán quá lớn, chia ra dán từng tháng'), { code: 413 });
  const lines = src.split(/\r?\n/);
  if (lines.length > MAX_LINES) throw Object.assign(Error(`Khối dán quá ${MAX_LINES.toLocaleString('vi-VN')} dòng, chia ra dán từng tháng`), { code: 413 });
  const warnings = [];
  const orders = new Map(); // mã đơn → đơn
  const heads = new Map(); // mã đơn → số ở dòng đầu đơn
  const dayTotals = [];
  let footer = null, ignored = 0, detail = 0, noteStripped = 0, noTabs = !src.includes('\t');
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const cells = raw.split('\t').map((x) => x.trim());
    const first = cells.findIndex((x) => x !== '');
    const lead = cells[first] || '';
    if (/^ngày\s*:/i.test(lead)) {
      const d = parseVnDate(lead.replace(/^ngày\s*:\s*/i, ''));
      if (d) dayTotals.push({ date: d, ...headerNums(cells, first) });
      continue;
    }
    if (/^đơn hàng\s*:/i.test(lead)) {
      const rest = lead.replace(/^đơn hàng\s*:\s*/i, '');
      const so = rest.split(/\s+-\s+|\s/)[0].toUpperCase();
      if (rest.length > so.length) noteStripped++;
      if (SO_RE.test(so)) heads.set(so, headerNums(cells, first));
      continue;
    }
    if (/^tổng cộng/i.test(lead)) { footer = headerNums(cells, first); continue; }
    if (first !== 0 || !SO_RE.test(cells[0]) || !parseVnDate(cells[1])) { ignored++; continue; }
    detail++;
    const so = cells[0].toUpperCase();
    const date = parseVnDate(cells[1]);
    const custRaw = cells[2] || '';
    const cust = cleanCustomer(custRaw);
    const cKey = looseName(cust);
    const staff = clean(cells[3], 80);
    const name = clean(cells[5], 200);
    const qty = parseVnNum(cells[7]) ?? 0;
    const price = money(cells[8]);
    const gross = money(cells[9]);
    const net = money(cells[10]);
    const outdoor = /^dan nong\b/.test(looseName(name));
    const free = !outdoor && !price && !net;
    let o = orders.get(so);
    if (!o) {
      o = { so, date, cust, cKey, staff, sKey: looseName(staff), wh: clean(cells[4], 12).toUpperCase(), transfer: isTransfer(cKey), retail: isRetail(cKey), lines: [], qty: 0, gross: 0, net: 0 };
      orders.set(so, o);
    } else if (o.date !== date || o.cKey !== cKey) warnings.push(`Đơn ${so} có dòng khác ngày hoặc khác khách, em giữ theo dòng đầu`);
    const pr = splitProduct(name);
    o.lines.push({ name, pKey: productKey(name), ...pr, unit: clean(cells[6], 20), qty, price: price ?? 0, gross: gross ?? 0, net: net ?? 0, free, outdoor });
    o.qty += qty; o.gross += gross ?? 0; o.net += net ?? 0;
  }
  const list = [...orders.values()];
  for (const o of list) {
    const h = heads.get(o.so);
    if (!h) continue;
    if (h.qty != null && h.qty !== o.qty) warnings.push(`Đơn ${o.so}: đầu đơn ghi ${h.qty} máy, các dòng cộng được ${o.qty}`);
    if (h.net != null && h.net !== o.net) warnings.push(`Đơn ${o.so}: đầu đơn ghi ${h.net.toLocaleString('vi-VN')}đ, các dòng cộng được ${o.net.toLocaleString('vi-VN')}đ`);
  }
  const sum = list.reduce((a, o) => ({ qty: a.qty + o.qty, gross: a.gross + o.gross, net: a.net + o.net }), { qty: 0, gross: 0, net: 0 });
  // So với dòng Tổng cộng; không có thì so với tổng các ngày
  const ref = footer || (dayTotals.length ? dayTotals.reduce((a, d) => ({ qty: a.qty + (d.qty || 0), gross: a.gross + (d.gross || 0), net: a.net + (d.net || 0) }), { qty: 0, gross: 0, net: 0 }) : null);
  const check = { against: footer ? 'Tổng cộng' : dayTotals.length ? 'tổng các ngày' : '', ok: true, diffs: [] };
  if (ref) for (const k of ['qty', 'net']) if (ref[k] != null && Math.abs(ref[k] - sum[k]) > (k === 'net' ? 1 : 0)) { check.ok = false; check.diffs.push({ k, report: ref[k], parsed: sum[k] }); }
  if (!footer && list.length) warnings.push('Không thấy dòng Tổng cộng ở cuối, có thể chép thiếu phần cuối báo cáo');
  if (noTabs && src.trim()) warnings.push('Không thấy cột (dấu tab). Anh chép thẳng từ bảng trên Warehouse, đừng qua Word');
  if (ignored && detail) warnings.push(`${ignored} dòng không nhận ra, em bỏ qua`);
  const transfers = list.filter((o) => o.transfer);
  const dates = [...new Set(list.map((o) => o.date))].sort();
  return {
    orders: list, dates, dayTotals, footer, sum, check, warnings: [...new Set(warnings)].slice(0, 40),
    transfers: { orders: transfers.length, qty: transfers.reduce((a, o) => a + o.qty, 0) },
    staffNames: [...new Map(list.filter((o) => !o.transfer && o.staff).map((o) => [o.sKey, o.staff])).values()].sort((a, b) => a.localeCompare(b, 'vi')),
    customers: new Set(list.filter((o) => !o.transfer).map((o) => o.cKey)).size,
    detail, ignored, noteStripped,
  };
}

// So tên khách giữa danh sách khách và báo cáo bán hàng: bỏ chữ chung chung đầu tên,
// để "Điện Lạnh TH Thịnh Phát HN" và "Điện Lạnh Thịnh Phát HN" là một nhà.
const GENERIC = /^(dien may|dien lanh|dien tu|dien tu dien lanh|cua hang|cua hang tong hop|ch|cong ty|cty|cong ty tnhh|tnhh|tm|thuong mai|tt|trung tam|trung tam dien may|sieu thi|sieu thi dien may|dai ly|dl|th|tong hop|kim khi|kim khi tong hop)\s+/;
export const nameCore = (s) => { let t = looseName(cleanCustomer(s)), prev; do { prev = t; t = t.replace(GENERIC, ''); } while (t !== prev); return t; };
// Lõi tên bỏ cả tỉnh cuối tên, phần trong ngoặc, chữ loại hình công ty: "Công TY CP Điện Máy DTL Đại Dương HN" ≈ "Công Ty Cổ Phần Điện Máy DTL Đại Dương"
const FIRM = /\b(cong ty|cty|co phan|cp|tnhh|tm|thuong mai|dv|dich vu|dau tu|xnk|va|mtv|dien may|dien lanh|dien tu)\b/g;
export const nameBare = (s) => { const n = cleanCustomer(s).replace(/\([^)]*\)/g, ' ').replace(/\s([A-ZĐ]{2,4}\d?)\s*$/, ''); return nameCore(n).replace(FIRM, ' ').replace(/\s+/g, ' ').trim(); };
// Tỉnh viết tắt ở cuối tên khách: "Điện Máy Bình Đạt LS" → "LS"
export const areaOf = (name) => /\s([A-ZĐ]{2,4}\d?)\s*$/.exec(String(name || '').normalize('NFC').trim())?.[1] || '';

// Danh sách khách dán từ Warehouse: Mã điểm | Tên điểm | Địa chỉ | Kinh độ | Vĩ độ (dòng tiêu đề có thể có hoặc không)
export function parseCustomerList(text) {
  const src = String(text ?? '');
  if (src.length > MAX_PASTE) throw Object.assign(Error('Danh sách quá lớn'), { code: 413 });
  const rows = src.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split('\t').map((x) => x.trim()));
  const warnings = [];
  let col = { code: 0, name: 1, addr: 2, lng: 3, lat: 4, staff: -1 };
  const h = rows[0]?.map(looseName) || [];
  const find = (...ws) => h.findIndex((x) => ws.some((w) => x === w || x.startsWith(w)));
  if (h.some((x) => /^(ma|ten)\b/.test(x))) {
    col = { code: find('ma diem', 'ma khach', 'ma kh', 'ma'), name: find('ten diem', 'ten khach', 'ten kh', 'ten'), addr: find('dia chi'), lng: find('kinh do', 'lng', 'long'), lat: find('vi do', 'lat'), staff: find('nhan vien', 'sale', 'nv') };
    rows.shift();
    if (col.code < 0 || col.name < 0) throw Error('Không thấy cột Mã điểm và Tên điểm');
  }
  if (rows.length && rows[0].length < 2) warnings.push('Không thấy cột (dấu tab). Anh chép thẳng từ bảng trên Warehouse');
  const seen = new Map(), list = [], dup = [];
  for (const r of rows) {
    const code = clean(r[col.code], 40), name = cleanCustomer(r[col.name]);
    if (!code || !name) continue;
    const num = (i) => { if (i < 0) return null; const v = parseFloat(String(r[i] || '').replace(',', '.')); return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null; };
    let lng = num(col.lng), lat = num(col.lat);
    if (lng != null && lat != null && lng < 30 && lat > 90) [lng, lat] = [lat, lng]; // đảo cột
    if (lat != null && (lat < 8 || lat > 24 || lng < 102 || lng > 110)) { lat = null; lng = null; }
    const x = { code, name, addr: col.addr >= 0 ? clean(r[col.addr], 200) : '', lng, lat, area: areaOf(name), staff: col.staff >= 0 ? clean(r[col.staff], 80) : '' };
    if (seen.has(code)) { dup.push(code); list[seen.get(code)] = x; continue; }
    seen.set(code, list.length); list.push(x);
  }
  if (dup.length) warnings.push(`${dup.length} mã khách bị lặp (vd ${[...new Set(dup)].slice(0, 3).join(', ')}), em lấy dòng sau cùng`);
  const noGeo = list.filter((x) => x.lat == null).length;
  if (noGeo) warnings.push(`${noGeo} khách không có tọa độ hợp lệ`);
  return { list, dup: [...new Set(dup)], warnings };
}

// Danh sách khách của một nhân viên (0.50.0), chép từ bảng khách hàng Warehouse, có hoặc không dòng tiêu đề:
//   Tên | Mã | Nhóm mẹ | Phân hàng khách hàng | Tỉnh | Huyện | Địa chỉ | Địa chỉ trên hóa đơn | NVKD | Mã số thuế | Email | Điện thoại |
//   Đối tác | Điện thoại đối tác | Số file | Số CMT/CCCD | Ngày cấp | Nơi cấp | Đơn vị cơ sở | (tên trên hóa đơn) | Nợ cố định | Vùng | Ngày sửa | Ngày tạo | ID | Tình trạng
// Chỉ giữ cột cần cho gọi hàng. Không lưu mã số thuế, CCCD, ngày cấp, nơi cấp, email, tên pháp nhân, nợ cố định.
const STAFF_COLS = { name: 0, code: 1, group: 2, cls: 3, prov: 4, dist: 5, addr: 6, addr2: 7, staff: 8, phone: 11, contact: 12, cphone: 13 };
const CODE_RE = /^\d{3,5}\.[\d.]{1,8}$/;
const phoneOf = (s) => clean(s, 80).split(/[\/,;]| - /).map((x) => x.replace(/[^\d+]/g, '')).filter((x) => x.length >= 8 && x.length <= 13).slice(0, 3).join(' / ');
// Tên người (cột NVKD): có chữ, không số, không @ hay dấu phẩy (địa chỉ), tối đa 6 chữ
export const personLike = (n) => /\p{L}/u.test(n) && !/[\d@,;/]/.test(n) && n.trim().split(/\s+/).length <= 6 && n.length <= 50;
// Phân hàng khách hàng: Loại 1/2/3, Ko mua, Tổng hợp, Sửa chữa, VH - Sub, Bán buôn…
const CLS_RE = /^(loai \d|ko mua|khong mua|tong hop|sua chua|vh|sub|ban buon|ban le|dai ly|ngung)/;
const PLACE_RE = /^(tinh|thanh pho|tp|quan|huyen|thi xa|thi tran|xa|phuong|ha noi|viet nam)\b/;
// Không có dòng tiêu đề và cột không theo mẫu (mỗi máy Bravo/Warehouse có thể xếp cột khác): nhận cột theo nội dung (0.50.2)
function guessCols(rows, known) {
  const sample = rows.filter((r) => CODE_RE.test(clean(r[1], 40)) && !isRetail(looseName(r[0]))).slice(0, 300);
  if (sample.length < 1) return null;
  const width = Math.max(...sample.map((r) => r.length));
  const share = (i, test) => { const v = sample.map((r) => clean(r[i], 200)).filter(Boolean); return v.length ? v.filter(test).length / sample.length : 0; };
  const best = (test, from = 2, skip = []) => { let bi = -1, bs = 0; for (let i = from; i < width; i++) { if (skip.includes(i)) continue; const sc = share(i, test); if (sc > bs) { bs = sc; bi = i; } } return { i: bi, s: bs }; };
  const cls = best((v) => v.length <= 20 && CLS_RE.test(looseName(v)));
  const mail = best((v) => /@/.test(v));
  const knownSet = new Set(known.map(looseName).filter(Boolean));
  let staff = knownSet.size ? best((v) => knownSet.has(looseName(v))) : { i: -1, s: 0 };
  if (staff.s < 0.5) {
    // chưa biết tên: cột tên người, lặp lại nhiều (một người giữ cả danh sách), không phải tên tỉnh, huyện
    const skip = [cls.i, mail.i + 2];
    staff = best((v) => personLike(v) && v.trim().split(/\s+/).length >= 2 && !PLACE_RE.test(looseName(v)) && v !== v.toUpperCase(), 2, skip);
    if (staff.i >= 0) { const vals = sample.map((r) => looseName(r[staff.i])).filter(Boolean); const top = Math.max(...Object.values(vals.reduce((a, v) => ((a[v] = (a[v] || 0) + 1), a), {}))); if (top < vals.length * 0.5) staff = { i: -1, s: 0 }; }
  }
  if (cls.s < 0.5 || mail.s < 0.3 || staff.s < 0.5) return null;
  // địa chỉ: cột chữ dài có số hoặc dấu phẩy, gần đầu bảng nhất
  let addr = -1, addr2 = -1;
  for (let i = 2; i < width; i++) {
    if ([cls.i, mail.i, staff.i].includes(i)) continue;
    const v = sample.map((r) => clean(r[i], 300)).filter(Boolean);
    const long = v.length >= sample.length * 0.5 && v.reduce((a, x) => a + x.length, 0) / v.length >= 20 && v.filter((x) => /[\d,]/.test(x)).length >= v.length * 0.5;
    if (long) { if (addr < 0) addr = i; else if (addr2 < 0) addr2 = i; }
  }
  const placeOk = (i) => i < width && share(i, (v) => PLACE_RE.test(looseName(v)) || v.length <= 30) >= 0.5;
  return { name: 0, code: 1, group: 2, cls: cls.i, prov: placeOk(cls.i + 1) ? cls.i + 1 : -1, dist: placeOk(cls.i + 2) ? cls.i + 2 : -1, addr, addr2, staff: staff.i, phone: mail.i + 1, contact: mail.i + 2, cphone: mail.i + 3 };
}
const COL_NAMES = { group: 'Nhóm mẹ', cls: 'Phân hàng', addr: 'Địa chỉ', staff: 'NVKD', phone: 'Điện thoại', contact: 'Đối tác', cphone: 'ĐT đối tác' };
export function parseStaffList(text, { knownStaff = [] } = {}) {
  const src = String(text ?? '');
  if (src.length > MAX_PASTE) throw Object.assign(Error('Danh sách quá lớn'), { code: 413 });
  const rows = src.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split('\t').map((x) => x.trim()));
  const warnings = [];
  let col = { ...STAFF_COLS }, guessed = false;
  const h = rows[0]?.map(looseName) || [];
  const hasHeader = h.includes('ten') && h.includes('ma');
  if (hasHeader) {
    const at = (...ws) => h.findIndex((x) => ws.includes(x));
    col = { name: at('ten'), code: at('ma'), group: at('nhom me', 'nhom'), cls: at('phan hang khach hang', 'phan hang', 'loai khach'), prov: at('tinh'), dist: at('huyen'), addr: at('dia chi'), addr2: at('dia chi tren hoa don'),
      staff: at('nvkd', 'nhan vien', 'nhan vien kinh doanh'), phone: at('dien thoai'), contact: at('doi tac', 'nguoi lien he'), cphone: at('dien thoai doi tac') };
    rows.shift();
  }
  if (rows.length && rows[0].length < 3) warnings.push('Không thấy cột (dấu tab). Anh chép thẳng từ bảng khách hàng trên Warehouse');
  else if (!hasHeader) {
    // Không có dòng tiêu đề thì đọc theo mẫu cột cố định: kiểm cột NVKD và cột Phân hàng đúng chỗ, lệch thì không đọc (0.50.1)
    const sample = rows.filter((r) => CODE_RE.test(clean(r[col.code], 40))).slice(0, 200);
    const staffOk = sample.filter((r) => !r[col.staff] || personLike(clean(r[col.staff], 80))).length;
    const clsOk = sample.filter((r) => { const v = clean(r[col.cls], 60); return !v || (v.length <= 20 && CLS_RE.test(looseName(v))); }).length;
    if (sample.length && (staffOk < sample.length * 0.8 || clsOk < sample.length * 0.8)) {
      const g = guessCols(rows, knownStaff);
      if (!g) throw Object.assign(Error('Bảng này xếp cột khác mẫu và em không nhận ra được cột NVKD, Phân hàng, Email. Anh gửi em bảng này để em xem, hoặc chép kèm dòng tiêu đề nếu có.'), { code: 400 });
      col = g; guessed = true;
      warnings.push('Bảng xếp cột khác mẫu, em tự nhận cột theo nội dung: ' + Object.entries(COL_NAMES).filter(([k]) => col[k] >= 0).map(([k, n]) => `${n} cột ${col[k] + 1}`).join(', ') + '. Anh xem 5 dòng đầu bên dưới cho chắc.');
    }
  }
  const get = (r, k) => (col[k] >= 0 ? r[col[k]] || '' : '');
  const seen = new Map(), list = [], bad = [];
  let retail = 0;
  for (const r of rows) {
    const code = clean(get(r, 'code'), 40), name = cleanCustomer(get(r, 'name'));
    if (!code && !name) continue;
    if (!CODE_RE.test(code) || !name) { bad.push(name || code); continue; }
    if (isRetail(looseName(name))) { retail++; continue; } // "Khách lẻ … bán": không phải cửa hàng để gọi
    const x = { code, name, group: clean(get(r, 'group'), 20), cls: clean(get(r, 'cls'), 40), prov: clean(get(r, 'prov'), 60), dist: clean(get(r, 'dist'), 60),
      addr: clean(get(r, 'addr'), 200) || clean(get(r, 'addr2'), 200), staff: clean(get(r, 'staff'), 80), phone: phoneOf(get(r, 'phone')), contact: clean(get(r, 'contact'), 80), cphone: phoneOf(get(r, 'cphone')), area: areaOf(name) };
    if (x.cphone === x.phone) x.cphone = '';
    if (seen.has(code)) { list[seen.get(code)] = x; continue; }
    seen.set(code, list.length); list.push(x);
  }
  if (bad.length) warnings.push(`${bad.length} dòng không có mã khách đúng dạng (vd ${bad.slice(0, 2).join(', ')}), em bỏ qua`);
  if (retail) warnings.push(`Bỏ ${retail} dòng Khách lẻ (không phải cửa hàng để gọi)`);
  const allStaff = [...new Set(list.map((x) => x.staff).filter(Boolean))];
  const staffNames = allStaff.filter(personLike);
  if (allStaff.length > staffNames.length) warnings.push(`Cột NVKD có ${allStaff.length - staffNames.length} giá trị không phải tên người (vd ${allStaff.filter((n) => !personLike(n)).slice(0, 2).join(', ')}), em bỏ qua`);
  if (staffNames.length > 1) warnings.push(`Danh sách có ${staffNames.length} nhân viên (${staffNames.slice(0, 4).join(', ')}): tất cả sẽ giao cho một tài khoản anh chọn`);
  const classes = Object.entries(list.reduce((a, x) => ((a[x.cls || 'chưa phân'] = (a[x.cls || 'chưa phân'] || 0) + 1), a), {})).sort((a, b) => b[1] - a[1]);
  return { list, staffNames, classes, header: hasHeader, guessed, retail, bad: bad.length, noPhone: list.filter((x) => !x.phone && !x.cphone).length, warnings };
}

// Dạng gọn để lưu: bỏ đơn chuyển kho, không lưu ghi chú đầu đơn.
const pack = (o) => ({ d: o.date, c: o.cust, k: o.cKey, s: o.staff, sk: o.sKey, w: o.wh, ...(o.retail ? { r: 1 } : {}), l: o.lines.map((l) => [l.pKey, l.name, l.qty, l.net, l.free ? 1 : l.outdoor ? 2 : 0, l.price]) });
export const unpack = (so, x) => ({ so, date: x.d, cust: x.c, cKey: x.k, staff: x.s, sKey: x.sk, wh: x.w, retail: !!x.r, lines: x.l.map(([pKey, name, qty, net, f, price]) => ({ pKey, name, qty, net, price: price || 0, free: f === 1, outdoor: f === 2 })), net: x.l.reduce((a, l) => a + (l[3] || 0), 0), qty: x.l.reduce((a, l) => a + (l[2] || 0), 0) });

// Lần dán bằng bản 0.50.0 chưa có ảnh chụp: dựng lại từ những gì lần dán đó để lại (dấu thời gian của khách, lịch sử người giữ, cột NVKD đã ghi)
function legacySnap(sales, c, cat, u) {
  const rec = (c.staffLists || []).find((l) => l.u === u);
  if (!rec || rec.undone) return null; // chỉ lần dán gần nhất, chưa hoàn tác
  const at = rec.at, snap = { at, u, cat: {}, owners: {}, staff: {}, listAt: null, legacy: true };
  const touched = Object.entries(cat.list).filter(([, x]) => x.src === 'nv' && x.upd === at);
  const nvNames = new Set();
  for (const [k, x] of touched) {
    if (x.nv) nvNames.add(x.nv);
    // giữ khách (mã, tên, tọa độ), bỏ các cột bị đọc lệch; khách mới do lần dán thêm cũng giữ lại vì có thể đã gộp khách tạm từ đơn hàng
    const { group, cls, prov, dist, phone, contact, cphone, nv, ...rest } = x;
    snap.cat[k] = { ...rest, addr: '', src: 'list', upd: undefined };
  }
  const logged = new Map((c.ownerLog || []).filter((l) => l.to === u && l.why === 'Danh sách khách anh dán' && Math.abs(l.at - at) < 60000).map((l) => [l.key, l.from]));
  for (const [k] of touched) {
    const cur = c.owners[k]; if (!cur || cur.u !== u || cur.at !== at) continue;
    if (logged.has(k)) snap.owners[k] = logged.get(k) ? { u: logged.get(k), at, by: 'hoàn tác', auto: true } : null;
    else snap.owners[k] = { u, at, by: 'theo đơn', auto: true }; // trước lần dán người này đã giữ theo đơn
  }
  for (const n of nvNames) { const k = looseName(n); if (c.staff[k]?.u === u && !personLike(n)) snap.staff[k] = null; }
  return snap;
}
export class Sales {
  // store: nơi lưu (lib/gvstore.mjs) — mặc định file JSON trong `dir`, máy chủ dùng SQLite khi có
  constructor(dir, store) { this.dir = dir; this.st = store || new FileSalesStore(dir); }
  get storage() { return this.st.kind; }
  months() { return this.st.months(); }
  loadMonth(ym) { if (!/^\d{4}-\d{2}$/.test(ym)) throw Error('Tháng không hợp lệ'); return this.st.getMonth(ym); }
  saveMonth(ym, data) { if (!/^\d{4}-\d{2}$/.test(ym)) throw Error('Tháng không hợp lệ'); this.st.putMonth(ym, data); }
  config() { return this.st.getConfig(); }
  saveConfig(c) { this._alias = c.alias || {}; this.st.putConfig(c); }

  // Dán chồng ngày: mỗi mã đơn lấy bản dán mới nhất thay bản cũ, không cộng dồn.
  // Đơn đã lưu của các ngày vừa dán mà lần này không có (có thể đã hủy, hoặc chép thiếu) thì báo, chỉ xóa khi anh chọn.
  impact(parsed) {
    const days = new Set(parsed.dates);
    const fresh = new Set(parsed.orders.filter((o) => !o.transfer).map((o) => o.so));
    let replaced = 0; const missing = [];
    for (const ym of this.months()) for (const [so, x] of Object.entries(this.loadMonth(ym).orders)) {
      if (fresh.has(so)) replaced++;
      else if (days.has(x.d)) missing.push({ so, date: x.d, cust: x.c, staff: x.s, net: x.l.reduce((a, l) => a + (l[3] || 0), 0) });
    }
    return { replaced, added: fresh.size - replaced, missing: missing.sort((a, b) => (a.date < b.date ? -1 : 1)), days: parsed.dates.length };
  }
  ingest(parsed, { by = '', drop = false } = {}) {
    const keep = parsed.orders.filter((o) => !o.transfer);
    const days = new Set(parsed.dates);
    const fresh = new Map(keep.map((o) => [o.so, o]));
    let replaced = 0, dropped = 0, kept = 0;
    const months = new Set([...this.months(), ...parsed.dates.map((d) => d.slice(0, 7))]);
    for (const ym of months) {
      const data = this.loadMonth(ym);
      const orders = {}; let touched = false;
      for (const [so, x] of Object.entries(data.orders)) {
        if (fresh.has(so)) { replaced++; touched = true; continue; } // bản mới thay bản cũ (kể cả đơn đổi ngày)
        if (days.has(x.d)) { if (drop) { dropped++; touched = true; continue; } kept++; }
        orders[so] = x;
      }
      for (const o of keep) if (o.date.slice(0, 7) === ym) { orders[o.so] = pack(o); touched = true; }
      if (touched) this.saveMonth(ym, { orders });
    }
    const c = this.config();
    for (const o of keep) if (o.sKey && !c.staff[o.sKey]) c.staff[o.sKey] = { name: o.staff, u: '' };
    // Khách chưa có trong danh mục: tự tạo, giao cho người lên đơn (nếu đã nối tài khoản)
    const cat = this.catalog(); let created = 0, autoOwned = 0;
    for (const o of keep) {
      if (o.retail) continue;
      const id = this.idOf(o.cKey, o.cust);
      if (id !== o.cKey) continue;
      if (!cat.list[id]) { cat.list[id] = { code: '', name: o.cust, area: areaOf(o.cust), src: 'don', sKey: o.sKey, at: Date.now() }; created++; }
    }
    if (created) this.saveCatalog(cat);
    autoOwned = this.syncOwners(c);
    const rec = { at: Date.now(), by, from: parsed.dates[0] || '', to: parsed.dates.at(-1) || '', orders: keep.length, net: keep.reduce((a, o) => a + o.net, 0) };
    c.pastes = [rec, ...(c.pastes || [])].slice(0, 60);
    this.saveConfig(c);
    return { ...rec, replaced, added: keep.length - replaced, dropped, kept, created, autoOwned };
  }
  // Danh mục khách (dán một lần từ Warehouse, cộng khách mới tự tạo từ đơn hàng)
  catalog() {
    const v = this.st.catalogVersion();
    if (this._cat && this._cat.ver === v) return this._cat.data;
    const data = this.st.getCatalog();
    this._cat = { ver: v, data, idx: null };
    return data;
  }
  saveCatalog(data) { this.st.putCatalog(data); this._cat = null; }
  // Chỉ mục tên → mã: tên trùng khớp trước, rồi lõi tên; lõi trùng nhiều mã thì không đoán
  index() {
    const cat = this.catalog();
    if (this._cat?.idx) return this._cat.idx;
    const loose = new Map(), core = new Map(), bare = new Map();
    const put = (m, k, id) => m.set(k, m.has(k) && m.get(k) !== id ? null : id);
    for (const [id, x] of Object.entries(cat.list)) {
      if (!x.code) continue;
      const l = looseName(x.name), c = nameCore(x.name), b = nameBare(x.name);
      put(loose, l, id);
      if (c.length >= 3) put(core, c, id);
      if (b.length >= 4 && b.includes(' ')) put(bare, b, id);
    }
    const idx = { loose, core, bare };
    if (this._cat) this._cat.idx = idx;
    return idx;
  }
  // Mã khách của một tên trên đơn: mã trong danh mục nếu khớp, không thì chính khóa tên (khách mới từ đơn hàng)
  idOf(cKey, name) {
    const al = this._alias ?? (this._alias = this.config().alias || {});
    if (al[cKey]) return al[cKey];
    const { loose, core, bare } = this.index();
    const hit = loose.get(cKey) || (name ? core.get(nameCore(name)) : null);
    if (hit) return hit;
    const b = name ? bare.get(nameBare(name)) : null;
    // lõi tên trùng nhưng khác tỉnh ở cuối tên (Mai Linh HY và Mai Linh TH) thì không phải một nhà
    if (b) { const a1 = areaOf(cleanCustomer(name)), a2 = this.catalog().list[b]?.area || ''; if (!a1 || !a2 || a1 === a2) return b; }
    return cKey;
  }
  // Người giữ khách đi theo đơn (0.45.0): người lên đơn mới nhất là người giữ; đảo tuyến thì tự đổi, ghi lịch sử.
  // Anh giao tay thì giữ đến khi có đơn ngày sau đó của người khác.
  syncOwners(c = this.config()) {
    const latest = new Map();
    for (const o of this.orders()) if (!o.retail) latest.set(o.cKey, o);
    const vnDay = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
    let changed = 0;
    for (const [id, o] of latest) {
      const u = c.staff[o.sKey]?.u; if (!u) continue;
      const cur = c.owners[id];
      // Danh sách khách anh dán cho người này là gốc: chỉ đơn lên sau ngày dán mới đưa khách vào người đó
      if (cur?.u !== u && c.listAt?.[u] && o.date <= c.listAt[u]) continue;
      if (cur?.u === u) { if (!cur.manual && cur.so !== o.so) { cur.so = o.so; cur.date = o.date; } continue; }
      if (cur?.manual && vnDay(cur.at) >= o.date) continue;
      if (cur && !cur.manual && cur.date && cur.date > o.date) continue;
      c.owners[id] = { u, at: Date.now(), by: 'theo đơn', auto: true, so: o.so, date: o.date };
      this.logOwner(c, { key: id, name: o.cust, from: cur?.u || '', to: u, why: cur ? `Đảo tuyến: đơn ${o.so} ngày ${vnDate(o.date)} do ${o.staff} lên` : `Nhận theo đơn ${o.so} ngày ${vnDate(o.date)}` });
      changed++;
    }
    return changed;
  }
  logOwner(c, rec) { const r = { at: Date.now(), ...rec }; c.ownerLog = [r, ...(c.ownerLog || [])].slice(0, 3000); (c._newLog ||= []).push(r); }
  // Gắn một tên khách trên đơn (chưa khớp danh mục) vào một mã khách có sẵn
  setAlias(nameKey, code) {
    const cat = this.catalog();
    if (!cat.list[code]?.code) throw Error('Không có mã khách này trong danh sách khách');
    const c = this.config();
    c.alias = { ...(c.alias || {}), [nameKey]: code };
    if (c.owners[nameKey] && !c.owners[code]) c.owners[code] = c.owners[nameKey];
    delete c.owners[nameKey];
    this._alias = c.alias;
    if (cat.list[nameKey] && !cat.list[nameKey].code) { delete cat.list[nameKey]; this.saveCatalog(cat); }
    this.syncOwners(c); this.saveConfig(c);
    return code;
  }
  importCustomers(parsed, { by = '' } = {}) {
    const cat = this.catalog(); const now = Date.now();
    let added = 0, updated = 0;
    for (const x of parsed.list) {
      const old = cat.list[x.code];
      cat.list[x.code] = { ...old, code: x.code, name: x.name, addr: x.addr || old?.addr || '', lng: x.lng ?? old?.lng ?? null, lat: x.lat ?? old?.lat ?? null, area: x.area, src: 'list', at: old?.at || now, upd: now };
      if (old) updated++; else added++;
    }
    // Khách mới từ đơn hàng trùng tên khách vừa có mã: bỏ bản tạm, chuyển người giữ sang mã
    this.saveCatalog(cat);
    const c = this.config();
    let merged = 0;
    for (const [id, x] of Object.entries(cat.list)) {
      if (x.code) continue;
      const code = this.idOf(id, x.name);
      if (code === id) continue;
      if (c.owners[id] && !c.owners[code]) c.owners[code] = c.owners[id];
      delete c.owners[id]; delete cat.list[id]; merged++;
    }
    if (merged) this.saveCatalog(cat);
    c.custImports = [{ at: now, by, n: parsed.list.length, added, updated }, ...(c.custImports || [])].slice(0, 20);
    this._cat = null; this.syncOwners(c);
    this.saveConfig(c);
    return { added, updated, merged, total: Object.values(cat.list).filter((x) => x.code).length };
  }
  // Dán danh sách khách của một nhân viên: danh sách là gốc, thay cả danh sách cũ của người đó (khách không còn trong lần dán thì bỏ giữ)
  staffListImpact(parsed, u) {
    const c = this.config(); const cat = this.catalog().list;
    const codes = new Set(parsed.list.map((x) => x.code));
    // khách tạm từ đơn hàng (chưa có mã) trùng tên một khách trong lần dán thì được gộp vào mã, không tính là bỏ
    const cores = new Set(parsed.list.map((x) => nameCore(x.name)));
    const merges = (k) => !cat[k]?.code && cat[k] && cores.has(nameCore(cat[k].name));
    const removed = Object.entries(c.owners || {}).filter(([k, v]) => v.u === u && !codes.has(k) && !merges(k)).map(([k]) => ({ key: k, name: cat[k]?.name || k }));
    const tempOwner = new Map(Object.entries(cat).filter(([k, x]) => !x.code && c.owners?.[k]?.u).map(([k, x]) => [nameCore(x.name), c.owners[k].u]));
    const ownerOf = (x) => c.owners?.[x.code]?.u || tempOwner.get(nameCore(x.name)) || '';
    const fromOthers = parsed.list.filter((x) => ownerOf(x) && ownerOf(x) !== u).map((x) => ({ key: x.code, name: x.name, from: ownerOf(x) }));
    return { removed, fromOthers, isNew: parsed.list.filter((x) => !cat[x.code]).length };
  }
  importStaffList(parsed, u, { by = '', today = '' } = {}) {
    if (!u) throw Error('Chọn nhân viên');
    const cat = this.catalog(); const now = Date.now();
    const c = this.config();
    const codes = new Set(parsed.list.map((x) => x.code));
    // Ảnh chụp trước khi dán, để Hoàn tác đưa về đúng như cũ (chỉ giữ lần dán gần nhất của mỗi người)
    const snap = { at: now, u, by, cat: {}, owners: {}, staff: {}, listAt: c.listAt?.[u] ?? null };
    const keepCat = (k) => { if (!(k in snap.cat)) snap.cat[k] = cat.list[k] ? structuredClone(cat.list[k]) : null; };
    const keepOwner = (k) => { if (!(k in snap.owners)) snap.owners[k] = c.owners[k] ? structuredClone(c.owners[k]) : null; };
    for (const x of parsed.list) { keepCat(x.code); keepOwner(x.code); }
    for (const [id, x] of Object.entries(cat.list)) if (!x.code && codes.has(this.idOf(id, x.name))) { keepCat(id); keepOwner(id); }
    for (const [k, v] of Object.entries(c.owners || {})) if (v.u === u) keepOwner(k);
    for (const n of parsed.staffNames.slice(0, 3)) { const k = looseName(n); if (k) snap.staff[k] = c.staff[k] ? structuredClone(c.staff[k]) : null; }
    let added = 0, updated = 0, removed = 0, moved = 0;
    for (const x of parsed.list) {
      const old = cat.list[x.code];
      cat.list[x.code] = { ...old, code: x.code, name: x.name, addr: x.addr || old?.addr || '', lng: old?.lng ?? null, lat: old?.lat ?? null, area: x.area || old?.area || '',
        group: x.group, cls: x.cls, prov: x.prov, dist: x.dist, phone: x.phone, contact: x.contact, cphone: x.cphone, nv: x.staff, src: 'nv', at: old?.at || now, upd: now };
      if (old) updated++; else added++;
    }
    this.saveCatalog(cat);
    // Khách mới từ đơn hàng trùng tên khách vừa có mã: bỏ bản tạm (người giữ bản tạm chuyển sang mã để đếm đúng)
    for (const [id, x] of Object.entries(cat.list)) {
      if (x.code) continue;
      const code = this.idOf(id, x.name);
      if (code === id || !codes.has(code)) continue;
      if (c.owners[id] && !c.owners[code]) c.owners[code] = c.owners[id];
      delete c.owners[id]; delete cat.list[id];
    }
    this.saveCatalog(cat);
    // Thay danh sách cũ của người này
    for (const [k, v] of Object.entries(c.owners || {})) {
      if (v.u !== u || codes.has(k)) continue;
      delete c.owners[k]; removed++;
      this.logOwner(c, { key: k, name: cat.list[k]?.name || k, from: u, to: '', why: 'Không có trong danh sách mới anh dán' });
    }
    for (const x of parsed.list) {
      const cur = c.owners[x.code];
      if (cur?.u === u) { c.owners[x.code] = { ...cur, u, at: now, by, manual: true, list: true }; continue; }
      if (cur?.u) moved++;
      c.owners[x.code] = { u, at: now, by, manual: true, list: true };
      this.logOwner(c, { key: x.code, name: x.name, from: cur?.u || '', to: u, why: 'Danh sách khách anh dán' });
    }
    // Tên nhân viên trên danh sách (NVKD) nối với tài khoản, để đơn hàng sau này nhận đúng người
    for (const n of parsed.staffNames.slice(0, 3)) { const k = looseName(n); if (!k) continue; if (!c.staff[k]) c.staff[k] = { name: n, u }; else if (!c.staff[k].u) c.staff[k].u = u; }
    c.undo = { ...(c.undo || {}), [u]: snap };
    c.listAt = { ...(c.listAt || {}), [u]: today || new Date(now + 7 * 3600000).toISOString().slice(0, 10) };
    c.staffLists = [{ at: now, by, u, n: parsed.list.length, added, updated, removed, moved }, ...(c.staffLists || [])].slice(0, 40);
    this._cat = null; this._alias = c.alias || {};
    this.saveConfig(c);
    return { n: parsed.list.length, added, updated, removed, moved };
  }
  // Hoàn tác lần dán danh sách gần nhất của một người: đưa danh mục khách, người giữ, tên nhân viên về như trước lần dán
  undoStaffList(u, { by = '' } = {}) {
    const c = this.config(); const cat = this.catalog(); const now = Date.now();
    const snap = c.undo?.[u] || legacySnap(this, c, cat, u);
    if (!snap) throw Error('Không có lần dán nào của người này để hoàn tác');
    for (const [k, old] of Object.entries(snap.cat)) { if (old) cat.list[k] = old; else delete cat.list[k]; }
    for (const [k, old] of Object.entries(snap.owners)) {
      const cur = c.owners[k];
      if (old) c.owners[k] = old; else delete c.owners[k];
      if ((cur?.u || '') !== (old?.u || '')) this.logOwner(c, { key: k, name: cat.list[k]?.name || k, from: cur?.u || '', to: old?.u || '', why: 'Hoàn tác lần dán danh sách khách' });
    }
    for (const [k, old] of Object.entries(snap.staff)) { if (old) c.staff[k] = old; else delete c.staff[k]; }
    if (snap.listAt) c.listAt = { ...(c.listAt || {}), [u]: snap.listAt }; else if (c.listAt) delete c.listAt[u];
    if (c.undo) delete c.undo[u];
    c.staffLists = (c.staffLists || []).map((l) => (l.u === u && l.at === snap.at ? { ...l, undone: now, undoneBy: by } : l));
    this.saveCatalog(cat); this._cat = null; this._alias = c.alias || {};
    this.syncOwners(c); // khách tạm theo tên từ đơn hàng nhận lại người giữ như trước lần dán
    this.saveConfig(c);
    return { legacy: !!snap.legacy, at: snap.at, cat: Object.keys(snap.cat).length, owners: Object.keys(snap.owners).length, staff: Object.keys(snap.staff).length };
  }
  contactOf(key) { const x = this.catalog().list[key]; return x ? { phone: x.phone || '', contact: x.contact || '', cphone: x.cphone || '', addr: x.addr || '', cls: x.cls || '', group: x.group || '', code: x.code || '' } : null; }
  // Mọi đơn từ ngày `since` (YYYY-MM-DD), cũ trước mới sau; cKey là mã khách khi khớp danh mục
  orders(since = '') {
    const out = [];
    for (const ym of this.months()) {
      if (since && ym < since.slice(0, 7)) continue;
      for (const [so, x] of Object.entries(this.loadMonth(ym).orders)) if (!since || x.d >= since) { const o = unpack(so, x); o.nameKey = o.cKey; o.cKey = this.idOf(o.cKey, o.cust); out.push(o); }
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.so < b.so ? -1 : 1));
  }
  span() { const ms = this.months(); if (!ms.length) return null; const first = Object.values(this.loadMonth(ms[0]).orders).map((x) => x.d).sort()[0]; const last = Object.values(this.loadMonth(ms.at(-1)).orders).map((x) => x.d).sort().at(-1); return { from: first || '', to: last || '' }; }

  setStaff(sKey, u) {
    const c = this.config(); if (!c.staff[sKey]) throw Error('Không có tên nhân viên này trong số đã dán');
    c.staff[sKey].u = u || '';
    const autoOwned = u ? this.syncOwners(c) : 0;
    this.saveConfig(c); return { ...c.staff[sKey], autoOwned };
  }
  userOfStaff(sKey) { return this.config().staff[sKey]?.u || ''; }
  setOwner(cKeys, u, by = '') {
    const c = this.config(); const now = Date.now(); const cat = this.catalog().list;
    for (const k of cKeys) {
      if (!k) continue;
      const from = c.owners[k]?.u || '';
      if (from === (u || '')) continue;
      if (u) c.owners[k] = { u, at: now, by, manual: true }; else delete c.owners[k];
      this.logOwner(c, { key: k, name: cat[k]?.name || k, from, to: u || '', why: u ? 'Anh giao' : 'Anh bỏ giữ' });
    }
    this.saveConfig(c); return cKeys.length;
  }


  // Danh sách khách: danh mục (kể cả khách chưa có đơn) + khách mới từ đơn hàng, kèm số đơn 6 tháng, người lên đơn gần nhất, người giữ, gợi ý
  customers({ since = '' } = {}) {
    const c = this.config(); const cat = this.catalog().list;
    const map = new Map();
    for (const [id, x] of Object.entries(cat)) map.set(id, { key: id, code: x.code || '', name: x.name, area: x.area || areaOf(x.name), cls: x.cls || '', group: x.group || '', lat: x.lat ?? null, lng: x.lng ?? null, src: x.src || 'list', orders: 0, net: 0, first: '', last: '', lastStaff: '', lastSKey: x.sKey || '', staffs: {} });
    for (const o of this.orders(since)) {
      if (o.retail) continue;
      let x = map.get(o.cKey);
      if (!x) { x = { key: o.cKey, code: '', name: o.cust, area: areaOf(o.cust), lat: null, lng: null, src: 'don', orders: 0, net: 0, first: o.date, last: '', lastStaff: '', lastSKey: '', staffs: {} }; map.set(o.cKey, x); }
      x.orders++; x.net += o.net; x.first ||= o.date; x.last = o.date; x.lastStaff = o.staff; x.lastSKey = o.sKey;
      x.staffs[o.sKey] = (x.staffs[o.sKey] || 0) + 1;
    }
    return [...map.values()].map((x) => {
      const own = c.owners[x.key];
      return { key: x.key, code: x.code, name: x.name, area: x.area, cls: x.cls || '', group: x.group || '', lat: x.lat, lng: x.lng, src: x.src, orders: x.orders, net: x.net, first: x.first, last: x.last, lastStaff: x.lastStaff,
        owner: own?.u || '', auto: !!own?.auto, manual: !!own?.manual, nameKey: x.src === 'don' ? x.key : '', suggest: c.staff[x.lastSKey]?.u || '', otherStaff: Object.keys(x.staffs).length > 1 };
    }).sort((a, b) => b.net - a.net || a.name.localeCompare(b.name, 'vi'));
  }
}
