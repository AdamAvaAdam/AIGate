// Việc gọi hàng hằng ngày (0.45.0, quy tắc 0.47.0, Thu nợ 0.48.0): mỗi nhân viên ~50 cuộc gọi, xếp theo nhịp lấy hàng, cân thêm thời tiết và mùa vụ tỉnh của khách,
// tính từ số bán hàng anh dán (lib/sales.mjs). Mỗi việc: gọi xong chọn kết quả + ghi note thì dòng được gạch đi.
// Dữ liệu: DATA_DIR/calls/<tên đăng nhập>/<YYYY-MM-DD>.json (việc trong ngày) và log.json (kết quả các lần gọi mỗi khách).
import { FileCallStore } from './gvstore.mjs';

export const DEFAULT_QUOTA = 50;
export const HISTORY_DAYS = 180;
export const VISIT_GAP = 3, MIN_VISITS = 3, MIN_SPAN = 30, MIN_CADENCE = 3;
export const DUE_AT = 0.8; // vào danh sách khi đã qua 80% nhịp
export const NO_CADENCE_DAYS = 30; // khách chưa đủ 3 lần lấy: chỉ gọi khi đã 30 ngày chưa lấy
export const BONUS = { wx: 30, season: 20, drop: 15 };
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
  hen_tra: { name: 'Hẹn trả nợ', done: true, pay: true, debt: true },
  da_tra: { name: 'Khách báo đã trả', done: true, debt: true },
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
    // Lần lấy: các đơn cách ngày bắt đầu lần lấy dưới VISIT_GAP ngày gộp thành một lần (đại lý lên nhiều đơn sát nhau)
    const visits = [];
    for (const d of days) if (!visits.length || dayNum(d) - dayNum(visits.at(-1)) >= VISIT_GAP) visits.push(d);
    const gaps = visits.slice(1).map((d, i) => dayNum(d) - dayNum(visits[i]));
    p.times = visits.length;
    p.first = days[0];
    // Nhịp = số ngày ở giữa trong các khoảng cách giữa hai lần lấy; cần ít nhất 3 lần lấy và 30 ngày số liệu, không dưới 3 ngày
    p.cadence = visits.length >= MIN_VISITS && t - dayNum(days[0]) >= MIN_SPAN ? Math.max(MIN_CADENCE, Math.round(median(gaps))) : null;
    p.since = t - dayNum(p.last);
    p.top = [...p.items.values()].sort((a, b) => b.times - a.times || b.qty - a.qty).slice(0, 5);
  }
  return map;
}

// Thời tiết và mùa vụ ở tỉnh của khách (máy chủ đưa vào qua ctx):
//   ctx.wx: [{ type: 'nong'|'ret'|'mua', text, words: ['điều hòa', 'quạt'] }]  — câu thời tiết và các mặt hàng hợp thời tiết đó
//   ctx.season: 'Hưng Yên đang mùa lúa vụ xuân, đến hết tháng 6' hoặc ''
const loose = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
export function weatherFit(p, ctx = {}) {
  for (const h of ctx.wx || []) {
    const words = (h.words || []).map(loose).filter((w) => w.length >= 3);
    const items = [...p.items.values()].filter((it) => words.some((w) => loose(it.name).includes(w))).sort((a, b) => b.times - a.times);
    if (items.length) return { ...h, items };
  }
  return null;
}
const dropping = (p) => p.netPrev30 > 0 && p.net30 < p.netPrev30 * 0.5;

// Điểm ưu tiên; null = không đưa vào việc hôm nay.
// Khách tính được nhịp: điểm 80 đến 400 theo số lần quá nhịp (qua 80% nhịp mới vào), cộng thời tiết 30, mùa vụ 20, đang giảm mua 15.
// Khách chưa đủ lịch sử: chỉ khi đã 30 ngày chưa lấy, điểm luôn dưới 80 nên đứng sau mọi khách đến nhịp.
// Số lần lấy và tiền mua không vào điểm, chỉ dùng xếp khi bằng điểm.
export function score(p, hist = [], ctx = {}) {
  if (p.since <= 2) return null; // vừa có đơn trong 2 ngày
  if (hist.some((h) => h.result === 'ngung_ban')) return null;
  const lastRes = hist.at(-1);
  if (lastRes && lastRes.result === 'chua_can' && p.today != null && p.today - dayNum(lastRes.day) < 3) return null; // vừa báo chưa cần: 3 ngày chưa gọi lại
  const bonus = (weatherFit(p, ctx) ? BONUS.wx : 0) + (ctx.season ? BONUS.season : 0) + (dropping(p) ? BONUS.drop : 0);
  let s;
  if (p.cadence) {
    const r = p.since / p.cadence;
    if (r < DUE_AT) return null;
    s = Math.min(r, 4) * 100 + bonus;
  } else {
    if (p.since < NO_CADENCE_DAYS) return null;
    s = (Math.min(p.since, 180) / 180) * 40 + bonus * 0.5;
  }
  return Math.round(s * 10) / 10;
}
export const byPriority = (a, b) => b[1] - a[1] || b[0].times - a[0].times || b[0].net - a[0].net;

// Câu gợi ý kiểu Zalo AI: "Đã 9 ngày chưa nhập hàng, thường 7 ngày lấy một lần. Hay lấy … Hưng Yên nắng nóng từ thứ Sáu."
export function reason(p, ctx = {}) {
  const parts = [];
  parts.push(p.cadence ? `Đã ${p.since} ngày chưa nhập hàng, thường ${p.cadence} ngày lấy một lần.` : `Đã ${p.since} ngày chưa nhập hàng, 6 tháng nay lấy ${p.times} lần (chưa đủ để tính nhịp).`);
  if (p.top.length) parts.push(`Hay lấy ${p.top.slice(0, 2).map((x) => `${short(x.name)} (${x.times} lần)`).join(', ')}.`);
  if (dropping(p)) parts.push(`30 ngày nay ${p.net30 ? 'lấy ' + tr(p.net30) : 'chưa lấy'}, 30 ngày trước lấy ${tr(p.netPrev30)}.`);
  const fit = weatherFit(p, ctx);
  if (fit) parts.push(fit.text + '.');
  if (ctx.season) parts.push(ctx.season + '.');
  return parts.join(' ');
}
// Bỏ phần đầu giống nhau của tên thứ hai: "Máy giặt Toshiba AW-A" hoặc "Máy giặt Toshiba AW-B" → "… hoặc AW-B"
function joinNames(names) {
  if (names.length < 2) return names.join('');
  const a = names[0].split(' '), b = names[1].split(' ');
  let k = 0; while (k < a.length - 1 && k < b.length - 1 && a[k] === b[k]) k++;
  return `${names[0]} hoặc ${b.slice(k).join(' ')}`;
}
// Dòng mời lấy (in đậm, dòng riêng): mặt hàng hay lấy mà 14 ngày nay chưa lấy, mặt hàng hợp thời tiết lên trước
export function invite(p, ctx = {}) {
  const fit = weatherFit(p, ctx);
  const pool = [...(fit ? fit.items.slice(0, 2) : []), ...p.top];
  const out = [];
  for (const x of pool) if (!p.recent.has(x.key) && !out.some((o) => o.key === x.key)) out.push(x);
  const names = out.slice(0, 2).map((x) => short(x.name));
  return names.length ? `Mời lấy: ${joinNames(names)}` : '';
}

const itemOf = (p, sc, ctx = {}) => ({
  id: p.key, name: p.name, score: sc, reason: reason(p, ctx), invite: invite(p, ctx), last: p.last, since: p.since, cadence: p.cadence, times: p.times,
  products: p.top.slice(0, 3).map((x) => ({ name: x.name, times: x.times, qty: x.qty, last: x.last })),
  status: 'todo', tries: 0,
});

// Thu nợ (0.48.0): dòng nhắc nợ in đậm và tin Zalo soạn sẵn. d = debtOf() của lib/whsync.mjs
const dm = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '');
const vnd = (n) => Math.round(n).toLocaleString('vi-VN') + 'đ';
export function debtLine(d) {
  if (!d) return '';
  const parts = [`Nợ ${tr(d.total)}`];
  if (d.overdue > 0) parts.push(`quá hạn ${tr(d.overdue)}, lâu nhất ${d.days} ngày`);
  if (d.soon > 0) parts.push(`${tr(d.soon)} đến hạn ${dm(d.soonDue)}`);
  return 'Nhắc nợ: ' + parts.join(', ');
}
export function debtReason(d) {
  if (!d?.oldest) return '';
  const o = d.oldest;
  return `Chứng từ cũ nhất còn nợ ${o.no || ''}${o.date ? ` ngày ${dm(o.date)}` : ''}${o.due ? `, hạn ${dm(o.due)}` : ''}${d.docs > 1 ? `, tất cả ${d.docs} chứng từ` : ''}.`.replace(/\s+/g, ' ');
}
export function debtZalo(name, d) {
  const amt = d.overdue > 0 ? d.overdue : d.soon;
  const when = d.overdue > 0 ? 'đã đến hạn thanh toán' : `đến hạn ngày ${dm(d.soonDue)}`;
  return `NPP Hương Anh kính chào Quý Đối Tác ${name}. Khoản công nợ ${vnd(amt)} ${when}, Quý Đối Tác sắp xếp thanh toán giúp bên em trong tuần này ạ. Nếu đã chuyển khoản, Quý Đối Tác báo em để em đối chiếu. Em cảm ơn ạ.`;
}
const debtPart = (name, d) => (d ? { total: d.total, overdue: d.overdue, soon: d.soon, soonDue: d.soonDue, days: d.days, docs: d.docs, oldest: d.oldest, line: debtLine(d), why: debtReason(d), zalo: debtZalo(name, d) } : null);
const debtOnly = (k, x, why = '') => ({ id: k, name: x.name, score: 0, reason: '', invite: '', last: x.last || '', since: null, cadence: null, times: 0, products: [], status: 'todo', tries: 0, kind: 'no', debt: debtPart(x.name, x.debt), ...(why ? { carry: why } : {}) });

export class Calls {
  // store: nơi lưu (lib/gvstore.mjs) — mặc định file JSON trong `dir`, máy chủ dùng SQLite khi có
  constructor(dir, store) { this.st = store || new FileCallStore(dir); }
  check(u, day) { if (!/^[a-z0-9._@-]{1,60}$/i.test(u)) throw Error('Tên không hợp lệ'); if (day !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw Error('Ngày không hợp lệ'); }
  getDay(u, day) { this.check(u, day); return this.st.getDay(u, day); }
  saveDay(u, day, d) { this.check(u, day); this.st.putDay(u, day, d); }
  log(u) { this.check(u); return this.st.getLog(u); }
  saveLog(u, l) { this.check(u); this.st.putLog(u, l); }
  days(u) { this.check(u); return this.st.days(u); }

  // Dựng (hoặc bổ sung) việc trong ngày cho một người. Việc đã có giữ nguyên thứ tự và note; khách mới có đơn hôm nay tự gạch.
  // debtFor(k) → { name, last, debt: debtOf(...) } hoặc null; dueDebt(d) → có vào việc Thu nợ hôm nay không
  build(u, { day, orders, owned, quota = DEFAULT_QUOTA, dataAt = 0, ctxFor = () => ({}), debtFor = () => null, dueDebt = () => false }) {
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
    // Hẹn trả nợ đến ngày mà nợ chưa giảm: đưa lên đầu (đối chiếu hôm sau)
    for (const [k, hist] of Object.entries(log)) {
      if (!owned.has(k) || have.has(k) || carry.some((c) => c.k === k)) continue;
      const h = hist.at(-1);
      if (h?.result !== 'hen_tra' || !h.payBy || h.payBy > day || dayNum(day) - dayNum(h.payBy) > 7) continue;
      const x = debtFor(k); if (!x?.debt || x.debt.total <= 0) continue;
      if (h.debt && x.debt.total < h.debt * 0.98) continue; // nợ đã giảm
      carry.push({ k, why: `Hẹn trả nợ ngày ${h.payBy.split('-').reverse().join('/')}, nợ chưa giảm.`, debtOnly: !pf.get(k) });
    }
    for (const c of carry) {
      const p = pf.get(c.k);
      const dx = debtFor(c.k);
      if (!p) { if (dx?.debt && dueDebt(dx.debt)) { const it = debtOnly(c.k, dx, c.why); it.history = c.from?.history || []; cur.items.push(it); have.add(c.k); } continue; }
      p.today = t;
      const it = itemOf(p, 999, ctxFor(c.k, p));
      it.carry = c.why; it.history = c.from?.history || [];
      if (dx?.debt && dueDebt(dx.debt)) { it.debt = debtPart(p.name, dx.debt); it.kind = 'ca_hai'; }
      cur.items.push(it); have.add(c.k);
    }
    // Chấm điểm phần còn lại
    const scored = [];
    for (const k of owned) {
      if (have.has(k)) continue;
      const p = pf.get(k); if (!p) continue;
      p.today = t;
      const ctx = ctxFor(k, p);
      const sc = score(p, log[k] || [], ctx);
      if (sc != null) scored.push([p, sc, ctx]);
    }
    scored.sort(byPriority);
    // Thu nợ xếp trước gọi hàng, tính chung trong chỉ tiêu (anh chốt 31/12): quá hạn lâu nhất trước, rồi số tiền
    const debtors = [];
    for (const k of owned) {
      if (have.has(k)) continue;
      const x = debtFor(k);
      if (x?.debt && dueDebt(x.debt)) debtors.push([k, x]);
    }
    debtors.sort((a, b) => b[1].debt.days - a[1].debt.days || b[1].debt.overdue - a[1].debt.overdue || b[1].debt.total - a[1].debt.total);
    let room = Math.max(0, quota - cur.items.filter((x) => !x.extra).length);
    const callOf = new Map(scored.map((r) => [r[0].key, r]));
    for (const [k, x] of debtors.slice(0, room)) {
      const r = callOf.get(k);
      // Khách vừa nợ vừa đến lượt gọi hàng: gộp một việc, nhắc nợ trước, mời lấy hàng sau
      const it = r ? { ...itemOf(r[0], r[1], r[2]), kind: 'ca_hai', debt: debtPart(r[0].name, x.debt) } : debtOnly(k, x);
      cur.items.push(it); have.add(k);
    }
    room = Math.max(0, quota - cur.items.filter((x) => !x.extra).length);
    for (const [p, sc, ctx] of scored.filter((r) => !have.has(r[0].key)).slice(0, room)) { cur.items.push(itemOf(p, sc, ctx)); have.add(p.key); }
    // Khách vừa có đơn hôm nay (số dán trong ngày): tự ghi Đã có đơn và gạch đi, note nhân viên vẫn giữ
    for (const x of cur.items) {
      if (!owned.has(x.id) && !x.done) { x.done = true; x.auto = 'Khách đã chuyển người giữ'; x.status = 'done'; continue; } // đảo tuyến hoặc anh giao lại
      // Số nợ mới nhất cho việc chưa xong; việc chỉ thu nợ mà khách đã trả hết thì tự gạch
      if (!x.done && x.debt) {
        const dx = debtFor(x.id);
        if (dx?.debt && dx.debt.total > 0) x.debt = debtPart(x.name, dx.debt);
        else if (x.kind === 'no') { x.done = true; x.auto = 'Đã trả nợ'; x.status = 'done'; continue; }
        else { delete x.debt; x.kind = undefined; }
      }
      const p = pf.get(x.id);
      if (p && p.last >= day && !x.done && x.kind !== 'no' && !x.debt) { x.done = true; x.auto = 'Đã có đơn'; x.status = 'done'; }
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
    if (r.debt && !x.debt) throw Error('Khách này không có việc thu nợ hôm nay');
    if (r.pay) { if (!/^\d{4}-\d{2}-\d{2}$/.test(b.payBy || '') || b.payBy < day) throw Error('Chọn ngày khách hẹn trả'); rec.payBy = b.payBy; }
    if (x.debt) rec.debt = x.debt.total; // số nợ lúc gọi, để hôm sau đối chiếu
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
    const s = { total: items.length, called: 0, done: 0, auto: 0, co_don: 0, hen_lay: 0, khong_nghe: 0, chua_can: 0, thu_no: 0, hen_tra: 0, da_tra: 0 };
    for (const x of items) {
      if (x.debt) s.thu_no++;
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
