// 0.48.0: đọc chữ trong Word đời cũ (.doc), PowerPoint (.pptx), RTF — chỉ dùng thư viện có sẵn của Node.
import { readCfb } from './cfb.mjs';
import { readZip } from './zip.mjs';

const cp1252 = new TextDecoder('windows-1252');

// Word 97–2003: đọc bảng mảnh (piece table) để lấy đúng thứ tự chữ
export function readDoc(buf) {
  const st = readCfb(buf);
  const wd = st.get('WordDocument');
  if (!wd || wd.length < 0x1aa || wd.readUInt16LE(0) !== 0xa5ec) throw new Error('File .doc không đúng định dạng Word 97–2003');
  const flags = wd.readUInt16LE(0x0a);
  if (flags & 0x0100) throw Object.assign(new Error('File .doc có mật khẩu: mở bằng Word, bỏ mật khẩu rồi gửi lại.'), { code: 400 });
  const tbl = st.get(flags & 0x0200 ? '1Table' : '0Table');
  if (!tbl) throw new Error('File .doc thiếu bảng dữ liệu');
  const fcClx = wd.readUInt32LE(0x1a2), lcbClx = wd.readUInt32LE(0x1a6);
  const clx = tbl.subarray(fcClx, fcClx + lcbClx);
  let p = 0;
  while (p < clx.length && clx[p] === 0x01) p += 3 + clx.readUInt16LE(p + 1); // bỏ Prc
  if (clx[p] !== 0x02) throw new Error('File .doc không đọc được bảng mảnh chữ');
  const lcb = clx.readUInt32LE(p + 1);
  const plc = clx.subarray(p + 5, p + 5 + lcb);
  const n = Math.floor((lcb - 4) / 12);
  let text = '';
  for (let i = 0; i < n; i++) {
    const cp0 = plc.readUInt32LE(i * 4), cp1 = plc.readUInt32LE((i + 1) * 4);
    const pcd = plc.subarray((n + 1) * 4 + i * 8, (n + 1) * 4 + i * 8 + 8);
    let fc = pcd.readUInt32LE(2);
    const len = Math.max(0, cp1 - cp0);
    if (fc & 0x40000000) { fc = (fc & ~0x40000000) >>> 1; text += cp1252.decode(wd.subarray(fc, fc + len)); }
    else text += wd.toString('utf16le', fc, fc + len * 2);
    if (text.length > 2_000_000) break;
  }
  // Trường (field): bỏ mã trường (giữa 0x13 và 0x14), giữ phần kết quả (giữa 0x14 và 0x15)
  let out = '', depth = 0, inCode = [];
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (c === 0x13) { depth++; inCode.push(true); continue; }
    if (c === 0x14) { if (depth) inCode[inCode.length - 1] = false; continue; }
    if (c === 0x15) { if (depth) { depth--; inCode.pop(); } continue; }
    if (inCode.some(Boolean)) continue;
    if (c === 0x0d || c === 0x0b || c === 0x0c) out += '\n';
    else if (c === 0x07) out += '\t';
    else if (c === 0x09 || c >= 0x20) out += ch;
  }
  return out.replace(/\t\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&');

// PowerPoint .pptx: chữ từng trang chiếu (kể cả bảng), theo đúng thứ tự trang
export function readPptx(buf) {
  const z = readZip(buf);
  const slides = [...z.keys()].map((k) => /^ppt\/slides\/slide(\d+)\.xml$/.exec(k)).filter(Boolean).sort((a, b) => +a[1] - +b[1]);
  const parts = slides.map((m, i) => {
    const xml = z.get(m[0]).toString('utf8');
    const paras = [];
    for (const pm of xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) || []) {
      const t = [...pm.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((x) => unxml(x[1])).join('');
      if (t.trim()) paras.push(t);
    }
    return paras.length ? `### Trang ${i + 1}\n${paras.join('\n')}` : '';
  }).filter(Boolean);
  return parts.join('\n\n');
}

// RTF: bỏ mã định dạng, giữ chữ (kể cả tiếng Việt \uNNNN)
export function readRtf(buf) {
  let s = buf.toString('latin1');
  s = s.replace(/\{\\\*[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, '').replace(/\{\\(fonttbl|colortbl|stylesheet|info)[\s\S]*?\}\s*\}/g, '');
  let out = '', skipUc = 1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') {
      const m = /^\\([a-z]+)(-?\d+)? ?|^\\'([0-9a-f]{2})|^\\([\\{}])/i.exec(s.slice(i, i + 40));
      if (!m) continue;
      i += m[0].length - 1;
      if (m[3]) out += cp1252.decode(Buffer.from([parseInt(m[3], 16)]));
      else if (m[4]) out += m[4];
      else if (m[1] === 'u') { let cp = +m[2]; if (cp < 0) cp += 65536; out += String.fromCharCode(cp); for (let k = 0; k < skipUc; k++) i += s[i + 1] === '\\' && s[i + 2] === "'" ? 4 : 1; }
      else if (m[1] === 'uc') skipUc = +m[2] || 0;
      else if (m[1] === 'par' || m[1] === 'line') out += '\n';
      else if (m[1] === 'tab' || m[1] === 'cell') out += '\t';
      else if (m[1] === 'row') out += '\n';
      continue;
    }
    if (ch === '{' || ch === '}' || ch === '\r' || ch === '\n') continue;
    out += ch;
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
