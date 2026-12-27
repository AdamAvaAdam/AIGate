// Đọc file PDF có sẵn và ghép lại các trang (gộp, tách, lấy vài trang, xóa, xoay, đổi thứ tự) mà giữ nguyên nội dung trang gốc.
// Không cần thư viện ngoài; đọc được bảng xref thường, xref dạng luồng, object stream, và tự dò lại khi xref hỏng.
import zlib from 'node:zlib';
import { PdfWriter, infoObj, imageXObject, imagePage } from './pdf.mjs';

class Name { constructor(v) { this.v = v; } }
class Ref { constructor(n, g) { this.n = n; this.g = g; } }
class Raw { constructor(v) { this.v = v; } } // số, chuỗi, true/false/null: giữ nguyên chữ gốc
class Stream { constructor(dict, data) { this.dict = dict; this.data = data; } }

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set('()<>[]{}/%'.split('').map((c) => c.charCodeAt(0)));

class Parser {
  constructor(buf) { this.b = buf; this.s = buf.toString('latin1'); }
  skip(p) {
    const b = this.b;
    for (;;) {
      while (p < b.length && WS.has(b[p])) p++;
      if (b[p] === 37) { while (p < b.length && b[p] !== 10 && b[p] !== 13) p++; continue; }
      return p;
    }
  }
  token(p) { // chữ thường (số, từ khóa)
    const b = this.b; let e = p;
    while (e < b.length && !WS.has(b[e]) && !DELIM.has(b[e])) e++;
    return { t: this.s.slice(p, e), e };
  }
  value(p, depth = 0) {
    if (depth > 200) throw Error('PDF lồng quá sâu');
    const b = this.b, s = this.s;
    p = this.skip(p);
    const c = s[p];
    if (c === '<' && s[p + 1] === '<') {
      const d = new Map(); p += 2;
      for (;;) {
        p = this.skip(p);
        if (s[p] === '>' && s[p + 1] === '>') { p += 2; break; }
        if (p >= b.length) throw Error('PDF hỏng (từ điển chưa đóng)');
        const k = this.value(p, depth + 1);
        if (!(k.v instanceof Name)) { p = k.p; continue; }
        const v = this.value(k.p, depth + 1);
        d.set(k.v.v, v.v); p = v.p;
      }
      return { v: d, p };
    }
    if (c === '<') { const e = s.indexOf('>', p); if (e < 0) throw Error('PDF hỏng'); return { v: new Raw(s.slice(p, e + 1)), p: e + 1 }; }
    if (c === '[') {
      const a = []; p++;
      for (;;) {
        p = this.skip(p);
        if (s[p] === ']') { p++; break; }
        if (p >= b.length) throw Error('PDF hỏng (mảng chưa đóng)');
        const v = this.value(p, depth + 1); a.push(v.v); p = v.p;
      }
      return { v: a, p };
    }
    if (c === '(') {
      let q = p + 1, lv = 1;
      while (q < b.length && lv) { const ch = s[q]; if (ch === '\\') q++; else if (ch === '(') lv++; else if (ch === ')') lv--; q++; }
      return { v: new Raw(s.slice(p, q)), p: q };
    }
    if (c === '/') { const t = this.token(p + 1); return { v: new Name(t.t), p: t.e }; }
    if (c === ')' || c === '>' || c === ']' || c === '{' || c === '}') return { v: null, p: p + 1 };
    const t = this.token(p);
    if (!t.t) return { v: null, p: p + 1 };
    if (/^\d+$/.test(t.t)) { // có thể là "n g R"
      const p2 = this.skip(t.e), t2 = this.token(p2);
      if (/^\d+$/.test(t2.t)) { const p3 = this.skip(t2.e); if (s[p3] === 'R' && (p3 + 1 >= b.length || WS.has(b[p3 + 1]) || DELIM.has(b[p3 + 1]))) return { v: new Ref(+t.t, +t2.t), p: p3 + 1 }; }
    }
    return { v: t.t === 'null' ? null : new Raw(t.t), p: t.e };
  }
  // "n g obj ... endobj" tại vị trí p
  objAt(p, resolveLen) {
    const s = this.s;
    p = this.skip(p);
    const m = /^(\d+)\s+(\d+)\s+obj/.exec(s.slice(p, p + 40));
    if (!m) throw Error('không thấy đối tượng ở vị trí ' + p);
    const r = this.value(p + m[0].length);
    let v = r.v, q = this.skip(r.p);
    if (v instanceof Map && s.startsWith('stream', q)) {
      q += 6; if (s[q] === '\r') q++; if (s[q] === '\n') q++;
      let len = v.get('Length');
      len = len instanceof Ref ? resolveLen(len) : len;
      len = len instanceof Raw ? parseInt(len.v, 10) : NaN;
      let end = q + len;
      if (!(len >= 0) || !/^\s*endstream/.test(s.slice(end, end + 30))) {
        end = s.indexOf('endstream', q);
        if (end < 0) throw Error('luồng chưa đóng');
        if (s[end - 1] === '\n') end--; if (s[end - 1] === '\r') end--;
      }
      v = new Stream(v, this.b.subarray(q, end));
    }
    return { n: +m[1], v };
  }
}

const num = (x) => (x instanceof Raw ? parseFloat(x.v) : typeof x === 'number' ? x : NaN);
function decode(st) {
  let f = st.dict.get('Filter'); const parms = st.dict.get('DecodeParms');
  f = Array.isArray(f) ? f : f ? [f] : [];
  let d = st.data;
  for (const x of f) {
    if (x.v !== 'FlateDecode' && x.v !== 'Fl') throw Error('chưa đọc được kiểu nén ' + x.v);
    try { d = zlib.inflateSync(d); } catch { d = zlib.inflateSync(d, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); }
  }
  const pm = Array.isArray(parms) ? parms[0] : parms;
  const pred = pm instanceof Map ? num(pm.get('Predictor')) : 1;
  if (pred >= 10) {
    const cols = num(pm.get('Columns')) || 1;
    const out = [], prev = Buffer.alloc(cols);
    for (let i = 0; i + cols < d.length + 1; i += cols + 1) {
      const t = d[i], row = Buffer.from(d.subarray(i + 1, i + 1 + cols));
      for (let x = 0; x < row.length; x++) {
        const a = x ? row[x - 1] : 0, up = prev[x], c = x ? prev[x - 1] : 0;
        if (t === 1) row[x] = (row[x] + a) & 255; else if (t === 2) row[x] = (row[x] + up) & 255; else if (t === 3) row[x] = (row[x] + ((a + up) >> 1)) & 255;
        else if (t === 4) { const pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c); row[x] = (row[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c)) & 255; }
      }
      out.push(row); row.copy(prev);
    }
    d = Buffer.concat(out);
  }
  return d;
}

export function openPdf(buf) {
  if (!Buffer.isBuffer(buf) || buf.toString('latin1', 0, 1024).indexOf('%PDF') < 0) throw Error('file không phải PDF');
  const P = new Parser(buf);
  const s = P.s;
  const xref = new Map(); // n → {off} | {stm, idx}
  let trailer = null;
  const cache = new Map();
  const resolve = (v) => {
    let k = 0;
    while (v instanceof Ref && k++ < 50) v = get(v.n);
    return v;
  };
  function get(n) {
    if (cache.has(n)) return cache.get(n);
    const e = xref.get(n);
    let v = null;
    cache.set(n, null);
    try {
      if (e && e.off !== undefined) { const o = P.objAt(e.off, (r) => resolve(r)); v = o.n === n ? o.v : null; if (o.n !== n) throw Error('lệch'); }
      else if (e && e.stm !== undefined) {
        const st = get(e.stm);
        if (st instanceof Stream) {
          const d = decode(st), sp = new Parser(d), first = num(st.dict.get('First')), cnt = num(st.dict.get('N'));
          let p = 0; const head = [];
          for (let i = 0; i < cnt; i++) { const a = sp.value(p); const b2 = sp.value(a.p); head.push([num(a.v), num(b2.v)]); p = b2.p; }
          const it = head.find((h) => h[0] === n) || head[e.idx];
          if (it) v = sp.value(first + it[1]).v;
        }
      }
    } catch { v = null; }
    cache.set(n, v);
    return v;
  }
  function readXrefAt(off, seen = new Set()) {
    if (seen.has(off) || seen.size > 50) return;
    seen.add(off);
    const p = P.skip(off);
    let tr;
    if (s.startsWith('xref', p)) {
      let q = p + 4;
      for (;;) {
        q = P.skip(q);
        const m = /^(\d+)\s+(\d+)/.exec(s.slice(q, q + 40));
        if (!m) break;
        q += m[0].length;
        const start = +m[1], cnt = +m[2];
        for (let i = 0; i < cnt; i++) {
          q = P.skip(q);
          const e = /^(\d{1,10})\s+(\d{1,5})\s+([nf])/.exec(s.slice(q, q + 30));
          if (!e) break;
          q += e[0].length;
          if (e[3] === 'n' && !xref.has(start + i)) xref.set(start + i, { off: +e[1] });
        }
      }
      q = P.skip(q);
      if (!s.startsWith('trailer', q)) throw Error('thiếu trailer');
      tr = P.value(q + 7).v;
      const xs = tr.get('XRefStm'); if (xs) readXrefAt(num(xs), seen);
    } else {
      const o = P.objAt(p, (r) => { const e = xref.get(r.n); return e?.off !== undefined ? P.objAt(e.off).v : null; });
      if (!(o.v instanceof Stream) || o.v.dict.get('Type')?.v !== 'XRef') throw Error('xref hỏng');
      tr = o.v.dict;
      const W = tr.get('W').map(num), d = decode(o.v), rec = W[0] + W[1] + W[2];
      const idx = (tr.get('Index') || [new Raw('0'), tr.get('Size')]).map(num);
      let k = 0;
      const rd = (pos, len) => { let x = 0; for (let i = 0; i < len; i++) x = x * 256 + d[pos + i]; return x; };
      for (let j = 0; j < idx.length; j += 2) for (let i = 0; i < idx[j + 1]; i++, k++) {
        const pos = k * rec; if (pos + rec > d.length) break;
        const type = W[0] ? rd(pos, W[0]) : 1, f2 = rd(pos + W[0], W[1]), f3 = rd(pos + W[0] + W[1], W[2]);
        const n = idx[j] + i;
        if (xref.has(n)) continue;
        if (type === 1) xref.set(n, { off: f2 }); else if (type === 2) xref.set(n, { stm: f2, idx: f3 });
      }
    }
    if (!trailer) trailer = tr; else for (const [k2, v] of tr) if (!trailer.has(k2)) trailer.set(k2, v);
    const prev = tr.get('Prev'); if (prev) readXrefAt(num(prev), seen);
  }
  function rebuild() { // dò lại toàn bộ file khi xref hỏng
    xref.clear(); cache.clear(); trailer = new Map();
    for (const m of s.matchAll(/(\d+)\s+(\d+)\s+obj\b/g)) xref.set(+m[1], { off: m.index });
    for (const m of s.matchAll(/trailer\s*<</g)) { try { const t = P.value(m.index + 7).v; for (const [k, v] of t) trailer.set(k, v); } catch {} }
    // đối tượng nằm trong object stream
    for (const [n, e] of [...xref]) {
      const v = get(n);
      if (v instanceof Stream && v.dict.get('Type')?.v === 'ObjStm') {
        try { const d = decode(v), sp = new Parser(d), cnt = num(v.dict.get('N')); let p = 0; for (let i = 0; i < cnt; i++) { const a = sp.value(p); const b2 = sp.value(a.p); p = b2.p; if (!xref.has(num(a.v))) xref.set(num(a.v), { stm: n, idx: i }); } } catch {}
      }
      if (!trailer.get('Root') && v instanceof Map && v.get('Type')?.v === 'Catalog') trailer.set('Root', new Ref(n, 0));
      void e;
    }
  }
  try {
    const sx = s.lastIndexOf('startxref');
    if (sx < 0) throw Error('no startxref');
    readXrefAt(parseInt(s.slice(sx + 9, sx + 40).trim(), 10));
    if (!(resolve(trailer.get('Root')) instanceof Map)) throw Error('no root');
  } catch { rebuild(); }
  if (trailer.get('Encrypt')) throw Error('PDF có mật khẩu hoặc bị khóa, chưa mở được');
  const root = resolve(trailer.get('Root'));
  if (!(root instanceof Map)) throw Error('PDF hỏng, không đọc được danh sách trang');

  // Danh sách trang theo thứ tự, kèm thuộc tính kế thừa
  const pages = [];
  const INH = ['Resources', 'MediaBox', 'CropBox', 'Rotate'];
  const walk = (ref, inh, seen) => {
    const node = resolve(ref);
    if (!(node instanceof Map) || pages.length > 5000) return;
    const key = ref instanceof Ref ? ref.n : null;
    if (key !== null) { if (seen.has(key)) return; seen.add(key); }
    const inh2 = { ...inh }; for (const k of INH) if (node.has(k)) inh2[k] = node.get(k);
    const kids = resolve(node.get('Kids'));
    if (node.get('Type')?.v === 'Pages' || (Array.isArray(kids) && !node.has('Contents'))) { for (const k of kids || []) walk(k, inh2, seen); }
    else pages.push({ ref, node, inh: inh2 });
  };
  walk(root.get('Pages'), {}, new Set());
  if (!pages.length) throw Error('không thấy trang nào trong PDF');
  return { pages, resolve, get };
}

// "1-3,5,8-" → [0,1,2,4,7,…] (trang đếm từ 1); trống = tất cả
export function parsePages(spec, n) {
  const t = String(spec ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (!t || t === 'all' || t === 'tatca' || t === 'tấtcả') return [...Array(n).keys()];
  const out = [];
  for (const part of t.split(/[,;]/)) {
    if (!part) continue;
    const p2 = part.replace(/cuối|cuoi|last/g, String(n));
    const m = /^(\d*)-(\d*)$/.exec(p2);
    let a, b;
    if (m) { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : n; } else if (/^\d+$/.test(p2)) a = b = +p2;
    else throw Error(`không hiểu số trang "${part}" (vd "1-3,5,8-")`);
    if (a < 1 || b > n || a > b) throw Error(`trang ${part} nằm ngoài file (file có ${n} trang)`);
    for (let i = a; i <= b; i++) out.push(i - 1);
  }
  if (!out.length) throw Error('chưa chọn trang nào');
  return out;
}

// Ghép trang từ nhiều nguồn: parts = [{pdf: Buffer, pages?: "1-3", rotate?: 90} | {image: Buffer, ext, rotate?}]
export function assemblePdf(parts, title) {
  const w = new PdfWriter();
  const pagesId = w.alloc();
  const kids = [];
  parts.forEach((part, si) => {
    const rot = ((Math.round(Number(part.rotate) || 0) / 90) | 0) * 90;
    if (part.image) {
      const img = imageXObject(w, part.image, part.ext);
      kids.push(imagePage(w, pagesId, img, ((rot % 360) + 360) % 360));
      return;
    }
    const doc = openPdf(part.pdf);
    const sel = parsePages(part.pages, doc.pages.length);
    const map = new Map(); // số đối tượng cũ → mới
    const pageNew = new Map();
    for (const i of new Set(sel)) { const pg = doc.pages[i]; if (pg.ref instanceof Ref) pageNew.set(pg.ref.n, null); }
    const queue = [];
    const idOf = (n) => { if (!map.has(n)) { const id = w.alloc(); map.set(n, id); queue.push(n); } return map.get(n); };
    const ser = (v, depth = 0) => {
      if (depth > 100) return 'null';
      if (v === null || v === undefined) return 'null';
      if (v instanceof Ref) {
        if (pageNew.has(v.n)) return pageNew.get(v.n) ? `${pageNew.get(v.n)} 0 R` : 'null';
        const t = doc.resolve(v);
        if (t instanceof Map && (t.get('Type')?.v === 'Page' || t.get('Type')?.v === 'Pages')) return 'null'; // liên kết tới trang không lấy
        if (t === null) return 'null';
        return `${idOf(v.n)} 0 R`;
      }
      if (v instanceof Name) return '/' + v.v;
      if (v instanceof Raw) return v.v;
      if (Array.isArray(v)) return '[' + v.map((x) => ser(x, depth + 1)).join(' ') + ']';
      if (v instanceof Map) {
        let o = '<<';
        for (const [k, x] of v) { if (k === 'Parent' || k === 'P' || k === 'StructParent' || k === 'StructParents') continue; o += `/${k} ${ser(x, depth + 1)}`; }
        return o + '>>';
      }
      return 'null';
    };
    const serStream = (st) => { const d = new Map(st.dict); d.delete('Length'); return `${ser(d).slice(0, -2)}/Length ${st.data.length}>>`; };
    // Trang được chọn (một trang chọn nhiều lần thì chép thành nhiều trang)
    for (const i of sel) {
      const pg = doc.pages[i];
      const d = new Map(pg.node);
      for (const k of ['Resources', 'MediaBox', 'CropBox']) if (!d.has(k) && pg.inh[k] !== undefined) d.set(k, pg.inh[k]);
      if (!d.has('MediaBox')) d.set('MediaBox', [new Raw('0'), new Raw('0'), new Raw('595.28'), new Raw('841.89')]);
      const r0 = num(doc.resolve(pg.inh.Rotate)) || 0;
      const r = (((r0 + rot) % 360) + 360) % 360;
      d.delete('Rotate'); d.delete('B'); d.delete('Thumb'); d.delete('Parent');
      const id = w.alloc();
      if (pg.ref instanceof Ref && !pageNew.get(pg.ref.n)) pageNew.set(pg.ref.n, id);
      kids.push({ id, d, r });
    }
    for (const k of kids.filter((x) => x.d)) {
      w.set(k.id, `${ser(k.d).slice(0, -2)}/Parent ${pagesId} 0 R${k.r ? ` /Rotate ${k.r}` : ''}>>`);
      k.d = null;
    }
    while (queue.length) {
      const n = queue.shift();
      const v = doc.get(n);
      if (v instanceof Stream) w.set(map.get(n), serStream(v), v.data);
      else w.set(map.get(n), ser(v));
    }
    void si;
  });
  const ids = kids.map((k) => (typeof k === 'number' ? k : k.id));
  if (!ids.length) throw Error('chưa có trang nào');
  w.set(pagesId, `<< /Type /Pages /Kids [${ids.map((k) => k + ' 0 R').join(' ')}] /Count ${ids.length} >>`);
  const root = w.add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  return { buf: w.finish(root, infoObj(w, title)), pages: ids.length };
}

export function pdfPageCount(buf) { return openPdf(buf).pages.length; }
