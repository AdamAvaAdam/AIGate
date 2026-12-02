// Điền số vào CHÍNH file Excel gốc: chỉ thay giá trị ô, giữ nguyên màu, khung, ô gộp, độ rộng, công thức.
// Hỗ trợ file có tiền tố thẻ (<x:row>, <x:c>) do Bravo/.NET xuất.
import { readZip, writeZip } from './zip.mjs';

const unxml = (s) => String(s)
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function colNum(letters) { let n = 0; for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n; }
export function splitRef(ref) {
  const m = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/i.exec(String(ref || '').trim());
  if (!m) return null;
  return { col: m[1].toUpperCase(), row: +m[2], ref: m[1].toUpperCase() + m[2] };
}

// Tiền tố thẻ của phần chính SpreadsheetML ('' hoặc 'x:')
function prefixOf(xml, root) {
  const m = new RegExp(`<([A-Za-z_][\\w.-]*:)?${root}\\b`).exec(xml);
  return m && m[1] ? m[1] : '';
}

function sheetPaths(z) {
  const wb = z.get('xl/workbook.xml')?.toString('utf8') || '';
  const rels = z.get('xl/_rels/workbook.xml.rels')?.toString('utf8') || '';
  const relMap = {};
  for (const m of rels.matchAll(/<(?:[\w.-]+:)?Relationship\b([^>]*)\/?>/g)) {
    const id = (/\bId="([^"]+)"/.exec(m[1]) || [])[1];
    const target = (/\bTarget="([^"]+)"/.exec(m[1]) || [])[1];
    if (id && target) relMap[id] = target;
  }
  const out = [];
  for (const m of wb.matchAll(/<(?:[\w.-]+:)?sheet\b([^>]*?)\/?>/g)) {
    const name = unxml((/\bname="([^"]*)"/.exec(m[1]) || [])[1] || '');
    const rid = (/\br:id="([^"]*)"/.exec(m[1]) || /\b[\w.-]+:id="([^"]*)"/.exec(m[1]) || [])[1];
    let t = relMap[rid] || '';
    t = t.replace(/^\//, '');
    if (!t.startsWith('xl/')) t = 'xl/' + t;
    out.push({ name, path: t });
  }
  return out;
}

function sharedStrings(z) {
  const xml = z.get('xl/sharedStrings.xml')?.toString('utf8');
  if (!xml) return [];
  const p = prefixOf(xml, 'sst');
  const out = [];
  for (const m of xml.matchAll(new RegExp(`<${reEsc(p)}si>([\\s\\S]*?)</${reEsc(p)}si>`, 'g'))) {
    let s = '';
    for (const t of m[1].matchAll(new RegExp(`<${reEsc(p)}t(?:\\s[^>]*)?>([\\s\\S]*?)</${reEsc(p)}t>`, 'g'))) s += unxml(t[1]);
    out.push(s);
  }
  return out;
}

// Đọc từng ô kèm địa chỉ + công thức (để AI biết điền ô nào, ô nào là công thức)
export function readCells(buf) {
  const z = readZip(buf);
  const ss = sharedStrings(z);
  return sheetPaths(z).map(({ name, path }) => {
    const xml = z.get(path)?.toString('utf8') || '';
    const p = reEsc(prefixOf(xml, 'worksheet'));
    const cells = [];
    const cre = new RegExp(`<${p}c\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${p}c>)`, 'g');
    for (const m of xml.matchAll(cre)) {
      const ref = (/\br="([A-Z]+\d+)"/.exec(m[1]) || [])[1];
      if (!ref) continue;
      const t = (/\bt="([^"]*)"/.exec(m[1]) || [])[1];
      const inner = m[2] || '';
      const f = (new RegExp(`<${p}f\\b[^>]*>([\\s\\S]*?)</${p}f>`).exec(inner) || [])[1];
      const v = (new RegExp(`<${p}v>([\\s\\S]*?)</${p}v>`).exec(inner) || [])[1];
      let val = '';
      if (t === 's') val = ss[+v] ?? '';
      else if (t === 'inlineStr') { for (const x of inner.matchAll(new RegExp(`<${p}t(?:\\s[^>]*)?>([\\s\\S]*?)</${p}t>`, 'g'))) val += unxml(x[1]); }
      else if (v !== undefined) val = unxml(v);
      const merged = /<[\w.-]*:?f\b[^>]*\bt="shared"/.test(inner) && !f ? '(công thức dùng chung)' : '';
      if (val === '' && !f && !merged) continue;
      cells.push({ ref, value: val, formula: f ? '=' + unxml(f) : merged });
    }
    return { name, cells };
  }).filter((s) => s.cells.length);
}

// Văn bản cho AI: "Dòng 5 | A: Doanh thu | B: (trống) | D: =B5*C5"
export function cellsToText(sheets, maxCells = 6000) {
  let count = 0; const parts = [];
  for (const s of sheets) {
    const byRow = new Map();
    for (const c of s.cells) {
      const r = splitRef(c.ref);
      if (!byRow.has(r.row)) byRow.set(r.row, []);
      byRow.get(r.row).push(c);
    }
    const lines = [`### Sheet "${s.name}"`];
    // Gộp các dòng mẫu lặp lại (chỉ có công thức giống nhau theo dòng) để AI đọc gọn
    let run = null;
    const flush = () => { if (run && run.to > run.from) lines.push(`Dòng ${run.from + 1}–${run.to} | (giống dòng ${run.from}: chỉ có công thức, chưa nhập số)`); run = null; };
    for (const [row, cs] of [...byRow].sort((a, b) => a[0] - b[0])) {
      if (count > maxCells) { flush(); lines.push('(… còn nữa, file quá dài)'); break; }
      const onlyFormula = cs.every((c) => c.formula && c.value === '');
      const sig = onlyFormula ? cs.map((c) => splitRef(c.ref).col + c.formula.replace(new RegExp(`(?<=[A-Z])${row}(?!\\d)`, 'g'), '#')).join('|') : null;
      if (sig && run && run.sig === sig && row === run.to + 1) { run.to = row; continue; }
      flush();
      count += cs.length;
      lines.push(`Dòng ${row} | ` + cs.map((c) => `${splitRef(c.ref).col}: ${c.formula ? `${c.formula}${c.value !== '' ? ` → ${c.value}` : ''}` : String(c.value).replace(/[\r\n\t]+/g, ' ')}`).join(' | '));
      if (sig) run = { sig, from: row, to: row };
    }
    flush();
    parts.push(lines.join('\n'));
  }
  return parts.join('\n\n');
}

function cellXml(p, ref, attrs, value) {
  const s = (/\bs="(\d+)"/.exec(attrs) || [])[1];
  const st = s ? ` s="${s}"` : '';
  if (value === null || value === undefined || value === '') return `<${p}c r="${ref}"${st}/>`;
  if (typeof value === 'number' && isFinite(value)) return `<${p}c r="${ref}"${st}><${p}v>${value}</${p}v></${p}c>`;
  if (typeof value === 'boolean') return `<${p}c r="${ref}"${st} t="b"><${p}v>${value ? 1 : 0}</${p}v></${p}c>`;
  return `<${p}c r="${ref}"${st} t="inlineStr"><${p}is><${p}t xml:space="preserve">${esc(value)}</${p}t></${p}is></${p}c>`;
}

// Số dạng "1.250.000" hoặc "12,5%" do AI trả → số thật để Excel tính được.
export function toCellValue(v) {
  if (typeof v === 'number' || typeof v === 'boolean' || v === null) return v;
  const s = String(v ?? '').trim();
  if (/^[-+]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return +s.replace(/\./g, '').replace(',', '.');
  if (/^[-+]?\d+(,\d+)?$/.test(s)) return +s.replace(',', '.');
  if (/^[-+]?\d+(\.\d+)?$/.test(s)) return +s;
  return s;
}

// edits: [{sheet, cell, value, overwriteFormula?}] → { buf, applied: [...], skipped: [...] }
export function fillXlsx(buf, edits) {
  const z = readZip(buf);
  const sheets = sheetPaths(z);
  const applied = []; const skipped = [];
  const bySheet = new Map();
  for (const e of edits || []) {
    const sh = sheets.find((s) => s.name === e.sheet) || sheets.find((s) => s.name.toLowerCase().trim() === String(e.sheet || '').toLowerCase().trim()) || (sheets.length === 1 && !e.sheet ? sheets[0] : null);
    const r = splitRef(e.cell);
    if (!sh || !r) { skipped.push({ ...e, why: !sh ? 'không có sheet này' : 'địa chỉ ô sai' }); continue; }
    if (!bySheet.has(sh.path)) bySheet.set(sh.path, []);
    bySheet.get(sh.path).push({ ...e, ...r, sheet: sh.name });
  }
  for (const [file, list] of bySheet) {
    let xml = z.get(file).toString('utf8');
    const p = prefixOf(xml, 'worksheet'); const P = reEsc(p);
    for (const e of list) {
      const value = toCellValue(e.value);
      const cellRe = new RegExp(`<${P}c\\b([^>]*?\\br="${e.ref}"[^>]*?)(?:/>|>([\\s\\S]*?)</${P}c>)`);
      const m = cellRe.exec(xml);
      if (m) {
        if (new RegExp(`<${P}f\\b`).test(m[2] || '') && !e.overwriteFormula) { skipped.push({ sheet: e.sheet, cell: e.ref, why: 'ô có công thức, để Excel tự tính' }); continue; }
        xml = xml.slice(0, m.index) + cellXml(p, e.ref, m[1], value) + xml.slice(m.index + m[0].length);
        applied.push({ sheet: e.sheet, cell: e.ref, value }); continue;
      }
      // Chưa có ô: chèn vào đúng dòng, đúng thứ tự cột
      const rowRe = new RegExp(`<${P}row\\b([^>]*?\\br="${e.row}"[^>]*?)(/>|>([\\s\\S]*?)</${P}row>)`);
      const rm = rowRe.exec(xml);
      const newCell = cellXml(p, e.ref, '', value);
      if (rm) {
        let inner = rm[3] || '';
        const cells = [...inner.matchAll(new RegExp(`<${P}c\\b[^>]*?\\br="([A-Z]+)\\d+"[^>]*?(?:/>|>[\\s\\S]*?</${P}c>)`, 'g'))];
        const after = cells.find((c) => colNum(c[1]) > colNum(e.col));
        if (after) inner = inner.slice(0, after.index) + newCell + inner.slice(after.index); else inner += newCell;
        const rowXml = `<${p}row${rm[1].replace(/\s+spans="[^"]*"/, '')}>${inner}</${p}row>`;
        xml = xml.slice(0, rm.index) + rowXml + xml.slice(rm.index + rm[0].length);
      } else {
        const rows = [...xml.matchAll(new RegExp(`<${P}row\\b[^>]*?\\br="(\\d+)"`, 'g'))];
        const after = rows.find((r) => +r[1] > e.row);
        const rowXml = `<${p}row r="${e.row}">${newCell}</${p}row>`;
        if (after) xml = xml.slice(0, after.index) + rowXml + xml.slice(after.index);
        else if (new RegExp(`<${P}sheetData\\s*/>`).test(xml)) xml = xml.replace(new RegExp(`<${P}sheetData\\s*/>`), `<${p}sheetData>${rowXml}</${p}sheetData>`);
        else xml = xml.replace(new RegExp(`</${P}sheetData>`), rowXml + `</${p}sheetData>`);
      }
      applied.push({ sheet: e.sheet, cell: e.ref, value });
    }
    z.set(file, Buffer.from(xml, 'utf8'));
  }
  // Bảo Excel tính lại mọi công thức khi mở
  let wb = z.get('xl/workbook.xml').toString('utf8');
  const wp = prefixOf(wb, 'workbook'); const WP = reEsc(wp);
  if (new RegExp(`<${WP}calcPr\\b`).test(wb)) {
    wb = wb.replace(new RegExp(`<${WP}calcPr\\b([^>]*?)(/?)>`), (all, attrs, close) => `<${wp}calcPr${attrs.replace(/\s+fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"${close}>`);
  } else {
    const anchor = new RegExp(`</${WP}definedNames>`).test(wb) ? `</${wp}definedNames>` : `</${wp}sheets>`;
    wb = wb.replace(anchor, `${anchor}<${wp}calcPr fullCalcOnLoad="1"/>`);
  }
  z.set('xl/workbook.xml', Buffer.from(wb, 'utf8'));
  const files = [...z].map(([name, data]) => ({ name, data }));
  return { buf: writeZip(files), applied, skipped };
}
