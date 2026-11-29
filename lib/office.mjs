// Đọc Excel/Word, ghi Excel — không cần thư viện ngoài.
import { readZip, writeZip } from './zip.mjs';

const unxml = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // bỏ ký tự điều khiển XML không cho phép
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

function colIndex(ref) {
  const m = /^([A-Z]+)/.exec(ref || '');
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
function colName(i) {
  let s = '';
  i += 1;
  while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); }
  return s;
}
const textOf = (xml) => {
  let s = '';
  const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  let m;
  while ((m = re.exec(xml))) s += unxml(m[1]);
  return s;
};

// Ngày Excel (số) -> dd/mm/yyyy
function excelDate(n) {
  const d = new Date(Math.round((n - 25569) * 86400000));
  if (isNaN(d)) return String(n);
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

export function readXlsx(buf) {
  const z = readZip(buf);
  // Bỏ tiền tố namespace ở tên thẻ (<x:row> -> <row>) — một số phần mềm (Bravo, .NET) xuất kiểu này
  const strip = (x) => x.replace(/<(\/?)[A-Za-z_][\w.-]*:(?=[A-Za-z])/g, '<$1');
  const get = (n) => (z.get(n) ? strip(z.get(n).toString('utf8')) : '');
  const shared = [];
  const ss = get('xl/sharedStrings.xml');
  if (ss) {
    const re = /<si>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = re.exec(ss))) shared.push(textOf(m[1]));
  }
  // Kiểu ô ngày tháng
  const dateStyles = new Set();
  const st = get('xl/styles.xml');
  if (st) {
    const customDate = new Set();
    const nf = /<numFmt\s[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g;
    let m;
    while ((m = nf.exec(st))) if (/[dy]/i.test(m[2].replace(/\[[^\]]*\]|"[^"]*"/g, ''))) customDate.add(+m[1]);
    const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(st);
    if (xfs) {
      const xre = /<xf\s[^>]*?numFmtId="(\d+)"/g;
      let i = 0;
      while ((m = xre.exec(xfs[1]))) {
        const id = +m[1];
        if ((id >= 14 && id <= 22) || customDate.has(id)) dateStyles.add(i);
        i++;
      }
    }
  }
  const wb = get('xl/workbook.xml');
  const rels = get('xl/_rels/workbook.xml.rels');
  const relMap = {};
  { const re = /<Relationship\s[^>]*?Id="([^"]+)"[^>]*?Target="([^"]+)"/g; let m;
    while ((m = re.exec(rels))) relMap[m[1]] = m[2]; }
  { const re = /<Relationship\s[^>]*?Target="([^"]+)"[^>]*?Id="([^"]+)"/g; let m;
    while ((m = re.exec(rels))) relMap[m[2]] = m[1]; }
  const sheets = [];
  const sre = /<sheet\s([^>]*?)\/?>/g;
  let sm;
  while ((sm = sre.exec(wb))) {
    const name = unxml((/name="([^"]*)"/.exec(sm[1]) || [])[1] || 'Sheet');
    const rid = (/r:id="([^"]*)"/.exec(sm[1]) || [])[1];
    let target = relMap[rid] || '';
    target = target.replace(/^\//, '');
    if (!target.startsWith('xl/')) target = 'xl/' + target;
    const xml = get(target);
    const rows = [];
    const rre = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rm;
    while ((rm = rre.exec(xml))) {
      const row = [];
      const cre = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm;
      let auto = 0;
      while ((cm = cre.exec(rm[1]))) {
        const attrs = cm[1];
        const inner = cm[2] || '';
        const ref = (/r="([A-Z]+\d+)"/.exec(attrs) || [])[1];
        const ci = ref ? colIndex(ref) : auto;
        auto = ci + 1;
        const t = (/\bt="([^"]*)"/.exec(attrs) || [])[1];
        const s = +((/\bs="(\d+)"/.exec(attrs) || [])[1] || -1);
        const v = (/<v>([\s\S]*?)<\/v>/.exec(inner) || [])[1];
        const f = (/<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(inner) || [])[1];
        let val = '';
        if (t === 's') val = shared[+v] ?? '';
        else if (t === 'inlineStr') val = textOf(inner);
        else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
        else if (v !== undefined) {
          val = unxml(v);
          if (t !== 'str' && t !== 'e' && dateStyles.has(s) && !isNaN(+val)) val = excelDate(+val);
        } else if (f) val = '=' + unxml(f); // công thức chưa có kết quả lưu sẵn
        row[ci] = val;
      }
      for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
      rows.push(row);
    }
    sheets.push({ name, rows });
  }
  return sheets;
}

export function readDocx(buf) {
  const z = readZip(buf);
  const xml = (z.get('word/document.xml') || Buffer.from('')).toString('utf8');
  const paras = [];
  const pre = /<w:p\b[\s\S]*?<\/w:p>/g;
  let m;
  while ((m = pre.exec(xml))) {
    let s = '';
    const tre = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g;
    let t;
    while ((t = tre.exec(m[0]))) s += t[1] !== undefined ? unxml(t[1]) : t[0] === '<w:tab/>' ? '\t' : '\n';
    paras.push(s);
  }
  return paras.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// sheets: [{name, rows: [[...]]}] -> Buffer .xlsx
export function writeXlsx(sheets) {
  if (!sheets.length) sheets = [{ name: 'Sheet1', rows: [] }];
  const used = new Set();
  const names = sheets.map((s, i) => {
    let n = String(s.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || `Sheet${i + 1}`;
    let k = n; let j = 2;
    while (used.has(k.toLowerCase())) k = `${n.slice(0, 28)} ${j++}`;
    used.add(k.toLowerCase());
    return k;
  });
  const files = [];
  files.push({ name: '[Content_Types].xml', data:
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
    '</Types>' });
  files.push({ name: '_rels/.rels', data:
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' });
  files.push({ name: 'xl/workbook.xml', data:
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
    names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>' });
  files.push({ name: 'xl/_rels/workbook.xml.rels', data:
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` });
  // style 0 thường, 1 đậm (dòng tiêu đề), 2 số có dấu phân cách hàng nghìn
  files.push({ name: 'xl/styles.xml', data:
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>' });
  sheets.forEach((s, i) => {
    const rows = Array.isArray(s.rows) ? s.rows : [];
    const widths = [];
    const body = rows.map((r, ri) => {
      const cells = (Array.isArray(r) ? r : [r]).map((v, ci) => {
        const ref = colName(ci) + (ri + 1);
        if (v === null || v === undefined || v === '') return '';
        const len = String(v).length;
        widths[ci] = Math.max(widths[ci] || 8, Math.min(60, len + 2));
        if (typeof v === 'number' && isFinite(v)) {
          const style = ri === 0 ? 1 : Number.isInteger(v) && Math.abs(v) >= 1000 ? 2 : 0;
          return `<c r="${ref}"${style ? ` s="${style}"` : ''}><v>${v}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      }).join('');
      return `<row r="${ri + 1}">${cells}</row>`;
    }).join('');
    const cols = widths.length ? '<cols>' + widths.map((w, ci) => `<col min="${ci + 1}" max="${ci + 1}" width="${w || 8}" customWidth="1"/>`).join('') + '</cols>' : '';
    files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      (rows.length ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '') +
      `${cols}<sheetData>${body}</sheetData></worksheet>` });
  });
  return writeZip(files);
}

// CSV -> rows (hỗ trợ dấu ngoặc kép, tự nhận , ; hoặc tab)
export function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split('\n', 1)[0];
  const delim = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur.replace(/\r$/, '')); rows.push(row); }
  return rows;
}
