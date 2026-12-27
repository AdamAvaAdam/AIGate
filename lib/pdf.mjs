// Tạo file PDF không cần thư viện ngoài: báo cáo từ Markdown (khổ A4, tiếng Việt đủ dấu) và ảnh chụp → PDF.
// Phông Liberation Serif (kiểu Times New Roman, giấy phép SIL OFL) được nhúng, chỉ giữ các chữ đã dùng.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { loadFont } from './ttf.mjs';
import { parseBlocks, runs } from './report.mjs';

const FONT_DIR = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'fonts');
const FONT_FILES = { R: 'LiberationSerif-Regular.ttf', B: 'LiberationSerif-Bold.ttf', I: 'LiberationSerif-Italic.ttf', BI: 'LiberationSerif-BoldItalic.ttf' };
const FONTS = {};
function font(k) {
  if (!FONTS[k]) { const buf = fs.readFileSync(path.join(FONT_DIR, FONT_FILES[k])); FONTS[k] = { buf, f: loadFont(buf) }; }
  return FONTS[k].f;
}

const A4 = [595.28, 841.89];
const MM = 72 / 25.4;
const num = (x) => { const r = Math.round(x * 100) / 100; return Object.is(r, -0) ? '0' : String(r); };

// ---------- Ghi file PDF ----------
export class PdfWriter {
  constructor() { this.objs = [null]; }
  alloc() { this.objs.push(null); return this.objs.length - 1; }
  set(id, body, stream) { this.objs[id] = { body, stream }; return id; }
  add(body, stream) { return this.set(this.alloc(), body, stream); }
  // stream: Buffer; dict là chuỗi '<< ... >>' chưa có /Length
  addStream(dictInner, data, { compress = true } = {}) {
    let d = Buffer.isBuffer(data) ? data : Buffer.from(data, 'latin1');
    let extra = '';
    if (compress) { d = zlib.deflateSync(d); extra = '/Filter /FlateDecode '; }
    return this.add(`<< ${dictInner} ${extra}/Length ${d.length} >>`, d);
  }
  finish(rootId, infoId) {
    const parts = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
    let pos = parts[0].length;
    const offs = [];
    for (let i = 1; i < this.objs.length; i++) {
      const o = this.objs[i] || { body: 'null' };
      offs[i] = pos;
      const head = Buffer.from(`${i} 0 obj\n${o.body}\n`, 'latin1');
      const chunk = o.stream ? Buffer.concat([head, Buffer.from('stream\n', 'latin1'), o.stream, Buffer.from('\nendstream\nendobj\n', 'latin1')]) : Buffer.concat([head, Buffer.from('endobj\n', 'latin1')]);
      parts.push(chunk); pos += chunk.length;
    }
    let xref = `xref\n0 ${this.objs.length}\n0000000000 65535 f \n`;
    for (let i = 1; i < this.objs.length; i++) xref += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    xref += `trailer\n<< /Size ${this.objs.length} /Root ${rootId} 0 R${infoId ? ` /Info ${infoId} 0 R` : ''} >>\nstartxref\n${pos}\n%%EOF\n`;
    parts.push(Buffer.from(xref, 'latin1'));
    return Buffer.concat(parts);
  }
}

// Chuỗi văn bản PDF (UTF-16BE có BOM) cho tiêu đề
export const pdfText = (s) => '<FEFF' + Buffer.from(String(s), 'utf16le').swap16().toString('hex').toUpperCase() + '>';
export function infoObj(w, title) {
  const d = new Date(); const p = (x) => String(x).padStart(2, '0');
  const date = `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  return w.add(`<< /Title ${pdfText(title || 'Tài liệu')} /Producer (AIGate) /Creator (AIGate) /CreationDate (${date}) >>`);
}

// ---------- Phông nhúng ----------
class FontUse {
  constructor(key, res) { this.key = key; this.res = res; this.f = font(key); this.used = new Map(); }
  // chữ → danh sách glyph id (chữ không có trong phông thay bằng "?")
  glyphs(text) {
    const out = [];
    for (const ch of String(text).normalize('NFC')) {
      const cp = ch.codePointAt(0);
      if (cp < 32) continue;
      let g = this.f.gidOf(cp);
      if (!g) { const d = ch.normalize('NFD'); g = this.f.gidOf(d.codePointAt(0)); if (!g) g = this.f.gidOf(63); }
      if (!this.used.has(g)) this.used.set(g, cp);
      out.push(g);
    }
    return out;
  }
  width(text, size) { let w = 0; for (const g of this.glyphs(text)) w += this.f.adv(g); return (w * size) / this.f.upm; }
  hex(text) { return '<' + this.glyphs(text).map((g) => g.toString(16).padStart(4, '0')).join('') + '>'; }
  write(w) {
    const f = this.f, sc = 1000 / f.upm;
    const tag = Array.from({ length: 6 }, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random() * 26)]).join('');
    const name = `${tag}+LiberationSerif${{ R: '', B: '-Bold', I: '-Italic', BI: '-BoldItalic' }[this.key]}`;
    const gids = [...this.used.keys()].sort((a, b) => a - b);
    const sub = f.subset(gids);
    const ff = w.add(`<< /Length1 ${sub.length} /Filter /FlateDecode /Length 0 >>`, null);
    const z = zlib.deflateSync(sub);
    w.set(ff, `<< /Length1 ${sub.length} /Filter /FlateDecode /Length ${z.length} >>`, z);
    const flags = 2 | 32 | (this.key.includes('I') ? 64 : 0);
    const fd = w.add(`<< /Type /FontDescriptor /FontName /${name} /Flags ${flags} /FontBBox [${f.bbox.map((v) => Math.round(v * sc)).join(' ')}] /ItalicAngle ${num(f.italicAngle)} /Ascent ${Math.round(f.ascent * sc)} /Descent ${Math.round(f.descent * sc)} /CapHeight ${Math.round(f.capHeight * sc)} /StemV ${this.key.includes('B') ? 140 : 80} /FontFile2 ${ff} 0 R >>`);
    const W = gids.map((g) => `${g} [${Math.round(f.adv(g) * sc)}]`).join(' ');
    const cid = w.add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${fd} 0 R /DW 1000 /W [${W}] /CIDToGIDMap /Identity >>`);
    const hex16 = (cp) => Buffer.from(String.fromCodePoint(cp), 'utf16le').swap16().toString('hex').toUpperCase();
    let cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
    const pairs = gids.filter((g) => g).map((g) => `<${g.toString(16).padStart(4, '0')}> <${hex16(this.used.get(g))}>`);
    for (let i = 0; i < pairs.length; i += 100) { const c = pairs.slice(i, i + 100); cmap += `${c.length} beginbfchar\n${c.join('\n')}\nendbfchar\n`; }
    cmap += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
    const tu = w.addStream('', cmap);
    return w.add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${tu} 0 R >>`);
  }
}

// ---------- Dàn trang báo cáo ----------
const NUM_RE = /^[-+]?[\d.,]+(\s?(đ|%|vnđ))?$/i;
export function markdownToPdf(title, md, opts = {}) {
  const [PW, PH] = A4;
  const ML = 22 * MM, MR = 16 * MM, MT = 18 * MM, MB = 20 * MM;
  const CW = PW - ML - MR;
  const BODY = opts.size || 12;
  const fonts = {};
  const F = (k) => (fonts[k] ||= new FontUse(k, '/F' + (Object.keys(fonts).length + 1)));
  F('R');
  const keyOf = (b, i) => (b && i ? 'BI' : b ? 'B' : i ? 'I' : 'R');

  const pages = [];
  let cur, y;
  const newPage = () => { cur = []; pages.push(cur); y = PH - MT; };
  newPage();
  const ensure = (h) => { if (y - h < MB) newPage(); };

  // Tách đoạn chạy thành từ có định dạng; mỗi phần tử {t, k} hoặc {br:1}
  function words(text, bold) {
    const out = [];
    for (const r of runs(String(text))) {
      const k = keyOf(bold || r.b, r.i);
      const lines = r.s.split('\n');
      lines.forEach((ln, li) => {
        if (li) out.push({ br: 1 });
        const parts = ln.split(/(\s+)/);
        for (const p of parts) {
          if (!p) continue;
          if (/^\s+$/.test(p)) out.push({ sp: 1, k });
          else out.push({ t: p, k });
        }
      });
    }
    return out;
  }
  // Ngắt dòng theo bề rộng; từ quá dài thì cắt theo chữ
  function wrap(ws, width, size) {
    const lines = [];
    let line = [], lw = 0, pendingSp = 0;
    const spW = (k) => F(k).width(' ', size);
    const push = (hard) => { lines.push({ items: line, w: lw, hard }); line = []; lw = 0; pendingSp = 0; };
    for (const it of ws) {
      if (it.br) { push(true); continue; }
      if (it.sp) { if (line.length) pendingSp = spW(it.k); continue; }
      let t = it.t;
      let tw = F(it.k).width(t, size);
      while (tw > width) {
        if (line.length) push(true);
        let cut = '';
        for (const ch of t) { if (F(it.k).width(cut + ch, size) > width && cut) break; cut += ch; }
        line.push({ t: cut, k: it.k, w: F(it.k).width(cut, size), sp: 0 }); lw = line[0].w; push(false);
        t = t.slice(cut.length); tw = F(it.k).width(t, size);
        if (!t) break;
      }
      if (!t) continue;
      if (line.length && lw + pendingSp + tw > width) push(false);
      const sp = line.length ? pendingSp : 0;
      line.push({ t, k: it.k, w: tw, sp });
      lw += sp + tw; pendingSp = 0;
    }
    if (line.length || !lines.length) push(true);
    return lines;
  }
  function drawLine(ln, x, yy, size, width, align, justify) {
    let xx = x;
    let extra = 0;
    if (align === 'center') xx = x + (width - ln.w) / 2;
    else if (align === 'right') xx = x + width - ln.w;
    else if (justify && !ln.hard && ln.items.length > 1) { extra = (width - ln.w) / (ln.items.length - 1); if (extra > size * 0.9) extra = 0; }
    let first = true;
    for (const it of ln.items) {
      if (!first) xx += it.sp + extra;
      first = false;
      const fu = F(it.k);
      cur.push(`BT ${fu.res} ${num(size)} Tf 1 0 0 1 ${num(xx)} ${num(yy)} Tm ${fu.hex(it.t)} Tj ET`);
      xx += it.w;
    }
  }
  function para(text, { size = BODY, bold = false, align = 'left', justify = true, indent = 0, before = 0, after = 6, keep = 0, lead = 1.35, marker } = {}) {
    const lh = size * lead;
    const lines = wrap(words(text, bold), CW - indent, size);
    if (before && y < PH - MT - 1) y -= before;
    ensure(lh * Math.min(lines.length, 2) + keep);
    lines.forEach((ln, i) => {
      ensure(lh);
      const base = y - size * 0.95;
      if (marker && i === 0) { const fu = F('R'); cur.push(`BT ${fu.res} ${num(size)} Tf 1 0 0 1 ${num(ML + indent - marker.w)} ${num(base)} Tm ${fu.hex(marker.t)} Tj ET`); }
      drawLine(ln, ML + indent, base, size, CW - indent, align, justify);
      y -= lh;
    });
    y -= after;
  }
  function table(rows) {
    const cols = Math.max(...rows.map((r) => r.length));
    const size = BODY - 1.5, pad = 4, lh = size * 1.3;
    const cellWords = rows.map((r, ri) => Array.from({ length: cols }, (_, ci) => words(r[ci] ?? '', ri === 0)));
    const natural = Array(cols).fill(0), minW = Array(cols).fill(0);
    cellWords.forEach((r) => r.forEach((ws, ci) => {
      const ln = wrap(ws, 1e6, size);
      for (const l of ln) natural[ci] = Math.max(natural[ci], l.w + 2 * pad);
      for (const it of ws) if (it.t) minW[ci] = Math.max(minW[ci], Math.min(F(it.k).width(it.t, size), CW / cols) + 2 * pad);
    }));
    const sumN = natural.reduce((a, b) => a + b, 0);
    let widths;
    if (sumN <= CW) widths = natural.map((n) => n + (CW - sumN) * (n / sumN));
    else {
      const sumM = minW.reduce((a, b) => a + b, 0);
      if (sumM >= CW) widths = minW.map((m) => (m * CW) / sumM);
      else { const room = CW - sumM, extra = natural.map((n, i) => n - minW[i]), se = extra.reduce((a, b) => a + b, 0) || 1; widths = minW.map((m, i) => m + (room * extra[i]) / se); }
    }
    const xs = [ML]; for (const w of widths) xs.push(xs.at(-1) + w);
    const laid = cellWords.map((r) => r.map((ws, ci) => wrap(ws, widths[ci] - 2 * pad, size)));
    const heights = laid.map((r) => Math.max(...r.map((c) => c.length)) * lh + 2 * pad - 2);
    const drawRow = (ri) => {
      const h = heights[ri];
      const top = y;
      if (ri === 0) cur.push(`0.906 0.937 0.925 rg ${num(ML)} ${num(top - h)} ${num(CW)} ${num(h)} re f 0 g`);
      cur.push(`0.47 G 0.6 w ${num(ML)} ${num(top - h)} ${num(CW)} ${num(h)} re S` + xs.slice(1, -1).map((x) => ` ${num(x)} ${num(top)} m ${num(x)} ${num(top - h)} l S`).join('') + ' 0 G');
      laid[ri].forEach((lines, ci) => {
        const txt = (rows[ri][ci] ?? '').trim();
        const align = ri && NUM_RE.test(txt) ? 'right' : 'left';
        lines.forEach((ln, li) => drawLine(ln, xs[ci] + pad, top - pad - size * 0.9 - li * lh + 1, size, widths[ci] - 2 * pad, align, false));
      });
      y -= h;
    };
    y -= 2;
    ensure(heights[0] + (heights[1] || 0));
    drawRow(0);
    for (let ri = 1; ri < rows.length; ri++) {
      if (y - heights[ri] < MB) { newPage(); drawRow(0); }
      drawRow(ri);
    }
    y -= 10;
  }

  const blocks = parseBlocks(md);
  for (const b of blocks) {
    if (b.t === 'h') {
      const size = { 1: 16, 2: 14, 3: 13, 4: 12 }[b.lv];
      para(b.lv === 1 ? b.text.toLocaleUpperCase('vi') : b.text, { size, bold: true, align: b.lv === 1 ? 'center' : 'left', justify: false, before: b.lv === 1 ? 0 : 8, after: 5, keep: BODY * 2.8 });
    } else if (b.t === 'p') para(b.text);
    else if (b.t === 'hr') { y -= 6; ensure(4); cur.push(`0.6 G 0.7 w ${num(ML)} ${num(y)} m ${num(ML + CW)} ${num(y)} l S 0 G`); y -= 10; }
    else if (b.t === 'ul' || b.t === 'ol') {
      b.items.forEach((it, i) => {
        const t = b.t === 'ol' ? `${i + 1}.` : '•';
        const mw = F('R').width(t + ' ', BODY);
        para(it, { indent: 22, after: 3, justify: false, marker: { t, w: Math.max(mw, 10) + 2 } });
      });
      y -= 4;
    } else if (b.t === 'table') table(b.rows);
  }

  // Ghép trang + số trang
  const w = new PdfWriter();
  const pagesId = w.alloc();
  const total = pages.length;
  const kids = [];
  const fr = F('R');
  const footers = pages.map((_, i) => {
    const t = `Trang ${i + 1}/${total}`;
    return `0.35 g BT ${fr.res} 9 Tf 1 0 0 1 ${num((PW - fr.width(t, 9)) / 2)} ${num(MB / 2)} Tm ${fr.hex(t)} Tj ET 0 g`;
  });
  const fontRefs = Object.values(fonts).map((fu) => `${fu.res} ${fu.write(w)} 0 R`).join(' ');
  const resId = w.add(`<< /Font << ${fontRefs} >> /ProcSet [/PDF /Text] >>`);
  pages.forEach((ops, i) => {
    const cs = w.addStream('', ops.join('\n') + '\n' + footers[i]);
    kids.push(w.add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources ${resId} 0 R /Contents ${cs} 0 R >>`));
  });
  w.set(pagesId, `<< /Type /Pages /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`);
  const root = w.add(`<< /Type /Catalog /Pages ${pagesId} 0 R /Lang (vi-VN) >>`);
  return { buf: w.finish(root, infoObj(w, title)), pages: total };
}

// ---------- Ảnh → đối tượng ảnh PDF ----------
function jpegInfo(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw Error('không phải JPEG');
  let p = 2, orient = 1, info = null;
  while (p + 4 < b.length) {
    if (b[p] !== 0xff) { p++; continue; }
    const m = b[p + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
    const len = b.readUInt16BE(p + 2);
    if (m === 0xe1 && b.toString('latin1', p + 4, p + 10) === 'Exif\0\0') {
      const t = p + 10; const le = b.toString('latin1', t, t + 2) === 'II';
      const r16 = (o) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o)), r32 = (o) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
      try { const ifd = t + r32(t + 4); const n = r16(ifd); for (let i = 0; i < n; i++) { const e = ifd + 2 + 12 * i; if (r16(e) === 0x0112) orient = r16(e + 8); } } catch {}
    }
    if ((m >= 0xc0 && m <= 0xcf) && ![0xc4, 0xc8, 0xcc].includes(m)) {
      info = { h: b.readUInt16BE(p + 5), w: b.readUInt16BE(p + 7), comps: b[p + 9] };
      break;
    }
    p += 2 + len;
  }
  if (!info) throw Error('JPEG hỏng');
  return { ...info, orient };
}
function pngImage(w, b) {
  if (b.readUInt32BE(0) !== 0x89504e47) throw Error('không phải PNG');
  let p = 8, ihdr, plte, trns; const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') ihdr = { w: d.readUInt32BE(0), h: d.readUInt32BE(4), depth: d[8], ct: d[9], il: d[12] };
    else if (type === 'PLTE') plte = d; else if (type === 'tRNS') trns = d; else if (type === 'IDAT') idat.push(d); else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (!ihdr) throw Error('PNG hỏng');
  if (ihdr.il) throw Error('ảnh PNG đan xen (interlaced) chưa hỗ trợ, lưu lại dạng JPG');
  const { w: W, h: H, depth, ct } = ihdr;
  const chans = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct];
  if (depth !== 8 && !(ct === 3 && depth <= 8) && !(ct === 0 && depth <= 8)) throw Error('ảnh PNG 16-bit chưa hỗ trợ, lưu lại dạng JPG');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = Math.max(1, (chans * depth) >> 3), stride = Math.ceil((W * chans * depth) / 8);
  const out = Buffer.alloc(stride * H);
  for (let y = 0; y < H; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[o + x - bpp] : 0, up = y ? out[o - stride + x] : 0, c = y && x >= bpp ? out[o - stride + x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      out[o + x] = v & 255;
    }
  }
  if (ct === 3) {
    const pal = `[/Indexed /DeviceRGB ${plte.length / 3 - 1} <${plte.toString('hex')}>]`;
    let smask = '';
    if (trns && depth === 8) {
      const al = Buffer.alloc(W * H, 255);
      for (let i = 0; i < W * H; i++) { const ix = out[i]; if (ix < trns.length) al[i] = trns[ix]; }
      smask = ` /SMask ${w.addStream(`/Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceGray /BitsPerComponent 8`, al)} 0 R`;
    }
    return { id: w.addStream(`/Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace ${pal} /BitsPerComponent ${depth}${smask}`, out), w: W, h: H, orient: 1 };
  }
  if (ct === 0) return { id: w.addStream(`/Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceGray /BitsPerComponent ${depth}`, out), w: W, h: H, orient: 1 };
  const col = ct === 4 ? 1 : 3;
  const color = Buffer.alloc(W * H * col), alpha = ct === 4 || ct === 6 ? Buffer.alloc(W * H) : null;
  for (let i = 0; i < W * H; i++) {
    for (let c = 0; c < col; c++) color[i * col + c] = out[i * chans + c];
    if (alpha) alpha[i] = out[i * chans + col];
  }
  const sm = alpha ? ` /SMask ${w.addStream(`/Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceGray /BitsPerComponent 8`, alpha)} 0 R` : '';
  return { id: w.addStream(`/Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /${col === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8${sm}`, color), w: W, h: H, orient: 1 };
}
export function imageXObject(w, buf, ext) {
  ext = String(ext || '').toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg' || (buf[0] === 0xff && buf[1] === 0xd8)) {
    const j = jpegInfo(buf);
    const cs = j.comps === 1 ? '/DeviceGray' : j.comps === 4 ? '/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]' : '/DeviceRGB';
    return { id: w.add(`<< /Type /XObject /Subtype /Image /Width ${j.w} /Height ${j.h} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${buf.length} >>`, buf), w: j.w, h: j.h, orient: j.orient };
  }
  if (ext === 'png' || buf.readUInt32BE(0) === 0x89504e47) return pngImage(w, buf);
  throw Error(`ảnh .${ext || '?'} chưa đưa vào PDF được, gửi ảnh JPG hoặc PNG`);
}
// Một trang A4 chứa trọn ảnh (xoay theo EXIF của điện thoại), lề 10 mm; ảnh ngang thì trang ngang
export function imagePage(w, parentId, img, rotate = 0) {
  const sideways = [5, 6, 7, 8].includes(img.orient);
  const iw = sideways ? img.h : img.w, ih = sideways ? img.w : img.h;
  const [PW, PH] = iw > ih ? [A4[1], A4[0]] : A4;
  const m = 10 * MM;
  const s = Math.min((PW - 2 * m) / iw, (PH - 2 * m) / ih);
  const dw = iw * s, dh = ih * s, x = (PW - dw) / 2, y = (PH - dh) / 2;
  // ma trận vẽ ảnh đơn vị [0,1]² vào khung (x,y,dw,dh) theo hướng EXIF
  const M = {
    1: [dw, 0, 0, dh, x, y], 2: [-dw, 0, 0, dh, x + dw, y], 3: [-dw, 0, 0, -dh, x + dw, y + dh], 4: [dw, 0, 0, -dh, x, y + dh],
    5: [0, -dh, -dw, 0, x + dw, y + dh], 6: [0, -dh, dw, 0, x, y + dh], 7: [0, dh, dw, 0, x, y], 8: [0, dh, -dw, 0, x + dw, y],
  }[img.orient] || [dw, 0, 0, dh, x, y];
  const cs = w.addStream('', `q ${M.map(num).join(' ')} cm /Im0 Do Q`);
  return w.add(`<< /Type /Page /Parent ${parentId} 0 R /MediaBox [0 0 ${num(PW)} ${num(PH)}]${rotate ? ` /Rotate ${rotate}` : ''} /Resources << /XObject << /Im0 ${img.id} 0 R >> /ProcSet [/PDF /ImageC /ImageB] >> /Contents ${cs} 0 R >>`);
}
