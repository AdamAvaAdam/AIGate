// Sổ tay khách hàng: mỗi nhân viên một sổ ghi về khách quen (hay lấy gì, giá đã báo, thanh toán, lưu ý…).
// AI đọc sổ khi nhân viên hỏi về khách; người nghỉ thì quản trị chuyển cả sổ sang người thay.
// Dữ liệu: DATA_DIR/customers/<tên đăng nhập>.json — chỉ nằm trên máy chủ (có trong bản sao lưu cuối ngày).
import fs from 'node:fs';
import path from 'node:path';

// Các mục của một khách. Khóa tiếng Việt không dấu dùng chung cho công cụ AI và giao diện.
export const FIELDS = [
  ['khu_vuc', 'Khu vực / địa chỉ'],
  ['lien_he', 'Người liên hệ, số điện thoại'],
  ['hay_lay', 'Hay lấy hàng gì'],
  ['gia_cu', 'Giá đã báo / giá cũ'],
  ['thanh_toan', 'Thanh toán, công nợ'],
  ['luu_y', 'Lưu ý khác'],
];
const KEYS = FIELDS.map(([k]) => k);
export const MAX_CUSTOMERS = 2000; // mỗi sổ
const MAX_FIELD = 600;
const MAX_LOG = 60; // dòng nhật ký giữ lại mỗi khách
const MAX_LOG_TEXT = 400;

const clean = (s, n) => String(s ?? '').normalize('NFC').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, n);
export const looseName = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Bỏ chữ chung chung đầu tên để "Cửa hàng Bình Minh", "Điện máy Bình Minh" và "Bình Minh" tìm được nhau
const GENERIC = /^(khach|khach hang|cua hang|ch|dai ly|dl|dien may|cty|cong ty|tnhh|anh|chi|a|c)\s+/;
const core = (s) => { let t = looseName(s), prev; do { prev = t; t = t.replace(GENERIC, ''); } while (t !== prev); return t; };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const vnDay = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10).split('-').reverse().join('/');

export class Customers {
  constructor(dir) { this.dir = dir; fs.mkdirSync(dir, { recursive: true }); }
  file(u) { if (!/^[a-z0-9._@-]{1,60}$/i.test(u)) throw Error('Tên sổ không hợp lệ'); return path.join(this.dir, u + '.json'); }
  static read(file) { try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(d.list) ? d : { list: [] }; } catch { return { list: [] }; } }
  load(u) { return Customers.read(this.file(u)); }
  save(u, data) { const f = this.file(u); fs.writeFileSync(f + '.tmp', JSON.stringify(data), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); }
  count(u) { return this.load(u).list.length; }

  byName(list, name) { const c = core(name), l = looseName(name); return list.find((x) => looseName(x.name) === l) || (c.length >= 3 ? list.find((x) => core(x.name) === c) : null); }

  // Thêm mới hoặc sửa một khách. Mục nào có trong `fields` thì thay giá trị cũ (chuỗi rỗng = xóa mục đó).
  // `log`: một dòng nhật ký mới (tự ghi ngày). Trả về thẻ khách sau khi lưu.
  upsert(u, { id, name, fields = {}, log, by = 'tay' }) {
    const data = this.load(u);
    const nm = clean(name, 120);
    let c = id ? data.list.find((x) => x.id === id) : null;
    if (id && !c) throw Error('Không thấy khách này trong sổ');
    if (!c && !nm) throw Error('Thiếu tên khách');
    if (!c) c = this.byName(data.list, nm);
    const now = Date.now();
    let created = false;
    if (!c) {
      if (data.list.length >= MAX_CUSTOMERS) throw Error(`Sổ đã có ${MAX_CUSTOMERS} khách, xóa bớt khách không còn giao dịch rồi thêm.`);
      c = { id: newId(), name: nm, at: now, log: [] }; data.list.push(c); created = true;
    } else if (nm && id) {
      const dup = this.byName(data.list.filter((x) => x !== c), nm);
      if (dup && looseName(dup.name) === looseName(nm)) throw Error(`Sổ đã có khách "${dup.name}"`);
      c.name = nm;
    }
    for (const k of KEYS) if (fields[k] !== undefined && fields[k] !== null) { const v = clean(fields[k], MAX_FIELD); if (v) c[k] = v; else delete c[k]; }
    const lg = clean(log, MAX_LOG_TEXT);
    if (lg) { c.log = [...(c.log || []), { at: now, text: lg, by }].slice(-MAX_LOG); }
    c.upd = now; c.used = now; c.by = by;
    this.save(u, data);
    return { created, customer: c };
  }

  remove(u, id) {
    const data = this.load(u); const n = data.list.length;
    data.list = data.list.filter((x) => x.id !== id);
    if (data.list.length === n) return false;
    this.save(u, data); return true;
  }
  removeLog(u, id, at) {
    const data = this.load(u); const c = data.list.find((x) => x.id === id); if (!c) return false;
    const n = (c.log || []).length; c.log = (c.log || []).filter((l) => l.at !== +at);
    if (c.log.length === n) return false;
    this.save(u, data); return true;
  }

  // Tìm theo tên trước, rồi theo mọi mục. Khách tìm thấy được đánh dấu "vừa dùng".
  search(u, query, { n = 5, touch = true } = {}) {
    const data = this.load(u);
    const q = looseName(query), qc = core(query);
    const words = q.split(' ').filter((w) => w.length >= 2);
    if (!q) return [];
    const scored = data.list.map((c) => {
      const nm = looseName(c.name), nc = core(c.name);
      let s = 0;
      const qd = String(query).replace(/\D+/g, '').replace(/^84(?=\d{9}$)/, '0');
      if (nm === q || (qc.length >= 3 && nc === qc)) s = 10;
      // tìm theo số điện thoại (0.27.0): so chữ số, bỏ dấu cách/chấm/gạch
      else if (qd.length >= 6 && qd.length >= String(query).replace(/[^0-9a-z]/gi, '').length - 2 && [c.name, ...KEYS.map((k) => c[k] || ''), ...(c.log || []).map((l) => l.text)].join(' ').replace(/\D+/g, '').includes(qd)) s = 8;
      else if ((qc.length >= 3 && (nm.includes(qc) || (nc.length >= 3 && qc.includes(nc))))) s = 6;
      else {
        const all = looseName([c.name, ...KEYS.map((k) => c[k] || ''), ...(c.log || []).slice(-10).map((l) => l.text)].join(' '));
        const hit = words.filter((w) => all.includes(w)).length;
        if (words.length && hit) s = (hit / words.length) * 4 + (all.includes(q) ? 1 : 0);
        if (words.length > 1 && hit < Math.ceil(words.length / 2)) s = 0;
      }
      return s ? { c, s } : null;
    }).filter(Boolean).sort((a, b) => b.s - a.s || (b.c.used || 0) - (a.c.used || 0)).slice(0, n).map((x) => x.c);
    if (touch && scored.length) { const now = Date.now(); for (const c of scored) c.used = now; this.save(u, data); }
    return scored;
  }

  // Khách có tên nằm trong câu hỏi (để đưa sẵn cho AI, khỏi gọi công cụ)
  mentioned(u, text, n = 3) {
    const t = ' ' + looseName(text) + ' ';
    if (t.trim().length < 3) return [];
    return this.load(u).list.filter((c) => { const nm = looseName(c.name), nc = core(c.name); return (nm.length >= 4 && t.includes(' ' + nm + ' ')) || (nc.length >= 4 && nc.includes(' ') && t.includes(' ' + nc + ' ')) || (nc.length >= 5 && t.includes(' ' + nc + ' ')); })
      .sort((a, b) => (b.used || 0) - (a.used || 0)).slice(0, n);
  }

  // Thẻ khách cho AI đọc
  static card(c, logN = 8) {
    const out = { ten_khach: c.name };
    for (const k of KEYS) if (c[k]) out[k] = c[k];
    const lg = (c.log || []).slice(-logN);
    if (lg.length) out.nhat_ky = lg.map((l) => `${vnDay(l.at)}: ${l.text}`);
    out.cap_nhat = vnDay(c.upd || c.at);
    if (c.from) out.chuyen_tu_so = c.from;
    return out;
  }
  static cardText(c) {
    const k = Customers.card(c, 5);
    return `• ${k.ten_khach}` + FIELDS.filter(([f]) => k[f]).map(([f, lab]) => `; ${lab}: ${k[f]}`).join('') + (k.nhat_ky ? `; nhật ký: ${k.nhat_ky.join(' | ')}` : '') + ` (cập nhật ${k.cap_nhat})`;
  }

  // Đoạn đưa vào lời dặn AI: danh sách tên khách (dùng gần nhất trước) + thẻ đầy đủ của khách được nhắc trong câu hỏi
  context(u, text, budget = 1500) {
    const list = this.load(u).list;
    if (!list.length) return '';
    const sorted = [...list].sort((a, b) => (b.used || b.upd || 0) - (a.used || a.upd || 0));
    const names = []; let len = 0;
    for (const c of sorted) { const s = c.name + (c.khu_vuc ? ` (${c.khu_vuc.slice(0, 40)})` : ''); if (len + s.length > budget) break; names.push(s); len += s.length + 2; }
    let out = `Sổ tay khách hàng của người này có ${list.length} khách${names.length < list.length ? ` (đây là ${names.length} khách dùng gần nhất; khách khác thì tra_khach)` : ''}: ${names.join('; ')}.`;
    const hit = this.mentioned(u, text);
    if (hit.length) out += '\nKhách được nhắc trong câu hỏi (trích sổ tay khách hàng):\n' + hit.map((c) => Customers.cardText(c)).join('\n');
    return out;
  }

  // Chuyển toàn bộ sổ từ người này (hoặc tệp lưu trữ của người đã xóa) sang người khác.
  // Khách trùng tên thì gộp: mục người nhận còn trống lấy của sổ cũ; khác nhau thì giữ cả hai; nhật ký gộp theo thời gian.
  transfer({ fromFile, fromLabel }, toU, { keepSource = false } = {}) {
    const src = Customers.read(fromFile);
    if (!src.list.length) return { moved: 0, merged: 0 };
    const dst = this.load(toU);
    let moved = 0, merged = 0;
    const now = Date.now();
    for (const c of src.list) {
      const t = this.byName(dst.list, c.name);
      if (!t) {
        if (dst.list.length >= MAX_CUSTOMERS) throw Error(`Sổ người nhận sẽ quá ${MAX_CUSTOMERS} khách`);
        dst.list.push({ ...c, id: dst.list.some((x) => x.id === c.id) ? newId() : c.id, from: fromLabel, upd: c.upd || now, log: [...(c.log || []), { at: now, text: `Chuyển từ sổ của ${fromLabel}`, by: 'he_thong' }].slice(-MAX_LOG) });
        moved++;
      } else {
        for (const k of KEYS) {
          if (!c[k]) continue;
          if (!t[k]) t[k] = c[k];
          else if (looseName(t[k]) !== looseName(c[k]) && !looseName(t[k]).includes(looseName(c[k]))) t[k] = clean(`${t[k]} | sổ ${fromLabel}: ${c[k]}`, MAX_FIELD * 2);
        }
        t.log = [...(t.log || []), ...(c.log || []), { at: now, text: `Gộp thông tin từ sổ của ${fromLabel}`, by: 'he_thong' }].sort((a, b) => a.at - b.at).slice(-MAX_LOG);
        t.upd = now;
        merged++;
      }
    }
    this.save(toU, dst);
    if (!keepSource) fs.writeFileSync(fromFile, JSON.stringify({ list: [], movedTo: toU, movedAt: now }), { mode: 0o600 });
    return { moved, merged };
  }
}
