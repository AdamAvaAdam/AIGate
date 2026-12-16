// Đơn khách ra mã hàng (0.27.0): nhân viên chụp đơn của khách (viết tay, in, ảnh chụp Zalo), AI đọc từng dòng trên ảnh
// rồi gọi công cụ khop_ma_hang; công cụ này so từng dòng với danh mục mã hàng của công ty (tài liệu gốc + điều đã duyệt +
// bảng tồn) và chỉ trả mã "chắc" khi đơn ghi đúng mã/model. Còn lại là "cần xem" (kèm vài mã gợi ý) hoặc "không thấy":
// không bao giờ đoán thay nhân viên.
import { normCode } from './stock.mjs';

const loose = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
// Gộp số + đơn vị để "400l", "400 lít", "400L" so được với nhau
// "12000 BTU" ↔ "1.5 HP" (đơn khách hay ghi BTU, danh mục ghi HP); "2 cánh" ↔ "Số cánh: 2"
const BTU = { 9000: '1', 12000: '1.5', 18000: '2', 24000: '2.5', 28000: '3', 36000: '4', 48000: '5' };
const unitNorm = (s) => loose(s)
  .replace(/(\d{4,5})\s*btu\b/g, (m, n) => (BTU[n] ? BTU[n] + 'hp' : m))
  .replace(/so (canh|ngan):?\s*(\d+)/g, '$2$1').replace(/(\d+)\s*(canh|ngan)\b/g, '$1$2')
  .replace(/(\d+(?:[.,]\d+)?)\s*(lit|l|kg|hp|inch|in|w|cm|m3)\b/g, (m, n, u) => n.replace(',', '.') + (u === 'lit' ? 'l' : u === 'in' ? 'inch' : u));
const words = (s) => unitNorm(s).replace(/[^a-z0-9.]+/g, ' ').replace(/(^|\s)\.+|\.+(?=\s|$)/g, ' ').split(' ').filter(Boolean);
// Chữ không mang nghĩa khi so tên hàng (số lượng, đơn vị đếm, lời nhờ)
const STOP = new Set('cai chiec bo bo chiec thung hop tui goi sl so luong x ma hang hang lay cho em anh chi a oi nhe giup va voi cua loai mau don gia ck dat'.split(' '));
const QTY = /^(x?\d+(c|cai|chiec|bo|th|thung|h|hop)?|\d+x)$/;

// Lấy danh sách mã từ văn bản danh mục: "## Tên hàng (mã ABC-123)" (kèm đoạn thông số ngay dưới) và "Tên hàng, mã hàng ABC-123;"
export function codesWithNames(text, add) {
  const t = String(text || '');
  let cur = null;
  for (const line of t.split(/\n/)) {
    const h = /^#{1,4}\s+(.+?)\s*\(m[ãa](?: h[àa]ng)?:?\s+([A-Za-z0-9][^\s]*?)\)\s*$/.exec(line);
    if (h) { if (cur) add(...cur); cur = [h[2], h[1], '']; continue; }
    if (/^#/.test(line)) { if (cur) add(...cur); cur = null; continue; }
    if (cur && cur[2].length < 700) cur[2] += ' ' + line;
  }
  if (cur) add(...cur);
  for (const m of t.matchAll(/(?:^|\n)([^\n,#]{3,160}?), m[ãa] h[àa]ng:?\s+([A-Za-z0-9][A-Za-z0-9().\-/]{2,45}?)[;,.]?(?=\s|$)/g)) add(m[2], m[1], '');
}

export class OrderIndex {
  constructor() { this.by = new Map(); }
  add(code, name, src, spec = '') {
    code = String(code || '').trim(); const k = normCode(code);
    if (k.length < 3) return;
    const key = code.toUpperCase().replace(/\s+/g, ''); // giữ dấu chấm: "EWF1124D3EC." và "EWF1124D3EC" là hai mã
    let x = this.by.get(key);
    if (!x) { x = { code, k, names: [], src: new Set() }; this.by.set(key, x); }
    const nm = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (nm && !x.names.includes(nm) && x.names.length < 3) x.names.push(nm);
    if (src) x.src.add(src);
    if (spec && !x.spec) x.spec = String(spec).replace(/Nguồn:.*$/s, '').slice(0, 700);
  }
  addText(text, src) { codesWithNames(text, (c, n, sp) => this.add(c, n, src, sp)); }
  get size() { return this.by.size; }
  // Chuẩn bị chỉ mục chữ (gọi một lần sau khi thêm xong)
  build() {
    this.list = [...this.by.values()];
    const df = new Map();
    for (const x of this.list) {
      x.ws = new Set(words(x.names.join(' ') + ' ' + x.code));
      x.sw = new Set(words(x.spec || '')); // thông số (dung tích, số cánh, công suất…): khớp được nhưng nhẹ hơn tên
      x.nn = normCode(x.names.join(' '));
      for (const w of x.ws) df.set(w, (df.get(w) || 0) + 1);
    }
    const N = this.list.length || 1;
    this.idf = (w) => Math.log(1 + N / (1 + (df.get(w) || 0)));
    return this;
  }
}

const view = (x) => ({ ma: x.code, ten: x.names[0] || '' });

// Khớp một dòng trên đơn. Trả { ket_qua: 'chac' | 'can_xem' | 'khong_thay', ma?, ten?, goi_y?, ly_do }
export function matchLine(idx, chu) {
  const text = String(chu || '').slice(0, 300);
  const list = idx.list || idx.build().list;
  if (!list.length) return { ket_qua: 'khong_thay', ly_do: 'chưa có danh mục mã hàng' };
  // 1) dòng có ghi mã / model
  const toks = [...new Set((text.match(/[A-Za-z0-9][A-Za-z0-9.\-/()]{2,}/g) || []).map(normCode).filter((t) => t.length >= 4 && /\d/.test(t) && /[A-Z]/.test(t)))];
  for (const t of toks) {
    const exact = list.filter((x) => x.k === t);
    if (exact.length === 1) return { ket_qua: 'chac', ...view(exact[0]), ly_do: 'đơn ghi đúng mã' };
    if (exact.length > 1) return { ket_qua: 'can_xem', goi_y: exact.slice(0, 4).map(view), ly_do: 'cùng mã có nhiều dòng (vd hàng mới và hàng mẫu), chọn đúng dòng' };
  }
  for (const t of toks.filter((t) => t.length >= 5)) {
    const part = list.filter((x) => x.k.includes(t) || x.nn.includes(t));
    if (part.length === 1 && t.length >= 6) return { ket_qua: 'chac', ...view(part[0]), ly_do: 'đơn ghi đúng model' };
    if (part.length) return { ket_qua: 'can_xem', goi_y: rank(idx, part, text).slice(0, 3).map(view), ly_do: part.length === 1 ? 'model ghi ngắn, cần xác nhận' : `model khớp ${part.length} mã` };
  }
  // 2) chỉ có tên hàng: so chữ, không bao giờ coi là chắc
  const qw = words(text).filter((w) => !STOP.has(w) && !QTY.test(w) && (w.length >= 2 || /\d/.test(w)));
  if (!qw.length) return { ket_qua: 'khong_thay', ly_do: 'dòng không có tên hay mã hàng' };
  const tot = qw.reduce((a, w) => a + idx.idf(w), 0);
  const hitW = (x, w) => (x.ws.has(w) || (w.length >= 4 && [...x.ws].some((y) => y.startsWith(w))) ? 1 : x.sw.has(w) ? 0.8 : 0);
  const scored = list.map((x) => ({ x, s: qw.reduce((a, w) => a + hitW(x, w) * idx.idf(w), 0) / tot }))
    .filter((r) => r.s >= 0.5).sort((a, b) => b.s - a.s);
  if (!scored.length) return { ket_qua: 'khong_thay', ly_do: 'không thấy trong danh mục' };
  const best = scored[0].s;
  const top = scored.filter((r) => r.s >= best - 0.15);
  return { ket_qua: 'can_xem', goi_y: top.slice(0, 5).map((r) => view(r.x)), ...(top.length > 5 ? { con_nua: top.length - 5 } : {}), ly_do: 'khớp theo tên hàng, cần nhân viên chọn đúng mã' };
}

function rank(idx, cands, text) {
  const qw = new Set(words(text));
  return cands.map((x) => ({ x, s: [...qw].filter((w) => x.ws.has(w)).reduce((a, w) => a + idx.idf(w), 0) })).sort((a, b) => b.s - a.s).map((r) => r.x);
}

// Cả đơn: dòng [{ chu, so_luong, dvt }] → kết quả từng dòng + đếm
export function matchOrder(idx, lines) {
  if (!idx.list) idx.build();
  const out = (Array.isArray(lines) ? lines : []).slice(0, 80).map((l, i) => {
    const chu = String(l?.chu ?? l?.ten ?? '').trim().slice(0, 300);
    const r = matchLine(idx, chu);
    const sl = l?.so_luong;
    return { stt: i + 1, tren_don: chu, so_luong: sl === undefined || sl === null || sl === '' ? '?' : String(sl).slice(0, 20), ...(l?.dvt ? { dvt: String(l.dvt).slice(0, 20) } : {}), ...r };
  });
  const n = (k) => out.filter((x) => x.ket_qua === k).length;
  return { so_dong: out.length, chac: n('chac'), can_xem: n('can_xem'), khong_thay: n('khong_thay'), danh_muc: idx.size, dong: out };
}
