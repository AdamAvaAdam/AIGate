// Chấm công (0.54.0): quản trị cao nhất chọn người mình chấm công, tick mỗi ngày X / ½ / P / 0,
// ghi số phút đi muộn, về sớm và lý do. Nhân viên chỉ xem dòng của mình cả tháng và báo sai một ngày (phải ghi lý do rõ).
// Suất ăn trưa tính theo công: ngày đủ (X) là 1 suất; nửa ngày, nghỉ phép, nghỉ không phép không có suất. Chỉ quản trị thấy suất ăn.
import fs from 'node:fs';
import path from 'node:path';

export const MARKS = { X: 'Đi làm đủ', H: 'Nửa ngày', P: 'Nghỉ phép', 0: 'Nghỉ không phép' };
export const MARK_SHORT = { X: '✓', H: '½', P: 'P', 0: '0' }; // 0.54.2: hiện dấu tích, lưu X
export const REPORT_MIN = 10; // lý do báo sai ít nhất 10 ký tự, để "sai" hay "xem lại" không gửi được
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const LOG_MAX = 3000;

export const vnToday = (ms = Date.now()) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
export const daysIn = (month) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const validDay = (d) => DAY_RE.test(String(d || '')) && (() => { const [y, m, dd] = d.split('-').map(Number); return m >= 1 && m <= 12 && dd >= 1 && dd <= daysIn(`${y}-${String(m).padStart(2, '0')}`); })();
export const validMonth = (m) => MONTH_RE.test(String(m || '')) && +m.slice(5) >= 1 && +m.slice(5) <= 12;
const mins = (v) => { const n = Math.round(Number(v) || 0); return n > 0 ? Math.min(n, 600) : 0; };
const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// Tổng một tháng của một người. pPaid: nghỉ phép có tính công không (cài đặt, mặc định không).
export function totals(entries, { pPaid = false } = {}) {
  const t = { full: 0, half: 0, leave: 0, off: 0, cong: 0, meals: 0, late: 0, lateMin: 0, early: 0, earlyMin: 0, marked: 0 };
  for (const e of entries) {
    if (!e) continue;
    if (e.v) t.marked++;
    if (e.v === 'X') { t.full++; t.meals++; }
    else if (e.v === 'H') t.half++;
    else if (e.v === 'P') t.leave++;
    else if (e.v === '0') t.off++;
    if (e.late) { t.late++; t.lateMin += e.late; }
    if (e.early) { t.early++; t.earlyMin += e.early; }
  }
  t.cong = t.full + t.half * 0.5 + (pPaid ? t.leave : 0);
  return t;
}

export class ChamCong {
  constructor(dir) { this.dir = dir; this.file = path.join(dir, 'chamcong.json'); }
  load() {
    let d; try { d = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { d = {}; }
    d.staff ||= []; d.days ||= {}; d.reports ||= []; d.log ||= []; d.pPaid = !!d.pPaid; d.seq ||= 0;
    return d;
  }
  save(d) {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(d), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
  has(u) { return this.load().staff.includes(u); }
  config() { const d = this.load(); return { staff: [...d.staff], pPaid: d.pPaid }; }
  setStaff(list, valid) {
    const d = this.load();
    d.staff = [...new Set((list || []).map(String).filter((u) => !valid || valid(u)))];
    this.save(d); return d.staff;
  }
  setPPaid(v) { const d = this.load(); d.pPaid = !!v; this.save(d); return d.pPaid; }
  // Sửa một hoặc nhiều dòng của một ngày. v rỗng và không có muộn/sớm/ghi chú → xóa ô.
  setDay(day, rows, by) {
    if (!validDay(day)) throw Error('Ngày không hợp lệ');
    const d = this.load();
    const out = [];
    for (const r of rows || []) {
      const u = String(r.u || '');
      if (!d.staff.includes(u)) throw Error(`${u || 'Tài khoản'} chưa có trong danh sách chấm công`);
      let v = r.v === undefined || r.v === null ? '' : String(r.v);
      if (['V', 'v', '✓', '✔'].includes(v)) v = 'X'; // V (0.54.1) hoặc dấu tích (0.54.2) là ngày đủ, lưu mã X
      if (v && !(v in MARKS)) throw Error('Ký hiệu chỉ được ✓, ½, P hoặc 0');
      const e = { v, late: mins(r.late), early: mins(r.early), note: clean(r.note, 200) };
      const prev = d.days[day]?.[u] || null;
      const same = prev && prev.v === e.v && (prev.late || 0) === e.late && (prev.early || 0) === e.early && (prev.note || '') === e.note;
      if (same) { out.push({ u, ...prev }); continue; }
      d.days[day] ||= {};
      if (!e.v && !e.late && !e.early && !e.note) delete d.days[day][u];
      else d.days[day][u] = { ...e, at: Date.now(), by };
      if (!Object.keys(d.days[day]).length) delete d.days[day];
      d.log.push({ day, u, from: prev ? { v: prev.v, late: prev.late || 0, early: prev.early || 0, note: prev.note || '' } : null, to: e, by, at: Date.now() });
      out.push({ u, ...(d.days[day]?.[u] || { v: '' }) });
    }
    if (d.log.length > LOG_MAX) d.log = d.log.slice(-LOG_MAX);
    this.save(d);
    return out;
  }
  // Cả tháng của một người (hoặc mọi người trong danh sách nếu u rỗng)
  month(month, u) {
    if (!validMonth(month)) throw Error('Tháng không hợp lệ');
    const d = this.load(), n = daysIn(month);
    const who = u ? [u] : d.staff;
    return who.map((x) => {
      const days = {};
      for (let i = 1; i <= n; i++) { const k = `${month}-${String(i).padStart(2, '0')}`; if (d.days[k]?.[x]) days[k] = { ...d.days[k][x] }; }
      return { u: x, days, totals: totals(Object.values(days), { pPaid: d.pPaid }) };
    });
  }
  day(day) { if (!validDay(day)) throw Error('Ngày không hợp lệ'); const d = this.load(); return { ...(d.days[day] || {}) }; }
  history(u, day) { return this.load().log.filter((x) => x.u === u && (!day || x.day === day)).slice(-20); }
  // Nhân viên báo sai một ngày: phải có lý do rõ, mỗi ngày một báo đang chờ
  report(u, day, reason, today = vnToday()) {
    const d = this.load();
    if (!d.staff.includes(u)) throw Error('Tài khoản này không có trong danh sách chấm công');
    if (!validDay(day)) throw Error('Ngày không hợp lệ');
    if (day > today) throw Error('Chưa đến ngày này, chưa báo sai được');
    const why = clean(reason, 500);
    if (why.length < REPORT_MIN) throw Error(`Ghi rõ sai chỗ nào và đúng phải là gì (ít nhất ${REPORT_MIN} chữ)`);
    if (d.reports.some((r) => r.u === u && r.day === day && r.status === 'open')) throw Error('Ngày này đã báo sai, đang chờ xem lại');
    const cur = d.days[day]?.[u] || null;
    const r = { id: 'bs' + (++d.seq), u, day, reason: why, was: cur ? { v: cur.v, late: cur.late || 0, early: cur.early || 0 } : null, status: 'open', at: Date.now() };
    d.reports.push(r);
    if (d.reports.length > 1000) d.reports = d.reports.filter((x) => x.status === 'open').concat(d.reports.filter((x) => x.status !== 'open').slice(-500));
    this.save(d); return r;
  }
  // Quản trị xem lại: fixed (đã sửa) hoặc kept (giữ nguyên), kèm lời nhắn
  resolve(id, action, reply, by) {
    if (!['fixed', 'kept'].includes(action)) throw Error('Chọn Đã sửa hoặc Giữ nguyên');
    const d = this.load();
    const r = d.reports.find((x) => x.id === id);
    if (!r) throw Error('Không thấy báo sai này');
    if (r.status !== 'open') throw Error('Báo sai này đã xem rồi');
    r.status = action; r.reply = clean(reply, 300); r.by = by; r.doneAt = Date.now();
    this.save(d); return r;
  }
  reports({ u, month, open } = {}) {
    return this.load().reports.filter((r) => (!u || r.u === u) && (!month || r.day.startsWith(month)) && (!open || r.status === 'open')).sort((a, b) => b.at - a.at);
  }
}
