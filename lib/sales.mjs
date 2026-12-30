// Số bán hàng dán tay từ báo cáo bán hàng của Warehouse (0.45.0).
// Izi chặn API Warehouse từ 30/12/2026, nên quản trị chép bảng "Báo cáo bán hàng" trên Warehouse rồi dán vào Quản trị.
// Báo cáo có dạng (cột cách nhau bằng tab):
//   \t\tNgày: 29/12/26 ... <số lượng> <tiền trước CK> <tiền sau CK>        ← dòng tổng ngày
//   \t\tĐơn hàng: SO12/26-14123[ - ghi chú] ... <số lượng> <tiền> <tiền>    ← đầu đơn (ghi chú có thể có CCCD, số điện thoại: không lưu)
//   SO12/26-14123  29/12/26  <khách>  <nhân viên>  <kho>  <hàng>  <ĐVT>  <SL>  <đơn giá>  <thành tiền>  <sau CK>
//   \t\tTổng cộng: ... <số lượng> <tiền> <tiền>
// Không có mã khách, mã nhân viên: AIGate nhận theo tên. Dán lại một ngày thì thay cả ngày đó.
// Dữ liệu: DATA_DIR/sales/orders-YYYY-MM.json và DATA_DIR/sales/config.json — chỉ nằm trên máy chủ (có trong sao lưu).
import fs from 'node:fs';
import path from 'node:path';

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

// Dạng gọn để lưu: bỏ đơn chuyển kho, không lưu ghi chú đầu đơn.
const pack = (o) => ({ d: o.date, c: o.cust, k: o.cKey, s: o.staff, sk: o.sKey, w: o.wh, ...(o.retail ? { r: 1 } : {}), l: o.lines.map((l) => [l.pKey, l.name, l.qty, l.net, l.free ? 1 : l.outdoor ? 2 : 0, l.price]) });
export const unpack = (so, x) => ({ so, date: x.d, cust: x.c, cKey: x.k, staff: x.s, sKey: x.sk, wh: x.w, retail: !!x.r, lines: x.l.map(([pKey, name, qty, net, f, price]) => ({ pKey, name, qty, net, price: price || 0, free: f === 1, outdoor: f === 2 })), net: x.l.reduce((a, l) => a + (l[3] || 0), 0), qty: x.l.reduce((a, l) => a + (l[2] || 0), 0) });

export class Sales {
  constructor(dir) { this.dir = dir; fs.mkdirSync(dir, { recursive: true }); this._cache = new Map(); }
  monthFile(ym) { if (!/^\d{4}-\d{2}$/.test(ym)) throw Error('Tháng không hợp lệ'); return path.join(this.dir, `orders-${ym}.json`); }
  months() { try { return fs.readdirSync(this.dir).map((f) => /^orders-(\d{4}-\d{2})\.json$/.exec(f)?.[1]).filter(Boolean).sort(); } catch { return []; } }
  loadMonth(ym) {
    const f = this.monthFile(ym);
    let st; try { st = fs.statSync(f); } catch { return { orders: {} }; }
    const c = this._cache.get(ym);
    if (c && c.mtime === st.mtimeMs) return c.data;
    let data; try { data = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { data = { orders: {} }; }
    if (!data.orders || typeof data.orders !== 'object') data.orders = {};
    this._cache.set(ym, { mtime: st.mtimeMs, data });
    return data;
  }
  saveMonth(ym, data) {
    const f = this.monthFile(ym);
    fs.writeFileSync(f + '.tmp', JSON.stringify(data), { mode: 0o600 }); fs.renameSync(f + '.tmp', f);
    this._cache.delete(ym);
  }
  config() { try { const c = JSON.parse(fs.readFileSync(path.join(this.dir, 'config.json'), 'utf8')); return { staff: {}, owners: {}, pastes: [], ...c }; } catch { return { staff: {}, owners: {}, pastes: [] }; } }
  saveConfig(c) { const f = path.join(this.dir, 'config.json'); fs.writeFileSync(f + '.tmp', JSON.stringify(c), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); }

  // Dán lại một ngày thì thay cả ngày đó: đếm số đơn cũ sẽ bị thay
  impact(parsed) {
    const days = new Set(parsed.dates);
    let old = 0;
    for (const ym of new Set(parsed.dates.map((d) => d.slice(0, 7)))) for (const x of Object.values(this.loadMonth(ym).orders)) if (days.has(x.d)) old++;
    return { replaced: old, days: parsed.dates.length };
  }
  ingest(parsed, { by = '' } = {}) {
    const keep = parsed.orders.filter((o) => !o.transfer);
    const days = new Set(parsed.dates);
    let replaced = 0;
    for (const ym of new Set(parsed.dates.map((d) => d.slice(0, 7)))) {
      const data = this.loadMonth(ym);
      const orders = {};
      for (const [so, x] of Object.entries(data.orders)) { if (days.has(x.d)) replaced++; else orders[so] = x; }
      for (const o of keep) if (o.date.slice(0, 7) === ym) orders[o.so] = pack(o);
      this.saveMonth(ym, { orders });
    }
    const c = this.config();
    for (const o of keep) if (o.sKey && !c.staff[o.sKey]) c.staff[o.sKey] = { name: o.staff, u: '' };
    const rec = { at: Date.now(), by, from: parsed.dates[0] || '', to: parsed.dates.at(-1) || '', orders: keep.length, net: keep.reduce((a, o) => a + o.net, 0) };
    c.pastes = [rec, ...(c.pastes || [])].slice(0, 60);
    this.saveConfig(c);
    return { ...rec, replaced };
  }
  // Mọi đơn từ ngày `since` (YYYY-MM-DD), cũ trước mới sau
  orders(since = '') {
    const out = [];
    for (const ym of this.months()) {
      if (since && ym < since.slice(0, 7)) continue;
      for (const [so, x] of Object.entries(this.loadMonth(ym).orders)) if (!since || x.d >= since) out.push(unpack(so, x));
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.so < b.so ? -1 : 1));
  }
  span() { const ms = this.months(); if (!ms.length) return null; const first = Object.values(this.loadMonth(ms[0]).orders).map((x) => x.d).sort()[0]; const last = Object.values(this.loadMonth(ms.at(-1)).orders).map((x) => x.d).sort().at(-1); return { from: first || '', to: last || '' }; }

  setStaff(sKey, u) { const c = this.config(); if (!c.staff[sKey]) throw Error('Không có tên nhân viên này trong số đã dán'); c.staff[sKey].u = u || ''; this.saveConfig(c); return c.staff[sKey]; }
  userOfStaff(sKey) { return this.config().staff[sKey]?.u || ''; }
  setOwner(cKeys, u, by = '') {
    const c = this.config(); const now = Date.now();
    for (const k of cKeys) { if (!k) continue; if (u) c.owners[k] = { u, at: now, by }; else delete c.owners[k]; }
    this.saveConfig(c); return cKeys.length;
  }

  // Danh sách khách từ số đã dán: người giữ (nếu đã kéo), người lên đơn gần nhất, lần mua cuối, doanh số
  customers({ since = '' } = {}) {
    const c = this.config();
    const map = new Map();
    for (const o of this.orders(since)) {
      if (o.retail) continue;
      let x = map.get(o.cKey);
      if (!x) { x = { key: o.cKey, name: o.cust, orders: 0, net: 0, first: o.date, last: o.date, lastStaff: '', lastSKey: '', staffs: {} }; map.set(o.cKey, x); }
      x.orders++; x.net += o.net; x.name = o.cust; x.last = o.date; x.lastStaff = o.staff; x.lastSKey = o.sKey;
      x.staffs[o.sKey] = (x.staffs[o.sKey] || 0) + 1;
    }
    return [...map.values()].map((x) => {
      const own = c.owners[x.key]?.u || '';
      const suggest = c.staff[x.lastSKey]?.u || '';
      return { key: x.key, name: x.name, orders: x.orders, net: x.net, first: x.first, last: x.last, lastStaff: x.lastStaff, owner: own, suggest, otherStaff: Object.keys(x.staffs).length > 1 };
    }).sort((a, b) => b.net - a.net);
  }
}
