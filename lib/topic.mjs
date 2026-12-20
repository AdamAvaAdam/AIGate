// Câu hỏi có cần cả danh mục sản phẩm không (0.36.0)
// Cả danh mục (~170 nghìn ký tự) chỉ đi kèm câu hỏi về HÀNG HÓA: mã hàng/model, tên loại hàng, hãng, thông số,
// so sánh, tồn, giá, báo giá. Câu hành chính, quy trình, hỏi vu vơ thì không kèm: AI dùng vài đoạn kiến thức tìm
// được như trước và tự tra_kien_thuc khi cần. Phân loại bằng luật chữ, không gọi AI, không tốn tiền.
// Phân vân thì nghiêng về KHÔNG kèm (vẫn còn vài đoạn liên quan + công cụ tra kiến thức).
import { codesWithNames } from './order.mjs';
import { normCode } from './stock.mjs';

export const loose = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').replace(/\s+/g, ' ').trim();

// Loại hàng, chữ về hàng hóa (viết không dấu, so theo cả cụm từ)
const GOODS = [
  'dieu hoa', 'may lanh', 'dan lanh', 'dan nong', 'cuc nong', 'cuc lanh', 'tu lanh', 'tu dong', 'tu mat', 'tu cap dong', 'tu ruou',
  'may giat', 'may say', 'giat say', 'lo vi song', 'lo nuong', 'may hut am', 'hut am', 'loc khong khi', 'may loc', 'loc nuoc',
  'binh nong lanh', 'nong lanh', 'may nuoc nong', 'quat', 'may suoi', 'suoi dau', 'tivi', 'ti vi', 'noi com', 'noi chien', 'noi ap suat',
  'bep tu', 'bep dien', 'bep ga', 'may rua bat', 'hut bui', 'hut mui', 'am sieu toc', 'am dun', 'may xay', 'may ep', 'ban la', 'cay nuoc',
  'gia dung',
  'ma hang', 'ma sp', 'ma san pham', 'model', 'san pham', 'mat hang', 'hang hoa', 'thong so', 'dung tich', 'cong suat',
  'inverter', 'btu', 'so canh', 'so ngan', 'ngan da', 'ngan dong', 'lit', 'gas r32', 'gas r410', 'tiet kiem dien', 'khoi luong giat',
  
  'dong may', 'xuat xu',
];
// Hãng hay gặp (thêm cả hãng đọc được từ tên hàng trong danh mục)
const BRANDS = ['daikin', 'aufit', 'panasonic', 'toshiba', 'sharp', 'hitachi', 'electrolux', 'sanaky', 'pinimax', 'alaska', 'samsung', 'lg', 'casper', 'gree', 'midea', 'funiki', 'nagakawa', 'mitsubishi', 'aqua', 'beko', 'kangaroo', 'karofi', 'sunhouse', 'elmich', 'ariston', 'ferroli', 'rossi', 'sony', 'tcl', 'philips', 'bosch', 'hafele', 'teka', 'okasu', 'darling', 'hoa phat'];
// Chữ ASCII trông như một tiếng Việt viết không dấu (vd "sinh", "cao") thì không coi là tên hãng
const VIET_SYL = /^(ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|[bcdghklmnpqrstvx])?(oa|oe|uy|ua|uo|ie|ye|ia|ai|ao|au|ay|eo|eu|iu|oi|ui|ou|a|e|i|o|u|y)(ch|ng|nh|[cmnpt]|i|o|u|y)?$/;
// Số + đơn vị hàng hóa: 300l, 300 lít, 9kg, 1.5hp, 12000btu, 55 inch
const UNIT = /(^|\s)\d+(\.\d+)?\s?(l|lit|kg|hp|btu|inch|in)(\s|$)/;

// Từ vựng hàng hóa lấy từ danh mục: mã hàng, model, tên loại hàng ở tiêu đề "# X: danh mục", hãng trong tên hàng
export function goodsVocab(texts) {
  const codes = new Set(), brands = new Set(BRANDS), cats = new Set(GOODS), cnt = new Map();
  for (const t of texts) {
    for (const m of String(t || '').matchAll(/^#\s+(.+?)(?:\s+Việt Tuấn)?:\s*danh mục/gim)) { const c = loose(m[1]); if (c && c.split(' ').length <= 4 && !/^gia dung|khac$/.test(c)) cats.add(c); }
    codesWithNames(t, (code, name) => {
      const k = normCode(code); if (k.length >= 4) codes.add(k);
      for (const mm of String(name || '').matchAll(/[A-Za-z0-9][A-Za-z0-9\-/.]{3,}/g)) { const kk = normCode(mm[0]); if (kk.length >= 5 && /\d/.test(kk) && /[A-Z]/.test(kk)) codes.add(kk); }
      for (const w of String(name || '').split(/[^A-Za-zÀ-ỹđĐ0-9]+/)) if (/^[A-Za-z]{4,}$/.test(w)) { const lw = w.toLowerCase(); cnt.set(lw, (cnt.get(lw) || 0) + 1); }
    });
  }
  for (const [w, n] of cnt) if (n >= 2 && !VIET_SYL.test(w)) brands.add(w);
  return { codes, brands, cats: [...cats] };
}

// Trả { goods: true|false, why } — why chỉ để ghi nhật ký
export function goodsQuestion(text, vocab) {
  const raw = String(text || '').slice(0, 3000);
  const t = ' ' + loose(raw) + ' ';
  if (!t.trim()) return { goods: false, why: 'trong' };
  // 1) có mã / model: khớp mã trong danh mục, hoặc trông như model (chữ + số, dài từ 5)
  for (const m of raw.matchAll(/[A-Za-z0-9][A-Za-z0-9().\-/]{3,45}/g)) {
    const k = normCode(m[0]);
    if (k.length < 4 || !/\d/.test(k)) continue;
    if (vocab?.codes?.has(k)) return { goods: true, why: 'ma:' + k };
    if (/^\d+(H|G|GIO|K|TR|D|VND|NGAY|THANG|NAM|P|PHUT|S|ST|ND|RD|TH)\d*$/.test(k)) continue; // 14h30, 20k, 5tr…
    if (k.length < 5 || !/[A-Z]/.test(k)) continue;
    // một phần mã (vd "t21b120" trong TOSMGTWT21B120UWV(MG)) → vẫn là hỏi hàng
    if (vocab?.codes) for (const c of vocab.codes) if (c.includes(k)) return { goods: true, why: 'ma:' + c };
    if (/\d{2,}/.test(k) || /[A-Z]{2,}/.test(k)) return { goods: true, why: 'model:' + k };
  }
  if (vocab?.codes) for (const k of vocab.codes) if (k.length >= 6 && /\d/.test(k) && t.includes(' ' + k.toLowerCase() + ' ')) return { goods: true, why: 'ma:' + k };
  // 2) số + đơn vị hàng (300 lít, 9kg, 1.5HP, 12000BTU)
  if (UNIT.test(t)) return { goods: true, why: 'don_vi' };
  // 3) loại hàng / chữ về hàng hóa
  for (const c of vocab?.cats || GOODS) if (t.includes(' ' + c + ' ')) return { goods: true, why: 'chu:' + c };
  // 4) tên hãng
  for (const b of vocab?.brands || BRANDS) if (t.includes(' ' + b + ' ')) return { goods: true, why: 'hang:' + b };
  return { goods: false, why: 'khac' };
}
