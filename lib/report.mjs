// Đổi báo cáo dạng Markdown đơn giản thành Word (.docx) và trang in (HTML → Lưu PDF).
import { writeZip } from './zip.mjs';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

// Markdown → danh sách khối: {t:'h',lv,text} {t:'p',text} {t:'ul'|'ol',items} {t:'table',rows} {t:'hr'}
export function parseBlocks(md) {
  const lines = String(md).replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  const isTableRow = (l) => /^\s*\|.*\|\s*$/.test(l);
  const isSep = (l) => /^\s*\|?[\s:|-]+\|?\s*$/.test(l) && l.includes('-');
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^(#{1,4})\s+(.*)$/.exec(l))) { out.push({ t: 'h', lv: m[1].length, text: m[2].trim() }); i++; continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { out.push({ t: 'hr' }); i++; continue; }
    if (isTableRow(l) && i + 1 < lines.length && isSep(lines[i + 1])) {
      const cells = (x) => x.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const rows = [cells(l)];
      i += 2;
      while (i < lines.length && isTableRow(lines[i])) rows.push(cells(lines[i++]));
      out.push({ t: 'table', rows });
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d+[.)]\s+/.test(l);
      const items = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
      out.push({ t: ordered ? 'ol' : 'ul', items });
      continue;
    }
    let text = l.trim(); i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*([-*•]|\d+[.)])\s|\s*\|)/.test(lines[i])) text += '\n' + lines[i++].trim();
    out.push({ t: 'p', text });
  }
  return out;
}

// **đậm**, *nghiêng* → đoạn chạy
export function runs(text) {
  const parts = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\n]+\*)/g;
  let last = 0; let m;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push({ s: text.slice(last, m.index) });
    const tok = m[0];
    parts.push(tok.startsWith('**') ? { s: tok.slice(2, -2), b: true } : { s: tok.slice(1, -1), i: true });
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push({ s: text.slice(last) });
  return parts;
}

// ---------- DOCX ----------
function wRuns(text, extra = '') {
  return runs(text).map((r) => {
    const segs = r.s.split('\n');
    return segs.map((seg, k) => `<w:r><w:rPr>${extra}${r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}</w:rPr>${k ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(seg)}</w:t></w:r>`).join('');
  }).join('');
}
const wP = (inner, ppr = '') => `<w:p><w:pPr>${ppr}</w:pPr>${inner}</w:p>`;

export function toDocx(title, md) {
  const blocks = parseBlocks(md);
  let body = '';
  let numId = 0;
  const nums = [];
  for (const b of blocks) {
    if (b.t === 'h') {
      const size = { 1: 32, 2: 28, 3: 26, 4: 26 }[b.lv];
      body += wP(wRuns(b.text, `<w:b/><w:sz w:val="${size}"/>`), `<w:spacing w:before="${b.lv === 1 ? 120 : 200}" w:after="100"/>${b.lv === 1 ? '<w:jc w:val="center"/>' : ''}<w:keepNext/>`);
    } else if (b.t === 'p') {
      body += wP(wRuns(b.text), '<w:spacing w:after="100"/><w:jc w:val="both"/>');
    } else if (b.t === 'hr') {
      body += wP('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr>');
    } else if (b.t === 'ul' || b.t === 'ol') {
      numId++; nums.push({ id: numId, ordered: b.t === 'ol' });
      for (const it of b.items) body += wP(wRuns(it), `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr><w:spacing w:after="60"/>`);
    } else if (b.t === 'table') {
      const cols = Math.max(...b.rows.map((r) => r.length));
      const width = Math.floor(9360 / cols);
      body += '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>' +
        ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((x) => `<w:${x} w:val="single" w:sz="4" w:color="808080"/>`).join('') +
        '</w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' +
        Array.from({ length: cols }, () => `<w:gridCol w:w="${width}"/>`).join('') + '</w:tblGrid>' +
        b.rows.map((r, ri) => '<w:tr>' + (ri === 0 ? '<w:trPr><w:tblHeader/></w:trPr>' : '') + Array.from({ length: cols }, (_, ci) => {
          const v = r[ci] ?? '';
          const num = /^[-+]?[\d.,]+(\s?(đ|%|vnđ))?$/i.test(v.trim());
          return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${ri === 0 ? '<w:shd w:val="clear" w:color="auto" w:fill="E7EFEC"/>' : ''}</w:tcPr>` +
            wP(wRuns(v, ri === 0 ? '<w:b/>' : ''), `<w:spacing w:after="0"/>${num && ri ? '<w:jc w:val="right"/>' : ''}`) + '</w:tc>';
        }).join('') + '</w:tr>').join('') + '</w:tbl>' + wP('', '<w:spacing w:after="0"/>');
    }
  }
  const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1418" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>';
  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"/><w:sz w:val="26"/><w:szCs w:val="26"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>';
  const numbering = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="567" w:hanging="283"/></w:pPr></w:lvl></w:abstractNum>' +
    '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="567" w:hanging="340"/></w:pPr></w:lvl></w:abstractNum>' +
    (nums.length ? nums.map((n) => `<w:num w:numId="${n.id}"><w:abstractNumId w:val="${n.ordered ? 1 : 0}"/>${n.ordered ? '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>' : ''}</w:num>`).join('') : '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>') +
    '</w:numbering>';
  return writeZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>' },
    { name: 'word/_rels/document.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>' },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title><dc:creator>AI nội bộ Việt Tuấn</dc:creator></cp:coreProperties>` },
    { name: 'word/document.xml', data: doc },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/numbering.xml', data: numbering },
  ]);
}

// ---------- Trang in (HTML) ----------
function hInline(text) {
  return runs(text).map((r) => {
    const t = esc(r.s).replace(/\n/g, '<br>');
    return r.b ? `<b>${t}</b>` : r.i ? `<i>${t}</i>` : t;
  }).join('');
}
export function toPrintHtml(title, md) {
  const body = parseBlocks(md).map((b) => {
    if (b.t === 'h') return `<h${Math.min(b.lv, 3)}>${hInline(b.text)}</h${Math.min(b.lv, 3)}>`;
    if (b.t === 'p') return `<p>${hInline(b.text)}</p>`;
    if (b.t === 'hr') return '<hr>';
    if (b.t === 'ul' || b.t === 'ol') return `<${b.t}>${b.items.map((x) => `<li>${hInline(x)}</li>`).join('')}</${b.t}>`;
    if (b.t === 'table') {
      const cols = Math.max(...b.rows.map((r) => r.length));
      return '<table><thead><tr>' + Array.from({ length: cols }, (_, i) => `<th>${hInline(b.rows[0][i] ?? '')}</th>`).join('') + '</tr></thead><tbody>' +
        b.rows.slice(1).map((r) => '<tr>' + Array.from({ length: cols }, (_, i) => {
          const v = r[i] ?? '';
          return `<td${/^[-+]?[\d.,]+(\s?(đ|%|vnđ))?$/i.test(v.trim()) ? ' class="n"' : ''}>${hInline(v)}</td>`;
        }).join('') + '</tr>').join('') + '</tbody></table>';
    }
    return '';
  }).join('\n');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
@page{size:A4;margin:18mm 16mm 18mm 22mm}
*{box-sizing:border-box}
body{font-family:"Times New Roman",Times,serif;font-size:13pt;line-height:1.45;color:#111;margin:0;background:#e9ecea}
.page{background:#fff;max-width:210mm;margin:16px auto;padding:18mm 16mm 18mm 22mm;box-shadow:0 2px 12px rgba(0,0,0,.12)}
h1{font-size:16pt;text-align:center;margin:0 0 10px;text-transform:uppercase}
h2{font-size:14pt;margin:16px 0 6px}
h3{font-size:13pt;margin:12px 0 4px}
p{margin:0 0 7px;text-align:justify}
ul,ol{margin:0 0 8px;padding-left:22px}
table{border-collapse:collapse;width:100%;margin:6px 0 12px;font-size:11.5pt;page-break-inside:auto}
tr{page-break-inside:avoid}
th,td{border:1px solid #777;padding:4px 6px;vertical-align:top;text-align:left}
th{background:#e7efec}
td.n{text-align:right;white-space:nowrap}
hr{border:none;border-top:1px solid #999;margin:12px 0}
.bar{position:sticky;top:0;background:#0f6e56;color:#fff;padding:10px 16px;display:flex;gap:10px;align-items:center;font-family:system-ui,Segoe UI,Arial,sans-serif;font-size:14px}
.bar button{font:inherit;background:#fff;color:#0f6e56;border:none;border-radius:6px;padding:7px 14px;font-weight:600;cursor:pointer}
.bar span{opacity:.9}
@media print{body{background:#fff}.bar{display:none}.page{box-shadow:none;margin:0;padding:0;max-width:none}}
</style></head><body>
<div class="bar"><button onclick="window.print()">🖨 In / Lưu PDF</button><span>Trong hộp thoại in, chọn máy in <b>"Lưu dưới dạng PDF" (Save as PDF)</b> rồi bấm Lưu.</span></div>
<div class="page">
${body}
</div></body></html>`;
}
