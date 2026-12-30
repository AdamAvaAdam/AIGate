// Việc gọi hàng hằng ngày (0.45.0): mỗi nhân viên ~50 cuộc gọi, xếp từ đại lý dễ lấy hàng nhất xuống thấp nhất,
// tính từ số bán hàng anh dán (lib/sales.mjs). Mỗi việc: gọi xong chọn kết quả + ghi note thì dòng được gạch đi.
// Dữ liệu: DATA_DIR/calls/<tên đăng nhập>/<YYYY-MM-DD>.json (việc trong ngày) và log.json (kết quả các lần gọi mỗi khách).
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_QUOTA = 50;
export const HISTORY_DAYS = 180;
const DAY = 86400000;
export const dayNum = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / DAY);
export const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const vnToday = (ms = Date.now()) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const tr = (n) => { const t = n / 1e6; return (t >= 100 ? Math.round(t) : Math.round(t * 10) / 10).toLocaleString('vi-VN') + ' triệu'; };
const short = (name) => String(name || '').replace(/\s*\(\s*\d+\s*(kg|l)\s*\)\s*$/i, '').trim();

// Kết quả cuộc gọi. done: dòng được gạch khi có note; retry: không nghe lần đầu thì xuống cuối gọi lại một lần.
export const RESULTS = {
  co_don: { name: 'Có đơn', done: true },
  hen_lay: { name: 'Hẹn lấy', done: true, follow: true },
  bao_gia: { name: 'Đã báo giá', done: true },
  chua_can: { name: 'Chưa cần', done: true, reasons: true },
  khong_nghe: { name: 'Không nghe', retry: true },
  ngung_ban: { name: 'Ngừng bán hoặc sai số', done: true, stop: true },
  chuyen_nguoi: { name: 'Khách đã chuyển người phụ trách', done: true },
};
export const NO_REASONS = { con_hang: 'Còn hàng', gia_cao: 'Giá cao hơn nơi khác', cho_ct: 'Chờ chương trình', thieu_von: 'Thiếu vốn', khac: 'Khác' };
export const MIN_NOTE = 8;
const LAZY = /^(ok|oke|okay|da goi|đã gọi|goi roi|gọi rồi|xong|k|ko|không|khong|\.+|-+)$/i;

// Hồ sơ mua hàng của từng khách từ các đơn (cũ trước mới sau)
export function profiles(orders, today) {
  const t = dayNum(today);
  const map = new Map();
  for (const o of orders) {
    if (o.retail) continue;
    let p = map.get(o.cKey);
    if (!p) { p = { key: o.cKey, name: o.cust, days: new Set(), net: 0, net30: 0, netPrev30: 0, items: new Map(), recent: new Set(), last: '', lastStaff: '' }; map.set(o.cKey, p); }
    const age = t - dayNum(o.date);
    p.days.add(o.date); p.net += o.net; p.name = o.cust; p.last = o.date; p.lastStaff = o.staff;
    if (age < 30) p.net30 += o.net; else if (age < 60) p.netPrev30 += o.net;
    for (const l of o.lines) {
      if (l.free || l.outdoor || !l.qty) continue;
      let it = p.items.get(l.pKey);
      if (!it) { it = { key: l.pKey, name: l.name, times: 0, qty: 0, last: '' }; p.items.set(l.pKey, it); }
      it.times++; it.qty += l.qty; it.last = o.date; it.name = l.name;
      if (age < 14) p.recent.add(l.pKey);
    }
  }
  for (const p of map.values()) {
    const days = [...p.days].sort();
    const gaps = days.slice(1).map((d, i) => dayNum(d) - dayNum(days[i]));
    p.times = days.length;
    p.cadence = gaps.length >= 2 ? Math.max(1, Math.round(median(gaps))) : null; // nhịp = khoảng cách giữa các lần lấy, lấy số ở giữa
    p.since = t - dayNum(p.last);
    p.top = [...p.items.values()].sort((a, b) => b.times - a.times || b.qty - a.qty).slice(0, 5);
  }
  return map;
}

// Điểm khả năng lấy hàng; null = không đưa vào việc hôm nay
export function score(p, hist = []) {
  if (p.since <= 2) return null; // vừa có đơn trong 2 ngày
  const lastRes = hist.at(-1);
  if (hist.some((h) => h.result === 'ngung_ban')) return null;
  let s = 0;
  if (p.cadence) s += Math.max(-20, Math.min(60, (p.since / p.cadence - 0.7) * 40));
  else if (p.since >= 20 && p.since <= 120) s += 15;
  s += Math.min(p.times, 24) * 1.5;
  s += Math.log10(p.net / 1e6 + 1) * 10;
  if (p.netPrev30 > 0 && p.net30 < p.netPrev30 * 0.5) s += 15; // đang giảm mua
  if (lastRes && lastRes.result === 'chua_can' && p.today - dayNum(lastRes.day) < 3) s -= 40;
  return Math.round(s * 10) / 10;
}

// Câu gợi ý kiểu Zalo AI: "Đã 18 ngày không nhập hàng, thường 12 ngày lấy một lần. Hay lấy: … Mời lấy …"
export function reason(p) {
  const parts = [];
  parts.push(p.cadence ? `Đã ${p.since} ngày không nhập hàng, thường ${p.cadence} ngày lấy một lần.` : `Đã ${p.since} ngày không nhập hàng, 6 tháng nay lấy ${p.times} lần (chưa đủ lịch sử để tính nhịp).`);
  if (p.top.length) parts.push(`Đại lý hay lấy ${p.top.slice(0, 3).map((x) => `${short(x.name)} (${x.times} lần)`).join(', ')}.`);
  if (p.netPrev30 > 0 && p.net30 < p.netPrev30 * 0.5) parts.push(`30 ngày nay ${p.net30 ? 'lấy ' + tr(p.net30) : 'chưa lấy'}, 30 ngày trước lấy ${tr(p.netPrev30)}.`);
  const invite = p.top.filter((x) => !p.recent.has(x.key)).slice(0, 2);
  if (invite.length) parts.push(`Mời lấy ${invite.map((x) => short(x.name)).join(' hoặc ')}.`);
  return parts.join(' ');
}

const itemOf = (p, sc) => ({
  id: p.key, name: p.name, score: sc, reason: reason(p), last: p.last, since: p.since, cadence: p.cadence, times: p.times,
  products: p.top.slice(0, 3).map((x) => ({ name: x.name, times: x.times, qty: x.qty, last: x.last })),
  status: 'todo', tries: 0,
});

export class Calls {
  constructor(dir) { this.dir = dir; fs.mkdirSync(dir, { recursive: true }); }
  udir(u) { if (!/^[a-z0-9._@-]{1,60}$/i.test(u)) throw Error('Tên không hợp lệ'); return path.join(this.dir, u); }
  read(f, dflt) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return dflt; } }
  write(f, data) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(data), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); }
  dayFile(u, day) { if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw Error('Ngày không hợp lệ'); return path.join(this.udir(u), day + '.json'); }
  getDay(u, day) { return this.read(this.dayFile(u, day), null); }
  saveDay(u, day, d) { this.write(this.dayFile(u, day), d); }
  log(u) { return this.read(path.join(this.udir(u), 'log.json'), {}); }
  saveLog(u, l) { this.write(path.join(this.udir(u), 'log.json'), l); }
  days(u) { try { return fs.readdirSync(this.udir(u)).map((f) => /^(\d{4}-\d{2}-\d{2})\.json$/.exec(f)?.[1]).filter(Boolean).sort(); } catch { return []; } }

  // Dựng (hoặc bổ sung) việc trong ngày cho một người. Việc đã có giữ nguyên thứ tự và note; khách mới có đơn hôm nay tự gạch.
  build(u, { day, orders, owned, quota = DEFAULT_QUOTA, dataAt = 0 }) {
    const pf = profiles(orders, day);
    const log = this.log(u);
    const t = dayNum(day);
    const cur = this.getDay(u, day) || { day, built: Date.now(), items: [] };
    const have = new Set(cur.items.map((x) => x.id));
    // Hẹn lấy đến ngày, việc hôm trước chưa xong: đưa lên đầu (giữ lịch sử trên cùng thẻ)
    const carry = [];
    const prevDay = this.days(u).filter((d) => d < day).at(-1);
    const prev = prevDay ? this.getDay(u, prevDay) : null;
    for (const [k, hist] of Object.entries(log)) {
      if (!owned.has(k) || have.has(k)) continue;
      const h = hist.at(-1);
      if (h?.follow && h.follow <= day && dayNum(day) - dayNum(h.follow) <= 7 && pf.get(k) && pf.get(k).last < h.day) carry.push({ k, why: `Hẹn lấy ngày ${h.follow.split('-').reverse().join('/')}${h.product ? `: ${h.product}` : ''}.` });
    }
    if (prev) for (const x of prev.items) if (!x.done && !x.auto && owned.has(x.id) && !have.has(x.id) && !carry.some((c) => c.k === x.id)) carry.push({ k: x.id, why: `Hôm ${prevDay.split('-').reverse().join('/')} chưa gọi xong.`, from: x });
    for (const c of carry) {
      const p = pf.get(c.k); if (!p) continue;
      p.today = t;
      const it = itemOf(p, 999);
      it.carry = c.why; it.history = c.from?.history || [];
      cur.items.push(it); have.add(c.k);
    }
    // Chấm điểm phần còn lại
    const scored = [];
    for (const k of owned) {
      if (have.has(k)) continue;
      const p = pf.get(k); if (!p) continue;
      p.today = t;
      const sc = score(p, log[k] || []);
      if (sc != null) scored.push([p, sc]);
    }
    scored.sort((a, b) => b[1] - a[1]);
    const room = Math.max(0, quota - cur.items.filter((x) => !x.extra).length);
    for (const [p, sc] of scored.slice(0, room)) { cur.items.push(itemOf(p, sc)); have.add(p.key); }
    // Khách vừa có đơn hôm nay (số dán trong ngày): tự ghi Đã có đơn và gạch đi, note nhân viên vẫn giữ
    for (const x of cur.items) {
      if (!owned.has(x.id) && !x.done) { x.done = true; x.auto = 'Khách đã chuyển người giữ'; x.status = 'done'; continue; } // đảo tuyến hoặc anh giao lại
      const p = pf.get(x.id);
      if (p && p.last >= day && !x.done) { x.done = true; x.auto = 'Đã có đơn'; x.status = 'done'; }
    }
    cur.dataAt = dataAt || cur.dataAt || 0; cur.quota = quota; cur.updated = Date.now();
    this.saveDay(u, day, cur);
    return cur;
  }

  // Ghi kết quả một cuộc gọi
  result(u, day, id, b) {
    const d = this.getDay(u, day);
    const x = d?.items.find((i) => i.id === id);
    if (!x) throw Error('Không thấy việc này trong danh sách hôm nay');
    const r = RESULTS[b.result];
    if (!r) throw Error('Chọn kết quả cuộc gọi');
    const note = String(b.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 600);
    if (note.length < MIN_NOTE || LAZY.test(note)) throw Error('Ghi khách nói gì, ít nhất một câu');
    const rec = { at: Date.now(), day, result: b.result, note };
    if (r.reasons) { if (!NO_REASONS[b.why]) throw Error('Chọn lý do khách chưa cần'); rec.why = b.why; if (b.why === 'gia_cao') { const pr = String(b.price ?? '').replace(/[^\d]/g, ''); if (!pr) throw Error('Ghi giá nơi khác khách báo'); rec.price = +pr; } }
    if (r.follow) { if (!/^\d{4}-\d{2}-\d{2}$/.test(b.follow || '') || b.follow <= day) throw Error('Chọn ngày hẹn lấy (sau hôm nay)'); rec.follow = b.follow; rec.product = String(b.product ?? '').trim().slice(0, 120); }
    x.history = [...(x.history || []), rec].slice(-10);
    x.tries = (x.tries || 0) + 1;
    x.result = b.result; x.note = note; x.called = rec.at;
    if (r.retry && x.tries < 2) { x.status = 'retry'; x.done = false; }
    else if (r.retry) { x.status = 'unreachable'; x.done = true; }
    else { x.status = r.follow ? 'later' : 'done'; x.done = true; }
    d.updated = Date.now();
    this.saveDay(u, day, d);
    const log = this.log(u);
    log[id] = [...(log[id] || []), rec].slice(-20);
    this.saveLog(u, log);
    return x;
  }

  // Bảng của quản trị: mỗi người một dòng
  summary(d) {
    const items = d?.items || [];
    const s = { total: items.length, called: 0, done: 0, auto: 0, co_don: 0, hen_lay: 0, khong_nghe: 0, chua_can: 0 };
    for (const x of items) {
      if (x.called) s.called++;
      if (x.done) s.done++;
      if (x.auto) s.auto++;
      for (const h of x.history || []) if (s[h.result] !== undefined) s[h.result]++;
    }
    return s;
  }
}

// Bộ lọc theo sản phẩm: nhà nào hay lấy mã/nhóm/hãng này
export function byProduct(orders, q, today, owned) {
  const needle = String(q || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (needle.length < 2) return [];
  const map = new Map();
  for (const o of orders) {
    if (o.retail || (owned && !owned.has(o.cKey))) continue;
    for (const l of o.lines) {
      if (l.free || l.outdoor || !l.pKey.includes(needle)) continue;
      let x = map.get(o.cKey);
      if (!x) { x = { key: o.cKey, name: o.cust, times: 0, qty: 0, last: '', days: new Set() }; map.set(o.cKey, x); }
      x.days.add(o.date); x.qty += l.qty; x.last = o.date > x.last ? o.date : x.last; x.name = o.cust;
    }
  }
  const t = dayNum(today);
  return [...map.values()].map((x) => {
    const days = [...x.days].sort(); const gaps = days.slice(1).map((d, i) => dayNum(d) - dayNum(days[i]));
    const cadence = gaps.length >= 2 ? Math.round(median(gaps)) : null;
    const since = t - dayNum(x.last);
    return { key: x.key, name: x.name, times: days.length, qty: x.qty, last: x.last, since, cadence, overdue: !!cadence && since > cadence };
  }).sort((a, b) => b.times - a.times || b.qty - a.qty).slice(0, 300);
}

// Bộ lọc theo khách: nhà này hay lấy gì, và mã cùng vùng (cùng người phụ trách) bán chạy mà nhà này chưa lấy
export function byCustomer(orders, key, today, peers) {
  const pf = profiles(orders, today);
  const p = pf.get(key);
  if (!p) return null;
  const t = dayNum(today);
  const items = [...p.items.values()].sort((a, b) => b.times - a.times || b.qty - a.qty).map((x) => ({ name: x.name, times: x.times, qty: x.qty, last: x.last, since: t - dayNum(x.last) }));
  const byMonth = {};
  for (const o of orders) if (o.cKey === key) { const m = o.date.slice(0, 7); (byMonth[m] ||= { month: m, net: 0, qty: 0, orders: 0 }); byMonth[m].net += o.net; byMonth[m].qty += o.qty; byMonth[m].orders++; }
  let missing = [];
  if (peers?.size) {
    const cnt = new Map();
    for (const o of orders) {
      if (o.cKey === key || !peers.has(o.cKey) || t - dayNum(o.date) > 60) continue;
      for (const l of o.lines) if (!l.free && !l.outdoor && !p.items.has(l.pKey)) { const c = cnt.get(l.pKey) || { name: l.name, shops: new Set(), qty: 0 }; c.shops.add(o.cKey); c.qty += l.qty; cnt.set(l.pKey, c); }
    }
    missing = [...cnt.values()].map((c) => ({ name: c.name, shops: c.shops.size, qty: c.qty })).filter((c) => c.shops >= 2).sort((a, b) => b.shops - a.shops || b.qty - a.qty).slice(0, 5);
  }
  return { key, name: p.name, times: p.times, cadence: p.cadence, since: p.since, last: p.last, net: p.net, items: items.slice(0, 30), months: Object.values(byMonth).sort((a, b) => (a.month < b.month ? 1 : -1)).slice(0, 6), missing };
}
