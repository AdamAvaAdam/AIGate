// Hàng tồn (0.18.0): đọc bảng tồn (tab "Hàng tồn" của Google Sheets do Apps Script đẩy lên, hoặc tệp Excel/CSV
// xuất từ Bravo/Warehouse), giữ bản mới nhất, tra theo mã / tên. Mã có trong bảng tồn mà kho kiến thức chưa có
// thì xếp hàng để AI tự tìm thông số trên trang hãng; kết quả "chưa duyệt" cho tới khi quản trị duyệt.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseNumber } from './calc.mjs';

export const normCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const loose = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const cell = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9().\-/_`' ]{1,45}$/;
const STOP = new Set('ton kho con hang bao nhieu may cai chiec ma mau cua va la co khong nao the em anh chi oi nhe a gi so luong sl tra xem check giup cho hoi'.split(' '));

// ---------- Đọc bảng tồn ----------
const H = {
  code: [/^ma$/, /^ma hang/, /^ma vt/, /^ma vat tu/, /^ma san pham/, /^ma sp/, /^sku/, /^ma hh/, /^ma hang hoa/],
  name: [/^ten/, /ten hang/, /ten vat tu/, /san pham/, /dien giai/],
  unit: [/^dvt$/, /^don vi/, /^dv$/],
  kho: [/^kho$/, /^ten kho/, /^ma kho/],
  // ưu tiên tồn cuối kỳ (báo cáo nhập xuất tồn Bravo có cả tồn đầu, nhập, xuất)
  qty: [/ton cuoi/, /cuoi ky/, /so luong ton/, /sl ton/, /ton kho/, /^ton$/, /^ton /, /so luong/, /^sl$/],
};
const findCol = (heads, pats) => { for (const p of pats) { const i = heads.findIndex((h) => p.test(h)); if (i >= 0) return i; } return -1; };

function qtyOf(v) {
  const t = cell(v);
  if (!t) return { qty: null, note: 'chưa rõ' };
  const n = parseNumber(t);
  if (n !== null) return { qty: n };
  if (loose(t) === 'co') return { qty: null, note: 'Có nhiều hàng' }; // quy ước bảng tồn: "Có" = còn nhiều, không ghi số
  return { qty: null, note: t.slice(0, 40) };
}

// rows: mảng dòng (mảng ô). Trả { items, layout, warnings }
export function parseStock(rows) {
  rows = (rows || []).filter(Array.isArray);
  const warnings = [];
  let head = -1, cols = null;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const hs = rows[i].map((c) => loose(c));
    const c = { code: findCol(hs, H.code), name: findCol(hs, H.name), unit: findCol(hs, H.unit), kho: findCol(hs, H.kho), qty: findCol(hs, H.qty) };
    if (c.code >= 0 && c.qty >= 0 && c.code !== c.qty) { head = i; cols = c; break; }
  }
  const layout = cols ? 'có tên cột' : 'bảng Hàng tồn (mã, tên, ĐVT, tồn; dòng nhóm)';
  if (!cols) cols = { code: 0, name: 1, unit: 2, kho: -1, qty: 3 };
  const byCode = new Map();
  let group = '', dup = 0, bad = 0;
  for (let i = head + 1; i < rows.length; i++) {
    const r = rows[i];
    const code = cell(r[cols.code]).replace(/[`']+$/, '');
    const name = cols.name >= 0 ? cell(r[cols.name]).replace(/`+$/, '') : '';
    if (!code) { if (name && !r.slice(2).some((x) => cell(x))) group = name.slice(0, 80); continue; } // dòng nhóm
    if (/^(tong|cong)\b/.test(loose(code))) continue;
    if (!CODE_RE.test(code)) { bad++; continue; }
    const q = qtyOf(r[cols.qty]);
    const kho = cols.kho >= 0 ? cell(r[cols.kho]).slice(0, 60) : '';
    // khóa giữ cả dấu chấm/gạch: "EWF1124D3EC." (hàng mới) và "EWF1124D3EC" (hàng mẫu) là hai mã khác nhau
    const key = code.toUpperCase().replace(/\s+/g, '');
    if (!normCode(code)) { bad++; continue; }
    const prev = byCode.get(key);
    if (prev) {
      if (!kho) { dup++; continue; } // cùng mã 2 lần, không có cột kho: giữ dòng đầu
      prev.kho.push({ kho, ton: q.qty, ghi_chu: q.note });
      if (q.qty !== null) prev.qty = (prev.qty ?? 0) + q.qty;
      continue;
    }
    byCode.set(key, { code, name: name.slice(0, 160), unit: cols.unit >= 0 ? cell(r[cols.unit]).slice(0, 20) : '', qty: q.qty, note: q.note || '', group, kho: kho ? [{ kho, ton: q.qty, ghi_chu: q.note }] : [] });
  }
  const items = [...byCode.values()].map((x) => { if (!x.kho.length) delete x.kho; if (!x.note) delete x.note; return x; });
  if (dup) warnings.push(`${dup} dòng trùng mã (giữ dòng đầu)`);
  if (bad) warnings.push(`${bad} dòng mã không đọc được, đã bỏ`);
  return { items, layout, warnings };
}

// Tìm trong danh sách mã: đúng mã → mã/model nằm trong mã hoặc tên → các chữ trong tên/nhóm/model
export function matchItems(items, q, n = 25) {
  const nq = normCode(q);
  if (nq.length >= 3) {
    const exact = items.filter((x) => normCode(x.code) === nq || (x.model && normCode(x.model) === nq));
    if (exact.length) return { items: exact.slice(0, n), total: exact.length };
    if (nq.length >= 5) { const m = items.filter((x) => normCode(x.code).includes(nq) || normCode(x.name).includes(nq) || normCode(x.model).includes(nq)); if (m.length) return { items: m.slice(0, n), total: m.length }; }
  }
  const ws = loose(q).split(' ').filter((w) => w.length >= 2 && !STOP.has(w));
  if (!ws.length) return { items: [], total: 0 };
  const scored = items.map((x) => { const t = ' ' + loose(`${x.code} ${x.name} ${x.group || ''} ${x.model || ''}`) + ' '; const nt = normCode(x.name); return { x, hit: ws.filter((w) => t.includes(' ' + w) || (w.length >= 4 && nt.includes(w.toUpperCase()))).length }; })
    .filter((s) => s.hit === ws.length || (ws.length >= 3 && s.hit >= ws.length - 1)).sort((a, b) => b.hit - a.hit);
  return { items: scored.slice(0, n).map((s) => s.x), total: scored.length };
}

// ---------- Đọc bảng giá ----------
// Bố cục tab "Bảng giá" (không có dòng tiêu đề): dòng 1 ô = tên hàng (bỏ qua); dòng giá: A mã, B tên, C model,
// D giá, E giảm, F giá sau giảm, G ngày áp dụng, H chính sách. Một mã có thể nhiều dòng (nhiều chính sách).
// Số giữ NGUYÊN chữ như trên bảng (có ô ghi gọn, vd "300"), không tự quy đổi.
const HP = {
  code: H.code, name: H.name, model: [/^model/, /^ma hang hang/, /^ma nsx/],
  price: [/^gia niem yet/, /^gia goc/, /^don gia/, /^gia ban$/, /^gia$/],
  disc: [/^giam/, /^chiet khau/, /^ck$/, /^khuyen mai/],
  net: [/^gia sau/, /^gia thuc/, /^thanh tien/, /^gia chot/],
  from: [/^ngay/, /^ap dung/, /^tu ngay/], policy: [/^chinh sach/, /^ma ct/, /^chuong trinh/, /^ma chinh sach/],
};
export function parsePrices(rows) {
  rows = (rows || []).filter(Array.isArray);
  let head = -1, cols = null;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const hs = rows[i].map((c) => loose(c)); const f = (k) => findCol(hs, HP[k]);
    const c = { code: f('code'), name: f('name'), model: f('model'), price: f('price'), disc: f('disc'), net: f('net'), from: f('from'), policy: f('policy') };
    if (c.code >= 0 && (c.price >= 0 || c.net >= 0)) { head = i; cols = c; break; }
  }
  const layout = cols ? 'có tên cột' : 'tab Bảng giá (A mã, B tên, C model, D giá, E giảm, F giá sau giảm, G ngày, H chính sách)';
  if (!cols) cols = { code: 0, name: 1, model: 2, price: 3, disc: 4, net: 5, from: 6, policy: 7 };
  const at = (r, i) => (i >= 0 ? cell(r[i]).slice(0, 60) : '');
  const byCode = new Map(); let bad = 0;
  for (let i = head + 1; i < rows.length; i++) {
    const r = rows[i];
    const code = cell(r[cols.code]).replace(/[`']+$/, '');
    if (!code || r.filter((x) => cell(x)).length < 2) continue; // dòng tên hàng / trống
    const line = { gia: at(r, cols.price), giam: at(r, cols.disc), gia_sau_giam: at(r, cols.net), ap_dung_tu: at(r, cols.from), chinh_sach: at(r, cols.policy) };
    if (!line.gia && !line.gia_sau_giam) continue;
    if (!CODE_RE.test(code) || !normCode(code)) { bad++; continue; }
    for (const k of Object.keys(line)) if (!line[k]) delete line[k];
    const key = code.toUpperCase().replace(/\s+/g, '');
    const x = byCode.get(key) || { code, name: cols.name >= 0 ? cell(r[cols.name]).replace(/`+$/, '').slice(0, 160) : '', model: at(r, cols.model), lines: [] };
    if (!x.model) delete x.model;
    if (!x.lines.some((y) => JSON.stringify(y) === JSON.stringify(line))) x.lines.push(line);
    byCode.set(key, x);
  }
  return { items: [...byCode.values()], layout, warnings: bad ? [`${bad} dòng mã không đọc được, đã bỏ`] : [] };
}

// ---------- Kho lưu ----------
export class Stock {
  constructor(dir) {
    this.dir = dir; fs.mkdirSync(dir, { recursive: true });
    this.cur = path.join(dir, 'current.json'); this.hist = path.join(dir, 'history.jsonl');
    this.cfgFile = path.join(dir, 'config.json'); this.specFile = path.join(dir, 'specs.json'); this.priceFile = path.join(dir, 'prices.json');
  }
  read(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }
  write(f, o) { fs.writeFileSync(f + '.tmp', JSON.stringify(o), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); }
  current() { return this.read(this.cur, null); }
  config() { return { autoSpec: 'on', specPerDay: 15, staleHours: 24, bulkMax: 30, priceRoles: ['banhang'], priceSite: 'banhang.workshub.cloud', ...this.read(this.cfgFile, {}) }; }
  saveConfig(c) { this.write(this.cfgFile, c); }
  history(n = 20) { try { return fs.readFileSync(this.hist, 'utf8').split('\n').filter(Boolean).slice(-n).map((l) => JSON.parse(l)).reverse(); } catch { return []; } }

  // Lưu bảng tồn mới. Trùng hệt bản đang có → chỉ ghi giờ kiểm tra.
  save(parsed, meta) {
    if (!parsed.items.length) throw Object.assign(new Error('Không đọc được mã hàng nào trong bảng tồn (cần cột mã hàng và cột tồn)'), { code: 400 });
    const now = Date.now();
    const hash = crypto.createHash('sha256').update(JSON.stringify(parsed.items)).digest('hex').slice(0, 16);
    const old = this.current();
    if (old && old.hash === hash) {
      old.checkedAt = now; old.lastSource = meta.source; this.write(this.cur, old);
      return { unchanged: true, count: old.items.length, added: [] };
    }
    const oldCodes = new Set((old?.items || []).map((x) => normCode(x.code)));
    const added = old ? parsed.items.filter((x) => !oldCodes.has(normCode(x.code))).map((x) => x.code) : [];
    const removed = old ? old.items.length - parsed.items.filter((x) => oldCodes.has(normCode(x.code))).length : 0;
    const doc = { hash, changedAt: now, checkedAt: now, source: meta.source, lastSource: meta.source, by: meta.by || '', file: meta.file || '', layout: parsed.layout, warnings: parsed.warnings, items: parsed.items };
    this.write(this.cur, doc);
    fs.appendFileSync(this.hist, JSON.stringify({ at: now, source: meta.source, by: meta.by || '', file: meta.file || '', count: parsed.items.length, added: added.slice(0, 50), addedN: added.length, removed }) + '\n');
    return { unchanged: false, count: parsed.items.length, added, removed };
  }

  // Tìm theo mã (đúng mã nội bộ, hoặc model trong tên) rồi theo chữ trong tên/nhóm
  search(q, n = 25) { const c = this.current(); return c ? matchItems(c.items, q, n) : { items: [], total: 0 }; }

  // ---------- Bảng giá (0.20.0): tab "Bảng giá" của bảng tính bán hàng, gửi cùng lượt với tab Hàng tồn ----------
  prices() { return this.read(this.priceFile, null); }
  savePrices(parsed, meta) {
    if (!parsed.items.length) throw Object.assign(new Error('Không đọc được dòng giá nào (cần cột mã hàng và cột giá)'), { code: 400 });
    const now = Date.now();
    const hash = crypto.createHash('sha256').update(JSON.stringify(parsed.items)).digest('hex').slice(0, 16);
    const old = this.prices();
    if (old && old.hash === hash) { old.checkedAt = now; old.lastSource = meta.source; this.write(this.priceFile, old); return { unchanged: true, count: old.items.length, lines: old.lines }; }
    const lines = parsed.items.reduce((a, x) => a + x.lines.length, 0);
    this.write(this.priceFile, { hash, changedAt: now, checkedAt: now, source: meta.source, lastSource: meta.source, layout: parsed.layout, warnings: parsed.warnings, lines, items: parsed.items });
    return { unchanged: false, count: parsed.items.length, lines };
  }
  searchPrices(q, n = 15) { const c = this.prices(); return c ? matchItems(c.items, q, n) : { items: [], total: 0 }; }

  // ---------- Thông số mã mới ----------
  specs() { return this.read(this.specFile, []); }
  saveSpecs(l) { this.write(this.specFile, l.slice(-2000)); }
  spec(code) { const k = normCode(code); return this.specs().find((x) => normCode(x.code) === k) || null; }
  updateSpec(code, patch) { const l = this.specs(); const k = normCode(code); const x = l.find((y) => normCode(y.code) === k); if (!x) return null; Object.assign(x, patch); this.saveSpecs(l); return x; }
  // Mã trong bảng tồn chưa có trong kho kiến thức và chưa có trong danh sách → xếp hàng tìm.
  // Một lần ra quá nhiều mã mới (thường do kho kiến thức chưa nạp danh mục) thì tạm dừng, chờ quản trị bấm.
  queueNew(known) {
    const c = this.current(); if (!c) return { queued: 0, paused: 0, dropped: 0 };
    const l = this.specs(), have = new Set(l.map((x) => normCode(x.code)));
    let dropped = 0;
    for (const x of l) if (['cho_tim', 'tam_dung', 'loi', 'khong_thay'].includes(x.status) && isKnown(x.code, known)) { x.status = 'da_co'; x.doneAt = Date.now(); dropped++; }
    const fresh = c.items.filter((x) => !isKnown(x.code, known) && !have.has(normCode(x.code)) && have.add(normCode(x.code)));
    const cfg = this.config();
    const status = fresh.length > cfg.bulkMax ? 'tam_dung' : 'cho_tim';
    for (const x of fresh) l.push({ code: x.code, name: x.name, unit: x.unit, group: x.group, status, at: Date.now(), tries: 0 });
    // đợt tạm dừng trước đây: sau khi bỏ các mã đã có (vd vừa nạp danh mục) mà còn ít thì tự tìm tiếp
    let resumed = 0;
    if (status === 'cho_tim') { const held = l.filter((x) => x.status === 'tam_dung'); if (held.length && held.length <= cfg.bulkMax) for (const x of held) { x.status = 'cho_tim'; resumed++; } }
    if (fresh.length || dropped || resumed) this.saveSpecs(l);
    return { queued: status === 'cho_tim' ? fresh.length + resumed : 0, paused: status === 'tam_dung' ? fresh.length : 0, dropped };
  }
  resume() { const l = this.specs(); let n = 0; for (const x of l) if (x.status === 'tam_dung') { x.status = 'cho_tim'; n++; } if (n) this.saveSpecs(l); return n; }
  nextToLookUp() {
    const now = Date.now();
      return this.specs().find((x) => x.status === 'cho_tim' || (x.status === 'dang_tim' && now - (x.lastTry || 0) > 15 * 60000) || (x.status === 'loi' && (x.tries || 0) < 3 && now - (x.lastTry || 0) > 6 * 3600000)) || null;
  }
}

// Mã có trong danh mục chưa: so cả mã bỏ phần "(50)" cuối hay dấu chấm thừa
export const isKnown = (code, known) => known.has(normCode(code)) || known.has(normCode(String(code).replace(/\([^()]*\)\s*$/, '')));
// Mã hàng đã có trong kho kiến thức: mọi "từ" có dạng mã trong tài liệu gốc và điều đã duyệt
export function codesInText(text, set = new Set()) {
  const t = String(text || '');
  for (const m of t.matchAll(/[A-Za-z0-9][A-Za-z0-9().\-/]{3,45}/g)) { const k = normCode(m[0]); if (k.length >= 4 && /\d/.test(k)) set.add(k); }
  // mã không có chữ số (vd CDELEC) chỉ tính khi ghi rõ "mã ..." / "mã hàng ..."
  for (const m of t.matchAll(/m[ãa](?: h[àa]ng)?:?\s+([A-Za-z0-9][A-Za-z0-9.\-/]{2,45}(?:\([^()\s]{1,12}\))?)/gi)) { const k = normCode(m[1]); if (k.length >= 4) set.add(k); }
  return set;
}

// ---------- AI tìm thông số ----------
export const SPEC_SYSTEM = `Bạn tra thông số kỹ thuật sản phẩm điện máy / gia dụng cho danh mục nội bộ của một nhà phân phối ở Việt Nam.
Dùng web_search tìm ĐÚNG model, ưu tiên trang chính thức của hãng tại Việt Nam, rồi đến trang bán lẻ lớn (Điện Máy Xanh, Nguyễn Kim, FPT Shop…).
Quy tắc:
- Chỉ ghi điều thấy trong kết quả tìm kiếm, không đoán. Model ra kết quả gần giống nhưng khác ký tự thì nói rõ trong ghi_chu và hạ độ tin cậy.
- TUYỆT ĐỐI không ghi giá, khuyến mãi, quà tặng hay nơi bán.
- Mã nội bộ (vd PANTLXZ550HGKV) không phải model hãng; model thường nằm trong tên hàng (vd NR-XZ550HGKV).
- Trả lời DUY NHẤT một khối JSON, không viết gì khác:
{"tim_thay": true, "ten": "Tủ lạnh Panasonic NR-XZ550HGKV", "hang": "Panasonic", "model": "NR-XZ550HGKV", "loai": "Tủ lạnh", "thong_so": [{"ten": "Dung tích", "gia_tri": "482 lít"}], "tinh_nang": ["..."], "nguon": ["https://..."], "do_tin_cay": "cao|trung_binh|thap", "ghi_chu": "..."}
Không tìm được thì {"tim_thay": false, "ghi_chu": "lý do ngắn"}.`;
export const specPrompt = (x) => `Mã nội bộ: ${x.code}\nTên hàng trong bảng tồn: ${x.name || '(không có)'}\nNhóm hàng: ${x.group || '(không có)'}\nHãy tìm thông số kỹ thuật và tính năng chính của đúng sản phẩm này.`;

// Dấu hiệu giá / khuyến mãi (không dùng \b vì chữ có dấu không phải "chữ" với \b)
export const PRICE_RE = /(^|[^a-zà-ỹđ])gi[aá](\s|:|$)|khuy[ếe]n m[ãa]i|qu[àa] t[ặa]ng|tr[ảa] g[óo]p|\d[\d.,]*\s*(đ|₫|vnđ|vnd|đồng|triệu|tr|k)(?![a-zà-ỹđ])/i;
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
// Đọc JSON AI trả về, bỏ mọi thứ dính tới giá; nguồn chỉ giữ link thật sự xuất hiện trong kết quả tìm kiếm.
export function parseSpecReply(text, seen = new Map()) {
  const m = /\{[\s\S]*\}/.exec(String(text || ''));
  let j; try { j = JSON.parse(m ? m[0] : ''); } catch { return { ok: false, error: 'AI trả lời không đúng dạng' }; }
  if (!j || j.tim_thay === false) return { ok: true, found: false, note: clip(j?.ghi_chu || 'Không tìm thấy', 300) };
  const specs = (Array.isArray(j.thong_so) ? j.thong_so : []).map((t) => ({ ten: clip(t?.ten, 60), gia_tri: clip(t?.gia_tri, 160) })).filter((t) => t.ten && t.gia_tri && !PRICE_RE.test(t.ten + ' ' + t.gia_tri)).slice(0, 25);
  const feats = (Array.isArray(j.tinh_nang) ? j.tinh_nang : []).map((t) => clip(t, 160)).filter((t) => t && !PRICE_RE.test(t)).slice(0, 10);
  const urls = (Array.isArray(j.nguon) ? j.nguon : []).map((u) => clip(typeof u === 'string' ? u : u?.url, 400)).filter((u) => /^https:\/\//.test(u));
  const sources = [...new Set(urls)].filter((u) => seen.has(u)).slice(0, 5).map((u) => ({ url: u, title: clip(seen.get(u), 120) }));
  let conf = ['cao', 'trung_binh', 'thap'].includes(j.do_tin_cay) ? j.do_tin_cay : 'thap';
  if (!sources.length) conf = 'thap';
  if (!specs.length && !feats.length) return { ok: true, found: false, note: 'Không lấy được thông số nào' };
  return { ok: true, found: true, title: clip(j.ten, 160), brand: clip(j.hang, 40), model: clip(j.model, 60), kind: clip(j.loai, 60), specs, feats, sources, conf, note: clip(j.ghi_chu, 300) + (sources.length ? '' : (j.ghi_chu ? ' ' : '') + 'Không có nguồn kiểm chứng được.') };
}
const CONF_VI = { cao: 'cao', trung_binh: 'trung bình', thap: 'thấp' };
// Câu đưa vào kho kiến thức khi quản trị duyệt (cùng kiểu danh mục sản phẩm)
export function specText(x, r, day) {
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const parts = r.specs.map((t) => `${t.ten}: ${t.gia_tri}`);
  if (r.feats.length) parts.push('Tính năng: ' + r.feats.join(', '));
  const title = r.title || x.name || x.code;
  return `## ${title} (mã ${x.code})\n\n${title}, mã hàng ${x.code}; thông số: ${parts.join(' | ')}\n\nNguồn: ${[...new Set(r.sources.map((s) => host(s.url)).filter(Boolean))].join(', ') || 'chưa có'}; AI tự tìm, độ tin cậy ${CONF_VI[r.conf] || r.conf}${day ? `, quản trị duyệt ngày ${day}` : ''}.`;
}

// Đoạn Apps Script dán vào bảng tính (Tiện ích mở rộng → Apps Script). Bảng tính tự gửi tab Hàng tồn và tab Bảng giá
// lên AIGate 15 phút một lần: không phải chia sẻ công khai bảng tính, AIGate cũng không giữ khóa Google nào.
// Tên hàm giữ như 0.18.0 (dayTonKho, caiLich) để dán đè bản cũ là chạy.
export function pushScript({ url, token, tab = 'Hàng tồn', priceTab = 'Bảng giá' }) {
  return `// AIGate: gửi tab "${tab}" và tab "${priceTab}" lên ${url} để AI trả lời tồn kho và giá theo số mới nhất.
// Cách cài: dán toàn bộ đoạn này vào một tệp riêng trong Tiện ích mở rộng > Apps Script của bảng tính (không dán đè tệp
// đang chạy việc khác), bấm Lưu, chọn hàm caiLich rồi bấm Chạy, đồng ý cấp quyền khi Google hỏi. Từ đó bảng tự gửi 15 phút một lần.
// Mã bên dưới chỉ dùng để gửi bảng tồn và bảng giá; tạo mã mới trên AIGate thì mã cũ hết hiệu lực.
const AIGATE_URL = ${JSON.stringify(url)};
const AIGATE_MA = ${JSON.stringify(token)};
const TEN_TAB = ${JSON.stringify(tab)};
const TAB_GIA = ${JSON.stringify(priceTab)};

function dayTonKho() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(TEN_TAB);
  if (!sh) throw new Error('Không thấy tab ' + TEN_TAB);
  const rows = sh.getDataRange().getDisplayValues();
  const shg = ss.getSheetByName(TAB_GIA);
  const gia = shg ? { sheet: TAB_GIA, rows: shg.getDataRange().getDisplayValues() } : null;
  const r = UrlFetchApp.fetch(AIGATE_URL + '/api/stock/push', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + AIGATE_MA },
    payload: JSON.stringify({ sheet: TEN_TAB, file: ss.getName(), rows: rows, gia: gia }),
  });
  if (r.getResponseCode() !== 200) throw new Error('AIGate báo lỗi ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
  Logger.log(r.getContentText());
}

function caiLich() {
  ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'dayTonKho'; }).forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dayTonKho').timeBased().everyMinutes(15).create();
  dayTonKho();
}
`;
}
