// Lịch mùa vụ theo tỉnh (0.37.0)
// Mỗi tỉnh cũ có vài dòng cây trồng, vật nuôi chính kèm tháng thu hoạch (lúc bà con bán được, có tiền).
// Người được gán tỉnh thấy dòng nhắc cạnh ô thời tiết khi tỉnh sắp vào mùa (báo trước 2 đến 3 tuần) hoặc đang trong mùa.
// Chỉ so ngày với tháng, không gọi AI, không gọi mạng. Bảng nằm trên máy chủ, quản trị sửa trong Quản trị → Vùng & thời tiết → Mùa vụ.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PROVINCE, cleanCodes } from './weather.mjs';
import { DEFAULT_ROWS } from './season-data.mjs';

export const DEFAULTS = {
  on: true, leadDays: 21, unsure: true, maxLines: 3,
  tipIn: 'Bà con đang có tiền, hợp để gọi đại lý.',
  tipSoon: 'Nên chào hàng sớm để đại lý nhập trước mùa.',
};
const TZ_MS = 7 * 3600000;
const DAY = 86400000;
const vnToday = (ms) => new Date(ms + TZ_MS).toISOString().slice(0, 10);
const clip = (s, n) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const month = (v) => { const n = Math.round(+v); return n >= 1 && n <= 12 ? n : null; };

export function defaultRows() {
  return DEFAULT_ROWS.map(([id, prov, crop, from, to, note, src, url, sure]) => ({ id, prov, crop, from, to, note, src, url, sure: !!sure }));
}
// Số tháng của mùa, tính cả tháng đầu và cuối (10 → 1 là 4 tháng). 12 = quanh năm.
export const spanMonths = (from, to) => ((to - from + 12) % 12) + 1;
export const yearRound = (r) => spanMonths(r.from, r.to) >= 12;
export const inMonths = (m, from, to) => (from <= to ? m >= from && m <= to : m >= from || m <= to);
export const monthsLabel = (r) => (yearRound(r) ? 'quanh năm' : r.from === r.to ? `tháng ${r.from}` : `tháng ${r.from} đến ${r.to}`);

// Trạng thái của một dòng vào ngày `today` (YYYY-MM-DD, giờ Việt Nam):
//   in   → đang trong mùa (tháng hiện tại nằm trong khoảng), kèm số ngày đến hết mùa
//   soon → còn từ 1 đến leadDays ngày nữa là sang ngày 1 của tháng bắt đầu
//   null → ngoài mùa, hoặc quanh năm (không nhắc vì ngày nào cũng đúng)
export function rowStatus(r, today, leadDays = DEFAULTS.leadDays) {
  if (!r || yearRound(r)) return null;
  const y = +today.slice(0, 4), m = +today.slice(5, 7), t = Date.parse(today + 'T00:00:00Z');
  if (inMonths(m, r.from, r.to)) {
    // cuối mùa: ngày cuối của tháng `to`, năm nay hoặc năm sau nếu mùa vắt qua Tết dương
    const endY = r.from <= r.to || m <= r.to ? y : y + 1;
    const end = Date.UTC(endY, r.to, 0); // ngày 0 của tháng sau = ngày cuối tháng `to`
    const startY = r.from <= r.to || m >= r.from ? y : y - 1;
    return { state: 'in', daysLeft: Math.round((end - t) / DAY), firstMonth: m === r.from && startY === y };
  }
  let start = Date.UTC(y, r.from - 1, 1);
  if (start <= t) start = Date.UTC(y + 1, r.from - 1, 1);
  const days = Math.round((start - t) / DAY);
  return days >= 1 && days <= leadDays ? { state: 'soon', days } : null;
}

const lc = (s) => { const t = String(s || ''); return t ? t[0].toLowerCase() + t.slice(1) : t; };
const names = (l) => (l.length > 3 ? `${l.slice(0, 3).join(', ')} và ${l.length - 3} tỉnh khác` : l.length > 1 ? `${l.slice(0, -1).join(', ')} và ${l[l.length - 1]}` : l[0] || '');
const soonWhen = (days) => (days <= 7 ? `còn ${days} ngày` : `còn khoảng ${Math.round(days / 7)} tuần`);

// Dòng nhắc cho một người: gộp các tỉnh cùng cây, cùng trạng thái; sắp vào mùa xếp trước (gần nhất trước), rồi đang mùa.
export function remindersFor(codes, rows, cfg, today) {
  const mine = new Set(cleanCodes(codes));
  const groups = new Map();
  for (const r of rows) {
    if (!mine.has(r.prov) || (!cfg.unsure && !r.sure)) continue;
    const s = rowStatus(r, today, cfg.leadDays); if (!s) continue;
    const key = `${s.state}|${r.crop.toLowerCase()}|${r.from}|${r.to}`;
    if (!groups.has(key)) groups.set(key, { state: s.state, crop: r.crop, from: r.from, to: r.to, days: s.days, daysLeft: s.daysLeft, provs: [], ids: [] });
    const g = groups.get(key);
    if (!g.provs.includes(r.prov)) g.provs.push(r.prov);
    g.ids.push(r.id);
  }
  const list = [...groups.values()].map((g) => {
    const pn = names(cleanCodes(g.provs).map((c) => PROVINCE[c]?.name || c));
    const text = g.state === 'soon'
      ? `${pn} sắp vào mùa ${lc(g.crop)}, ${soonWhen(g.days)}`
      : `${pn} đang mùa ${lc(g.crop)}, đến hết tháng ${g.to}`;
    return { ...g, provs: cleanCodes(g.provs), text, tip: g.state === 'soon' ? cfg.tipSoon : cfg.tipIn };
  });
  list.sort((a, b) => (a.state === b.state ? (a.state === 'soon' ? a.days - b.days : a.daysLeft - b.daysLeft) : a.state === 'soon' ? -1 : 1));
  return list;
}

// Bảng cả năm của các tỉnh một người phụ trách, để mở xem chi tiết
export function calendarFor(codes, rows, cfg, today) {
  return cleanCodes(codes).map((code) => ({
    code, name: PROVINCE[code]?.name || code,
    rows: rows.filter((r) => r.prov === code && (cfg.unsure || r.sure)).map((r) => ({ id: r.id, crop: r.crop, from: r.from, to: r.to, months: monthsLabel(r), note: r.note, sure: r.sure, status: rowStatus(r, today, cfg.leadDays) })),
  }));
}

export function cleanRow(p, id) {
  const prov = String(p.prov || '').trim().toLowerCase();
  if (!PROVINCE[prov]) throw Object.assign(Error('Chưa chọn tỉnh'), { code: 400 });
  const crop = clip(p.crop, 60); if (!crop) throw Object.assign(Error('Chưa ghi cây trồng hoặc vật nuôi'), { code: 400 });
  const from = month(p.from), to = month(p.to);
  if (!from || !to) throw Object.assign(Error('Tháng phải từ 1 đến 12'), { code: 400 });
  let url = clip(p.url, 500);
  if (url && !/^https?:\/\/[^\s"'<>]+$/i.test(url)) throw Object.assign(Error('Link nguồn phải bắt đầu bằng http:// hoặc https://'), { code: 400 });
  return { id, prov, crop, from, to, note: clip(p.note, 200), src: clip(p.src, 120), url, sure: !!p.sure };
}

export class Season {
  constructor(dir) {
    this.dir = dir; fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'season.json');
  }
  read() {
    try { const d = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (Array.isArray(d.rows)) return d; } catch {}
    // Lần đầu: nạp bảng mặc định
    const d = { v: 1, seededAt: Date.now(), cfg: {}, rows: defaultRows() };
    this.write(d); return d;
  }
  write(d) { fs.writeFileSync(this.file + '.tmp', JSON.stringify(d), { mode: 0o600 }); fs.renameSync(this.file + '.tmp', this.file); }
  config() { const c = this.read().cfg || {}; return { ...DEFAULTS, ...c }; }
  rows() { return this.read().rows; }
  saveConfig(p) {
    const d = this.read(), c = { ...(d.cfg || {}) };
    if ('on' in p) c.on = !!p.on;
    if ('unsure' in p) c.unsure = !!p.unsure;
    if ('leadDays' in p) { const n = Math.round(+p.leadDays); if (!(n >= 7 && n <= 45)) throw Object.assign(Error('Báo trước từ 7 đến 45 ngày'), { code: 400 }); c.leadDays = n; }
    if ('maxLines' in p) { const n = Math.round(+p.maxLines); if (!(n >= 1 && n <= 6)) throw Object.assign(Error('Số dòng nhắc từ 1 đến 6'), { code: 400 }); c.maxLines = n; }
    for (const k of ['tipIn', 'tipSoon']) if (k in p) c[k] = clip(p[k], 140);
    d.cfg = c; this.write(d); return this.config();
  }
  upsert(p, by = '') {
    const d = this.read();
    const id = p.id ? String(p.id) : 'u' + crypto.randomBytes(5).toString('hex');
    const i = d.rows.findIndex((r) => r.id === id);
    if (p.id && i < 0) throw Object.assign(Error('Không thấy dòng này, có thể ai đó vừa xóa'), { code: 404 });
    const row = { ...cleanRow(p, id), by: clip(by, 60), at: Date.now() };
    if (i < 0) d.rows.push(row); else d.rows[i] = row;
    this.write(d); return row;
  }
  remove(id) {
    const d = this.read(), i = d.rows.findIndex((r) => r.id === String(id || ''));
    if (i < 0) throw Object.assign(Error('Không thấy dòng này'), { code: 404 });
    const [r] = d.rows.splice(i, 1); this.write(d); return r;
  }
  // Về bảng mặc định: giữ cài đặt, thay toàn bộ dòng
  reset() { const d = this.read(); d.rows = defaultRows(); d.seededAt = Date.now(); this.write(d); return d.rows.length; }
}

// Bản cho một người xem
export function viewFor(codes, s, now = Date.now()) {
  const cfg = s.config(), today = vnToday(now), rows = s.rows();
  const all = remindersFor(codes, rows, cfg, today);
  return { today, leadDays: cfg.leadDays, lines: all.slice(0, cfg.maxLines), more: Math.max(0, all.length - cfg.maxLines), all, calendar: calendarFor(codes, rows, cfg, today) };
}
export { vnToday };
