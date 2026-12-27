// 0.44.0: tạo file PDF (khối ```pdf và công cụ xu_ly_pdf), có nút tải như Excel. Không cần thư viện ngoài.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { markdownToPdf } from '../lib/pdf.mjs';
import { openPdf, assemblePdf, parsePages } from '../lib/pdfedit.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const has = (cmd) => spawnSync('sh', ['-c', 'command -v ' + cmd]).status === 0;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-pdf-'));
const pdftext = (buf) => { const f = path.join(tmp, 'x.pdf'); fs.writeFileSync(f, buf); return spawnSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }).stdout; };

// 1) Báo cáo Markdown → PDF tiếng Việt
const rows = Array.from({ length: 60 }, (_, i) => `| ${i + 1} | Tủ lạnh Samsung RT38 ngăn đá trên ${i} | ${i * 3} | 12.500.000 đ |`).join('\n');
const md = `# Báo cáo tồn kho Nghệ An\nKính gửi: **Ban giám đốc**. Chữ có dấu: ắ ằ ẳ ẵ ặ ế ề ể ễ ệ ố ồ ổ ỗ ộ ứ ừ ử ữ ự ỳ ỷ ỹ ỵ Đđ, *nghiêng*.\n## 1. Chi tiết\n| STT | Tên hàng | SL | Giá |\n|---|---|---|---|\n${rows}\n\n- Gạch đầu dòng\n---\nHết. 😀`;
const rep = markdownToPdf('Báo cáo tồn kho', md);
assert.ok(rep.buf.toString('latin1', 0, 8).startsWith('%PDF-1.7'));
assert.ok(rep.pages >= 2, 'bảng dài sang trang');
assert.ok(rep.buf.length < 150 * 1024, 'phông đã cắt bớt, file nhẹ: ' + rep.buf.length);
const s = rep.buf.toString('latin1');
assert.match(s, /\/Encoding \/Identity-H/); assert.match(s, /\/FontFile2/); assert.match(s, /\/ToUnicode/); assert.match(s, /\/MediaBox \[0 0 595.28 841.89\]/);
assert.equal(openPdf(rep.buf).pages.length, rep.pages, 'tự đọc lại được');
if (has('pdftotext')) {
  const t = pdftext(rep.buf);
  for (const w of ['BÁO CÁO TỒN KHO NGHỆ AN', 'ắ ằ ẳ ẵ ặ', 'ứ ừ ử ữ ự', 'Đđ', 'Tủ lạnh Samsung RT38', '12.500.000 đ', 'Trang 1/' + rep.pages]) assert.ok(t.includes(w), 'thiếu chữ: ' + w);
  assert.equal((t.match(/STT\s+Tên hàng/g) || []).length, rep.pages, 'dòng tiêu đề bảng lặp lại mỗi trang');
  console.log('✓ PDF tiếng Việt đọc lại đúng chữ (pdftotext)');
} else console.log('(máy không có pdftotext: bỏ qua kiểm chữ)');
console.log(`✓ Markdown → PDF: ${rep.pages} trang, ${Math.round(rep.buf.length / 1024)} KB`);

// 2) Số trang
assert.deepEqual(parsePages('', 3), [0, 1, 2]);
assert.deepEqual(parsePages('3,1-2', 5), [2, 0, 1]);
assert.deepEqual(parsePages('4-', 5), [3, 4]);
assert.deepEqual(parsePages('cuối', 5), [4]);
assert.throws(() => parsePages('7', 5), /ngoài file/);
assert.throws(() => parsePages('abc', 5), /không hiểu/);
console.log('✓ chọn trang');

// 3) PDF kiểu mới (object stream + xref dạng luồng) — tự dựng từ file vừa tạo
function toObjStm(buf) {
  const doc = openPdf(buf); void doc;
  const txt = buf.toString('latin1');
  const objs = [...txt.matchAll(/(\d+) 0 obj\n([\s\S]*?)\nendobj\n/g)].map((m) => ({ n: +m[1], body: m[2] }));
  const plain = objs.filter((o) => !o.body.includes('stream\n')), streams = objs.filter((o) => o.body.includes('stream\n'));
  const size = Math.max(...objs.map((o) => o.n)) + 3, stmN = size - 2, xrN = size - 1;
  let head = '', data = '';
  for (const o of plain) { head += `${o.n} ${data.length} `; data += o.body + '\n'; }
  const stmData = zlib.deflateSync(Buffer.from(head + data, 'latin1'));
  const parts = [Buffer.from('%PDF-1.5\n', 'latin1')]; let pos = parts[0].length; const ent = new Map();
  const put = (n, b) => { ent.set(n, [1, pos, 0]); parts.push(b); pos += b.length; };
  for (const o of streams) { const i = txt.indexOf(o.n + ' 0 obj\n'); const e = txt.indexOf('\nendobj\n', i) + 8; put(o.n, buf.subarray(i, e)); }
  plain.forEach((o, k) => ent.set(o.n, [2, stmN, k]));
  put(stmN, Buffer.concat([Buffer.from(`${stmN} 0 obj\n<< /Type /ObjStm /N ${plain.length} /First ${head.length} /Filter /FlateDecode /Length ${stmData.length} >>\nstream\n`, 'latin1'), stmData, Buffer.from('\nendstream\nendobj\n', 'latin1')]));
  ent.set(xrN, [1, pos, 0]);
  const rowsB = []; let prev = Buffer.alloc(5);
  for (let n = 0; n < size; n++) { const [t, a, b] = ent.get(n) || [0, 0, 0]; const r = Buffer.from([t, a >> 16 & 255, a >> 8 & 255, a & 255, b]); const up = Buffer.alloc(5); for (let i = 0; i < 5; i++) up[i] = (r[i] - prev[i]) & 255; rowsB.push(Buffer.from([2]), up); prev = r; }
  const xd = zlib.deflateSync(Buffer.concat(rowsB));
  const root = /\/Root (\d+) 0 R/.exec(txt)[1];
  parts.push(Buffer.concat([Buffer.from(`${xrN} 0 obj\n<< /Type /XRef /Size ${size} /W [1 3 1] /Root ${root} 0 R /Filter /FlateDecode /DecodeParms << /Columns 5 /Predictor 12 >> /Length ${xd.length} >>\nstream\n`, 'latin1'), xd, Buffer.from(`\nendstream\nendobj\nstartxref\n${pos}\n%%EOF\n`, 'latin1')]));
  return Buffer.concat(parts);
}
const small = markdownToPdf('Ba trang', '# Trang một\nmột\n\n' + Array.from({ length: 2 }, (_, i) => '\n'.repeat(1) + 'x\n'.repeat(1)).join('') + Array.from({ length: 130 }, (_, i) => `Dòng số ${i + 1} của tài liệu thử.`).join('\n\n')).buf;
const nSmall = openPdf(small).pages.length;
assert.ok(nSmall >= 3, 'tài liệu thử có ít nhất 3 trang');
const modern = toObjStm(small);
assert.ok(modern.toString('latin1').includes('/ObjStm'));
assert.equal(openPdf(modern).pages.length, nSmall, 'đọc được object stream + xref luồng');
// xref hỏng → tự dò lại
const broken = Buffer.from(small.toString('latin1').replace(/startxref\n\d+/, 'startxref\n999999'), 'latin1');
assert.equal(openPdf(broken).pages.length, nSmall, 'xref hỏng vẫn đọc được');
// PDF có mật khẩu
const enc = Buffer.from(small.toString('latin1').replace('trailer\n<<', 'trailer\n<< /Encrypt << /Filter /Standard >>'), 'latin1');
assert.throws(() => openPdf(enc), /mật khẩu/);
assert.throws(() => openPdf(Buffer.from('xin chao')), /không phải PDF/);
console.log('✓ đọc PDF: xref thường, xref luồng + object stream, xref hỏng, báo PDF có mật khẩu');

// 4) Ghép trang: gộp, đổi thứ tự, xoay, ảnh
const jpg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAIABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDh62KKK9XiP/l1/wBvfoe3kH/Lz5fqf//Z', 'base64'); // 16×8, EXIF hướng 6 (điện thoại chụp dọc)
const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(4, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 6;
const raw = Buffer.concat([0, 1].map((y) => Buffer.from([y ? 2 : 1, ...Array(16).fill(0).map((_, i) => (i % 4 === 3 ? 128 : 200))])));
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
const out = assemblePdf([{ pdf: modern, pages: '3,1' }, { pdf: rep.buf, pages: '1', rotate: 90 }, { image: jpg, ext: 'jpg' }, { image: png, ext: 'png', rotate: 180 }], 'Gộp thử');
const back = openPdf(out.buf);
assert.equal(out.pages, 5); assert.equal(back.pages.length, 5);
assert.equal(Number(back.resolve(back.pages[2].node.get('Rotate')).v), 90, 'xoay trang 90°');
const mb = (i) => back.resolve(back.pages[i].node.get('MediaBox')).map((x) => parseFloat(x.v));
assert.ok(mb(3)[3] > mb(3)[2], 'ảnh JPG hướng 6 thành trang dọc');
if (has('pdftotext')) {
  const t = pdftext(out.buf).split('\f');
  assert.match(t[0], /Dòng số/); assert.match(t[1], /TRANG MỘT/); assert.match(t[2], /NGHỆ AN/);
  console.log('✓ thứ tự trang sau khi ghép đúng (pdftotext)');
}
if (has('pdftoppm')) { const f = path.join(tmp, 'g.pdf'); fs.writeFileSync(f, out.buf); const r = spawnSync('pdftoppm', ['-r', '20', '-png', f, path.join(tmp, 'g')], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); assert.ok(!/Error/i.test(r.stderr), r.stderr); }
const single = assemblePdf([{ pdf: rep.buf, pages: '2' }], 'Tách');
assert.equal(single.pages, 1);
assert.ok(single.buf.length < rep.buf.length + 20000);
console.log('✓ gộp, tách, đổi thứ tự, xoay, gom ảnh JPG/PNG thành PDF');

// 5) Qua máy chủ: khối ```pdf và công cụ xu_ly_pdf đều hiện nút tải [[file:…]], tải về là application/pdf
let step = 0, lastReq = null;
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    lastReq = JSON.parse(b);
    let msg;
    const last = JSON.stringify(lastReq.messages.at(-1));
    if (last.includes('làm pdf báo giá')) msg = { content: [{ type: 'text', text: 'Em đã làm báo giá.\n\n```pdf Bao gia 27-12\n# Báo giá tủ lạnh\n| Mã | Giá |\n|---|---|\n| RT38 | 12.500.000 đ |\n```' }], stop_reason: 'end_turn' };
    else if (last.includes('gộp')) msg = { content: [{ type: 'tool_use', id: 'tu1', name: 'xu_ly_pdf', input: { ten_file: 'Gop hoa don', phan: [{ file: 'Hóa đơn A.pdf', trang: '2-3' }, { file: 'anh.jpg' }] } }], stop_reason: 'tool_use' };
    else if (last.includes('tool_result')) { msg = { content: [{ type: 'text', text: 'Xong, file gộp có 3 trang.' }], stop_reason: 'end_turn' }; step = JSON.parse(last).content?.[0]?.content || last; }
    else msg = { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ model: 'claude-haiku-5-5', usage: { input_tokens: 100, output_tokens: 50 }, ...msg }));
  });
}).listen(5397);
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-pdfsrv-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5396', DATA_DIR: data, ANTHROPIC_URL: 'http://127.0.0.1:5397/v1/messages' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, extra = {}) {
  const r = await fetch('http://127.0.0.1:5396' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, ...(extra.raw ? extra.headers : { 'content-type': 'application/json' }) }, body: extra.raw ? body : body !== undefined ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, ct, cd: r.headers.get('content-disposition') || '', j: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
try {
  const code = fs.readFileSync(path.join(data, 'setup-code.txt'), 'utf8').trim();
  assert.equal((await call('/api/setup', { code, u: 'dung', name: 'Dũng', pw: 'matkhau123' })).status, 200);
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  // lời dặn AI có cách làm PDF + công cụ
  let r = await call('/api/chat', { text: 'làm pdf báo giá' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.match(lastReq.system.map ? lastReq.system.map((x) => x.text).join('') : String(lastReq.system), /```pdf/);
  assert.ok(lastReq.tools.some((t) => t.name === 'xu_ly_pdf'));
  let m = /\[\[file:([a-z0-9]+):(Bao gia 27-12\.pdf)\]\]/.exec(r.j.message.text);
  assert.ok(m, r.j.message.text);
  assert.ok(!r.j.message.text.includes('```pdf'), 'khối pdf đã đổi thành nút tải');
  r = await call('/api/out/' + m[1]);
  assert.equal(r.status, 200); assert.equal(r.ct, 'application/pdf'); assert.match(r.cd, /attachment;.*Bao%20gia%2027-12\.pdf/);
  assert.ok(r.j.toString('latin1', 0, 5) === '%PDF-');
  console.log('✓ khối ```pdf → nút tải, tải về application/pdf');

  const up = async (name, buf) => (await call('/api/upload', buf, { raw: true, headers: { 'x-file-name': encodeURIComponent(name), 'content-type': 'application/octet-stream' } })).j;
  const a = await up('Hóa đơn A.pdf', small), im = await up('anh.jpg', jpg);
  assert.equal(a.kind, 'pdf'); assert.equal(im.kind, 'image');
  r = await call('/api/chat', { text: 'gộp giúp em', fileIds: [a.id, im.id] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.match(String(step), /da_tao/);
  m = /\[\[file:([a-z0-9]+):(Gop hoa don\.pdf)\]\]/.exec(r.j.message.text);
  assert.ok(m, r.j.message.text);
  assert.match(r.j.message.text, /^Xong, file gộp có 3 trang\./);
  r = await call('/api/out/' + m[1]);
  assert.equal(r.ct, 'application/pdf');
  assert.equal(openPdf(r.j).pages.length, 3);
  // người khác không tải được
  console.log('✓ công cụ xu_ly_pdf → nút tải file gộp (3 trang)');
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  assert.match(app, /excel\|baocao\|dienfile\|taoanh\|bieudo\|pdf\)/, 'đang viết khối pdf thì hiện "Đang tạo file PDF…"');
} finally { srv.kill(); fake.close(); }
console.log('v044 OK');
