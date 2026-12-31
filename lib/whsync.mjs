// Số Warehouse tự gửi lên (0.48.0): chương trình trên máy anh Dũng đọc API Warehouse (chỉ đọc) mỗi giờ 8h–21h,
// bỏ số điện thoại, địa chỉ, ghi chú, mã số thuế, CCCD ngay trên máy, rồi gửi lên /api/wh/push bằng khóa đẩy riêng.
// File này đổi gói gửi lên thành dạng đơn hàng giống số dán tay (lib/sales.mjs), và tính công nợ từng khách.
import { looseName, productKey, splitProduct } from './sales.mjs';

const clean = (s, n = 200) => String(s ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const SO_RE = /^[A-Z]{1,5}\d{1,2}\/\d{2}-\d{1,8}$/i;
const CODE_RE = /^[A-Za-z0-9._\/-]{1,40}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
// Giờ trong Warehouse là giờ UTC (12:00Z = 19:00 giờ Việt Nam): đổi sang ngày Việt Nam
export function vnDay(v) {
  if (!v) return '';
  if (DAY_RE.test(v)) return v;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t + 7 * 3600000).toISOString().slice(0, 10) : '';
}
const isTransfer = (k) => /\bviet tuan\b/.test(k) && /\bkho\b/.test(k);
const isRetail = (k) => /^khach le\b/.test(k);
const MAX_ORDERS = 40000, MAX_LINES = 60;

// Mã đơn: số SO giống báo cáo bán hàng (để thay đúng đơn đã dán tay), không có thì "WH" + mã dòng Warehouse
export function orderNo(o) {
  for (const k of ['so', 'ref', 'docNo']) { const v = clean(o?.[k], 40).toUpperCase(); if (SO_RE.test(v)) return v; }
  const id = clean(o?.id, 30).replace(/[^\w-]/g, '');
  return id ? 'WH' + id : '';
}

// Trạng thái đơn: anh chọn ở Quản trị số nào là đơn hủy (trước khi chọn thì không bỏ đơn nào)
export const statusOf = (o) => clean(o?.st ?? '', 20);

// Gói gửi lên → { orders (dạng như parseSalesPaste), dates, cancelled, counts, skipped }
export function parsePush(body, { cancel = [], custName = () => '' } = {}) {
  const list = Array.isArray(body?.orders) ? body.orders : [];
  if (list.length > MAX_ORDERS) throw Object.assign(Error(`Một lần gửi tối đa ${MAX_ORDERS.toLocaleString('vi-VN')} đơn`), { code: 413 });
  const cancelSet = new Set(cancel.map(String));
  const orders = [], cancelled = [], counts = {}, noLines = [];
  let skipped = 0;
  for (const r of list) {
    const so = orderNo(r), date = vnDay(r?.date), code = clean(r?.cust, 40);
    if (!so || !date || !CODE_RE.test(code)) { skipped++; continue; }
    const st = statusOf(r);
    counts[st || '(trống)'] = (counts[st || '(trống)'] || 0) + 1;
    if (st && cancelSet.has(st)) { cancelled.push(so); continue; }
    const name = clean(r.name || custName(code) || code, 160);
    const cKey = code; // khách Warehouse luôn có mã: dùng thẳng mã làm khóa khách
    const nk = looseName(name);
    const staff = clean(r.staff, 40).toUpperCase();
    const raw = Array.isArray(r.lines) ? r.lines.slice(0, MAX_LINES) : [];
    if (!raw.length) { noLines.push(so); continue; }
    const lines = [];
    let goods = 0;
    for (const l of raw) {
      const qty = num(l?.qty), price = num(l?.price);
      const pname = clean(l?.name || l?.code, 200);
      if (!pname || !qty) continue;
      const gift = !!l?.gift || (!price && !/^dan nong\b/.test(looseName(pname)));
      const gross = gift ? 0 : Math.round(qty * price);
      goods += gross;
      lines.push({ name: pname, pKey: productKey(pname), ...splitProduct(pname), unit: '', qty, price: gift ? 0 : price, gross, net: gross, free: gift, outdoor: /^dan nong\b/.test(looseName(pname)) });
    }
    if (!lines.length) { noLines.push(so); continue; }
    // Chiết khấu cả đơn chia đều theo tiền từng dòng để tiền sau chiết khấu khớp tổng đơn
    const total = num(r.total);
    if (total > 0 && goods > 0 && Math.abs(total - goods) > 1) {
      const f = total / goods; let acc = 0; const paid = lines.filter((l) => l.gross);
      paid.forEach((l, i) => { l.net = i === paid.length - 1 ? total - acc : Math.round(l.gross * f); acc += l.net; });
    }
    const net = lines.reduce((a, l) => a + l.net, 0), qty = lines.reduce((a, l) => a + l.qty, 0);
    orders.push({ so, date, src: 'wh', cust: name, cKey, code, staff: staff || '(không mã NV)', sKey: looseName(staff) || 'khong ma nv', wh: clean(raw[0]?.wh, 12).toUpperCase(), transfer: isTransfer(nk), retail: isRetail(nk), lines, qty, gross: goods, net });
  }
  const dates = [...new Set(orders.map((o) => o.date))].sort();
  return { orders, dates, cancelled, counts, skipped, noLines };
}

// Khách Warehouse: chỉ giữ mã, tên, mã nhân viên phụ trách, vùng, hạng, còn dùng hay không
export function parseCustomers(body) {
  const list = Array.isArray(body?.customers) ? body.customers : [];
  if (list.length > 30000) throw Object.assign(Error('Một lần gửi tối đa 30.000 khách'), { code: 413 });
  const out = [];
  for (const x of list) {
    const code = clean(x?.code, 40), name = clean(x?.name, 160);
    if (!CODE_RE.test(code) || !name) continue;
    out.push({ code, name, wst: clean(x.staff, 40).toUpperCase(), region: clean(x.region, 40), tier: clean(x.tier, 40), off: x.status !== undefined && String(x.status) !== '1' });
  }
  return out;
}

// Công nợ: gói gửi lên là toàn bộ chứng từ còn nợ ở lượt Bravo mới nhất (máy anh đã gộp lượt đầy đủ và các lượt nhỏ sau đó)
export function parseDebts(body) {
  const d = body?.debts;
  if (!d || !Array.isArray(d.list)) return null;
  if (d.list.length > 200000) throw Object.assign(Error('Một lần gửi tối đa 200.000 chứng từ'), { code: 413 });
  const by = {};
  let rows = 0;
  for (const x of d.list) {
    const code = clean(x?.code, 40), bal = Math.round(num(x?.bal));
    if (!CODE_RE.test(code) || !bal) continue;
    (by[code] ||= []).push([clean(x.no, 40), vnDay(x.date), vnDay(x.due), bal]);
    rows++;
  }
  return { at: Date.now(), batch: clean(d.batch, 40), full: clean(d.full, 40), rows, by };
}

export const DEBT_MIN = 500000; // bỏ qua khách nợ dưới 500.000đ (anh chốt 31/12)
export const DEBT_SOON = 3; // nhắc cả khoản sắp đến hạn trong 3 ngày tới
const dn = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000);
// Nợ của một khách hôm nay: tổng, quá hạn, sắp đến hạn, quá hạn lâu nhất bao nhiêu ngày, chứng từ cũ nhất còn nợ
export function debtOf(docs, today) {
  if (!docs?.length) return null;
  const t = dn(today);
  let total = 0, overdue = 0, soon = 0, days = 0, soonDue = '', oldest = null;
  for (const [no, date, due, bal] of docs) {
    total += bal;
    if (bal <= 0) continue;
    if (due && dn(due) < t) { overdue += bal; days = Math.max(days, t - dn(due)); }
    else if (due && dn(due) - t <= DEBT_SOON) { soon += bal; if (!soonDue || due < soonDue) soonDue = due; }
    if (!oldest || (date || due) < (oldest.date || oldest.due)) oldest = { no, date, due, bal };
  }
  return { total, overdue: Math.min(overdue, Math.max(total, 0)), soon: Math.min(soon, Math.max(total - overdue, 0)), days, soonDue, oldest, docs: docs.length };
}
// Có vào việc Thu nợ hôm nay không: tổng nợ từ 500.000đ và có khoản quá hạn hoặc sắp đến hạn
export const debtDue = (d) => !!d && d.total >= DEBT_MIN && (d.overdue > 0 || d.soon > 0);
