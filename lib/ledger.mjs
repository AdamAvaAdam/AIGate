// Sổ số liệu theo từng tài khoản: mỗi mẫu báo cáo (vd "Báo cáo bán hàng ngày") × mỗi ngày × từng chỉ tiêu.
// Cổng tự cộng lũy kế, so với hôm qua, gợi ý số điền sẵn — AI không tự nhẩm.
import fs from 'node:fs';
import path from 'node:path';
import { parseNumber } from './calc.mjs';

const norm = (s) => String(s ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').replace(/\s*\((đ|chiếc|%)\)\s*$/i, '').trim();

// So khớp lỏng: bỏ dấu, bỏ ký tự lạ (AI có thể gõ "bao cao ban hang ngay")
const loose = (s) => norm(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim();

export const NOTE_TAGS = ['khach_hang', 'ma_hang', 'xe_giao_hang', 'gio_giac', 'quy_trinh', 'nguoi_lien_he', 'ca_nhan', 'khac'];
// Nhãn kiểu cũ (0.5.x) → tên nhóm
export const LEGACY_TAG = { khach_hang: 'Khách hàng', ma_hang: 'Mã hàng', xe_giao_hang: 'Xe và tuyến giao', gio_giac: 'Giờ giấc', quy_trinh: 'Quy trình', nguoi_lien_he: 'Người liên hệ', ca_nhan: 'Cá nhân', khac: 'Khác' };
const lastUse = (n) => Math.max(n.used || 0, n.at || 0);
// Khóa sổ ghi nhớ chung của một bộ phận (tên đăng nhập không có '@' nên không trùng)
export const deptKeyOf = (dept) => (dept && loose(dept) ? 'bp@' + loose(dept).replace(/ /g, '-') : null);

// Loại chỉ tiêu: trong_ngay (cộng dồn) · thoi_diem (không cộng, so tăng/giảm) · co_dinh (giữ, tự điền lại) · chu (ghi chú)
export function guessKind(name, value) {
  const n = norm(name);
  if (/^(họ tên|người lập|địa bàn|tên kho|thủ kho|ca|kho)\b/.test(n) || /khoán|hạn mức/.test(n)) return 'co_dinh';
  if (/từ đầu tháng|lũy kế|luỹ kế|cuối ngày|đầu ngày|chưa trả|quá hạn|đang tồn|tồn cuối|tồn đầu|nợ khuyến mãi|đã bán hàng tồn|số khách nợ/.test(n)) return 'thoi_diem';
  if (/hôm nay|trong ngày|nhận mới|nhận hôm nay|đã thu|nợ tăng|trả lại|bán hôm nay|xuất|nhập|hủy|bàn giao|quét/.test(n)) return 'trong_ngay';
  if (value !== undefined && parseNumber(value) === null) return 'chu';
  return 'thoi_diem';
}

// "02/12/2026" | "2026-12-02" | "hôm nay" → "2026-12-02"
export function toDay(v, today) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s || s === 'hôm nay' || s === 'hom nay') return today;
  if (s === 'hôm qua' || s === 'hom qua') return shiftDay(today, -1);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/.exec(s);
  if (m) { const y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : today.slice(0, 4); return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  throw Error(`Ngày không hiểu được: "${v}" (dùng dd/mm/yyyy)`);
}
export function shiftDay(day, n) { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const vi = (day) => day.split('-').reverse().join('/');

export class Ledger {
  constructor(dir) { this.dir = dir; fs.mkdirSync(dir, { recursive: true }); }
  file(u) { return path.join(this.dir, u + '.json'); }
  load(u) {
    try { return JSON.parse(fs.readFileSync(this.file(u), 'utf8')); } catch { return { books: {}, notes: [] }; }
  }
  save(u, data) { const f = this.file(u); fs.writeFileSync(f + '.tmp', JSON.stringify(data)); fs.renameSync(f + '.tmp', f); }
  bookKey(data, name) {
    const k = Object.keys(data.books).find((b) => norm(b) === norm(name)) || Object.keys(data.books).find((b) => loose(b) === loose(name));
    return k || String(name || 'Báo cáo').trim().slice(0, 80);
  }

  // Ghi số một ngày. values: {chỉ tiêu: giá trị}. kinds: {chỉ tiêu: loại} (tùy chọn)
  record(u, { book, day, values, kinds = {}, by = 'ai' }, today) {
    const data = this.load(u);
    const key = this.bookKey(data, book);
    const b = (data.books[key] ||= { metrics: {}, days: {} });
    const d = toDay(day, today);
    if (d > shiftDay(today, 1)) throw Error(`Ngày ${vi(d)} ở tương lai.`);
    const prev = b.days[d];
    const entry = { values: { ...(prev?.values || {}) }, at: Date.now(), by, history: [...(prev?.history || [])] };
    if (prev) entry.history.push({ at: prev.at, values: prev.values });
    entry.history = entry.history.slice(-10);
    const changed = [];
    for (const [name0, v] of Object.entries(values || {})) {
      const name = Object.keys(b.metrics).find((m) => norm(m) === norm(name0)) || Object.keys(b.metrics).find((m) => loose(m) === loose(name0)) || String(name0).trim().slice(0, 100);
      if (!name) continue;
      const num = parseNumber(v);
      const val = v === null || v === '' ? null : num !== null ? num : String(v).slice(0, 500);
      b.metrics[name] = kinds[name0] || kinds[name] || b.metrics[name] || guessKind(name, v);
      if (val === null) delete entry.values[name]; else entry.values[name] = val;
      changed.push(name);
    }
    b.days[d] = entry;
    this.save(u, data);
    return { book: key, day: d, replaced: !!prev, changed, warnings: this.check(b, d) };
  }

  // Đối chiếu: lũy kế tháng = lũy kế hôm trước + hôm nay; nợ đầu ngày = nợ cuối hôm trước
  check(b, d) {
    const w = []; const cur = b.days[d]?.values || {};
    const prevDay = Object.keys(b.days).filter((x) => x < d).sort().pop();
    const prev = prevDay ? b.days[prevDay].values : null;
    const find = (vals, re) => { const k = Object.keys(vals || {}).find((m) => re.test(norm(m))); return k ? { k, v: vals[k] } : null; };
    const mtd = find(cur, /doanh thu từ đầu tháng/), dayRev = find(cur, /doanh thu hôm nay/);
    if (mtd && dayRev && typeof mtd.v === 'number' && typeof dayRev.v === 'number') {
      const pm = prev && prevDay.slice(0, 7) === d.slice(0, 7) ? find(prev, /doanh thu từ đầu tháng/) : null;
      if (pm && typeof pm.v === 'number' && Math.abs(pm.v + dayRev.v - mtd.v) > 1) w.push(`Doanh thu từ đầu tháng ${mtd.v.toLocaleString('vi-VN')} ≠ lũy kế ${vi(prevDay)} (${pm.v.toLocaleString('vi-VN')}) + hôm nay (${dayRev.v.toLocaleString('vi-VN')}) = ${(pm.v + dayRev.v).toLocaleString('vi-VN')}. Kiểm tra lại số Bravo.`);
      if (mtd.v < dayRev.v) w.push('Doanh thu từ đầu tháng nhỏ hơn doanh thu hôm nay — có thể nhập nhầm.');
    }
    for (const k of Object.keys(cur)) {
      const n = norm(k);
      if (!/đầu ngày/.test(n) || typeof cur[k] !== 'number' || !prev) continue;
      const pk = Object.keys(prev).find((m) => norm(m) === n.replace('đầu ngày', 'cuối ngày'));
      if (pk && typeof prev[pk] === 'number' && prev[pk] !== cur[k]) w.push(`${k} (${cur[k].toLocaleString('vi-VN')}) khác ${pk} ngày ${vi(prevDay)} (${prev[pk].toLocaleString('vi-VN')}).`);
    }
    return w;
  }

  // Tổng hợp một khoảng ngày (mặc định từ đầu tháng tới ngày den)
  summary(u, { book, from, to, metrics } = {}, today) {
    const data = this.load(u);
    const key = book ? this.bookKey(data, book) : Object.keys(data.books)[0];
    const b = data.books[key];
    if (!b) return { book: key || null, error: 'Chưa có số liệu nào trong sổ.', books: Object.keys(data.books) };
    const to2 = toDay(to || today, today);
    const from2 = from ? toDay(from, today) : to2.slice(0, 8) + '01';
    const days = Object.keys(b.days).filter((d) => d >= from2 && d <= to2).sort();
    const want = metrics && metrics.length ? Object.keys(b.metrics).filter((m) => metrics.some((x) => norm(m).includes(norm(x)))) : Object.keys(b.metrics);
    const out = {};
    for (const m of want) {
      const kind = b.metrics[m];
      const series = days.map((d) => [d, b.days[d].values[m]]).filter(([, v]) => v !== undefined);
      const nums = series.filter(([, v]) => typeof v === 'number');
      const r = { loai: kind, so_ngay_co_so: series.length };
      if (kind === 'trong_ngay') { r.tong = nums.reduce((a, [, v]) => a + v, 0); r.trung_binh_ngay = nums.length ? Math.round(r.tong / nums.length) : null; r.cao_nhat = nums.length ? Math.max(...nums.map((x) => x[1])) : null; }
      const last = series.at(-1), first = series[0];
      if (last) { r.moi_nhat = last[1]; r.ngay_moi_nhat = vi(last[0]); }
      if (kind === 'thoi_diem' && nums.length >= 2) { r.dau_ky = nums[0][1]; r.thay_doi = nums.at(-1)[1] - nums[0][1]; }
      if (nums.length >= 2) r.so_voi_ngay_truoc = nums.at(-1)[1] - nums.at(-2)[1];
      if (first && kind === 'chu') r.cac_ngay = series.slice(-5).map(([d, v]) => `${vi(d)}: ${v}`);
      out[m] = r;
    }
    return { book: key, tu: vi(from2), den: vi(to2), so_ngay: days.length, ngay: days.map(vi), chi_tieu: out };
  }

  // Gợi ý điền sẵn cho ngày d: chỉ tiêu cố định lấy bản gần nhất; "X đầu ngày" = "X cuối ngày" hôm trước
  prefill(u, book, day, today) {
    const data = this.load(u);
    const key = this.bookKey(data, book);
    const b = data.books[key]; if (!b) return { book: key, goi_y: {} };
    const d = toDay(day || today, today);
    const before = Object.keys(b.days).filter((x) => x < d).sort();
    const out = {};
    for (const [m, kind] of Object.entries(b.metrics)) {
      if (kind === 'co_dinh') { for (const x of [...before].reverse()) { const v = b.days[x].values[m]; if (v !== undefined) { out[m] = { gia_tri: v, nguon: `giữ từ ${vi(x)}` }; break; } } }
    }
    const pd = before.at(-1);
    if (pd) for (const m of Object.keys(b.metrics)) {
      const n = norm(m); if (!/đầu ngày/.test(n)) continue;
      const pk = Object.keys(b.days[pd].values).find((x) => norm(x) === n.replace('đầu ngày', 'cuối ngày'));
      if (pk) { out[m] = { gia_tri: b.days[pd].values[pk], nguon: `${pk} ngày ${vi(pd)}` }; continue; }
      // Mẫu bán hàng: Nợ cuối ngày là ô công thức (= đầu + tăng − đã thu) nên sổ tự tính lại
      const pv = b.days[pd].values, get = (re) => { const k = Object.keys(pv).find((x) => re.test(norm(x))); return k && typeof pv[k] === 'number' ? pv[k] : null; };
      const head = n.replace(/\s*đầu ngày$/, '');
      const a = get(new RegExp('^' + head + ' đầu ngày$')), inc = get(new RegExp('^' + head + ' tăng hôm nay$')), paid = get(/^đã thu hôm nay$/);
      if (a !== null && inc !== null && paid !== null) out[m] = { gia_tri: a + inc - paid, nguon: `tính từ ngày ${vi(pd)}: đầu ${a.toLocaleString('vi-VN')} + tăng ${inc.toLocaleString('vi-VN')} − đã thu ${paid.toLocaleString('vi-VN')}` };
    }
    return { book: key, ngay: vi(d), goi_y: out };
  }

  removeDay(u, book, day, today) {
    const data = this.load(u); const key = this.bookKey(data, book);
    const d = toDay(day, today);
    if (!data.books[key]?.days[d]) return false;
    delete data.books[key].days[d]; this.save(u, data); return true;
  }

  // ---- ghi nhớ ----
  // Mỗi điều: {id, text, tag, at, used}. Quá hạn mức → bỏ điều lâu không dùng nhất.
  addNote(u, text, { tag = 'Khác', limit = 500, suggest = '' } = {}) {
    const data = this.load(u); const t = String(text || '').trim().slice(0, 300);
    if (!t) return { notes: data.notes || [], dropped: 0 };
    const now = Date.now();
    let notes = (data.notes || []).filter((n) => norm(n.text) !== norm(t));
    notes.push({ id: now.toString(36) + Math.random().toString(36).slice(2, 5), text: t, tag: String(tag || 'Khác').slice(0, 60), ...(suggest ? { suggest: String(suggest).slice(0, 60) } : {}), at: now, used: now });
    let dropped = 0;
    if (notes.length > limit) {
      const keep = new Set([...notes].sort((a, b) => lastUse(b) - lastUse(a)).slice(0, limit));
      dropped = notes.length - keep.size; notes = notes.filter((n) => keep.has(n));
    }
    data.notes = notes; this.save(u, data); return { notes, dropped };
  }
  removeNote(u, id) { const data = this.load(u); const k = norm(id); data.notes = (data.notes || []).filter((n) => n.id !== id && norm(n.text) !== k && !(k.length >= 4 && norm(n.text).includes(k))); this.save(u, data); return data.notes; }
  // Tìm theo từ khóa (bỏ dấu, khớp từng chữ) + nhãn; điều tìm thấy được đánh dấu "vừa dùng" để lần sau nằm sẵn trong lời dặn
  searchNotes(u, query, { tag, n = 15, touch = true } = {}) {
    const data = this.load(u);
    const words = loose(query).split(' ').filter((w) => w.length >= 2);
    const hits = (data.notes || []).map((x) => {
      if (tag && loose(x.tag) !== loose(tag) && loose(LEGACY_TAG[x.tag] || '') !== loose(tag)) return null;
      const t = loose(x.text);
      const score = words.length ? words.filter((w) => t.includes(w)).length / words.length + (t.includes(words.join(' ')) ? 1 : 0) : 0.01;
      return score > 0 ? { x, score } : null;
    }).filter(Boolean).sort((a, b) => b.score - a.score || lastUse(b.x) - lastUse(a.x)).slice(0, n).map((h) => h.x);
    if (touch && hits.length) { const now = Date.now(); for (const h of hits) h.used = now; this.save(u, data); }
    return hits;
  }
  // Lấy các điều dùng gần nhất vừa ngân sách ký tự
  recentNotes(u, budget) {
    const all = [...(this.load(u).notes || [])].sort((a, b) => lastUse(b) - lastUse(a));
    const out = []; let len = 0;
    for (const n of all) { if (len + n.text.length > budget) break; out.push(n); len += n.text.length + 4; }
    return { shown: out, total: all.length };
  }

  // Đoạn đưa vào lời dặn AI: ghi nhớ + sổ đang có
  context(u, today, deptKey) {
    const data = this.load(u);
    const lines = [];
    const mine = this.recentNotes(u, 5000);
    if (mine.total) lines.push(`Ghi nhớ về người này (${mine.shown.length}/${mine.total} điều dùng gần nhất${mine.total > mine.shown.length ? '; điều cũ hơn thì dùng tim_ghi_nho' : ''}):\n` + mine.shown.map((n) => `- [${LEGACY_TAG[n.tag] || n.tag || 'Khác'}] ${n.text}`).join('\n'));
    if (deptKey) {
      const d = this.recentNotes(deptKey, 3000);
      if (d.total) lines.push(`Ghi nhớ chung của bộ phận (do quản trị nhập, ${d.shown.length}/${d.total} điều${d.total > d.shown.length ? '; còn lại dùng tim_ghi_nho' : ''}):\n` + d.shown.map((n) => `- [${LEGACY_TAG[n.tag] || n.tag || 'Khác'}] ${n.text}`).join('\n'));
    }
    const books = Object.entries(data.books);
    if (books.length) lines.push('Sổ số liệu của người này: ' + books.map(([k, b]) => { const ds = Object.keys(b.days).sort(); return `"${k}" (${ds.length} ngày, gần nhất ${ds.length ? vi(ds.at(-1)) : '—'})`; }).join('; '));
    return lines.join('\n');
  }
}
