// 0.48.0: mở rộng xử lý file.
// (1) đọc thêm .xls (Excel đời cũ), .doc (Word đời cũ), .pptx, .rtf, .html; tinh_bang tính được trên .xls
// (2) câu có file (bất kỳ loại nào) được tới 140 bước công cụ; dừng sớm theo tiền (phần hạn mức còn lại) và thời gian,
//     rồi AI tổng hợp câu trả lời từ phần đã làm; quản trị đổi được số bước / phút / trần tiền
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { writeZip } from '../lib/zip.mjs';
import { readXls } from '../lib/xls.mjs';
import { readDoc, readPptx, readRtf } from '../lib/olddocs.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v048-'));

// --- File Compound tối giản (sector 512, mỗi luồng ≥ 4096 byte để khỏi dùng mini stream) ---
function cfb(streams) {
  const S = 512, END = 0xfffffffe, FREE = 0xffffffff;
  const datas = streams.map((s) => { const n = Math.max(4096, Math.ceil(s.data.length / S) * S); const b = Buffer.alloc(n); s.data.copy(b); return b; });
  const fat = [0xfffffffd, END];
  let next = 2; const starts = [];
  for (const d of datas) { const n = d.length / S; starts.push(next); for (let i = 0; i < n; i++) fat.push(i === n - 1 ? END : next + i + 1); next += n; }
  const fatSec = Buffer.alloc(S, 0xff); fat.forEach((v, i) => fatSec.writeUInt32LE(v >>> 0, i * 4));
  const dir = Buffer.alloc(S);
  const entry = (i, name, type, child, left, right, start, size) => {
    const o = i * 128; const nm = Buffer.from(name + '\0', 'utf16le'); nm.copy(dir, o); dir.writeUInt16LE(nm.length, o + 0x40); dir[o + 0x42] = type; dir[o + 0x43] = 1;
    dir.writeUInt32LE(left >>> 0, o + 0x44); dir.writeUInt32LE(right >>> 0, o + 0x48); dir.writeUInt32LE(child >>> 0, o + 0x4c); dir.writeUInt32LE(start >>> 0, o + 0x74); dir.writeUInt32LE(size, o + 0x78);
  };
  entry(0, 'Root Entry', 5, 1, FREE, FREE, END, 0);
  streams.forEach((s, i) => entry(i + 1, s.name, 2, FREE, FREE, i + 2 <= streams.length ? i + 2 : FREE, starts[i], datas[i].length));
  const h = Buffer.alloc(S, 0);
  h.writeUInt32LE(0xe011cfd0, 0); h.writeUInt32LE(0xe11ab1a1, 4); h.writeUInt16LE(0x3e, 0x18); h.writeUInt16LE(3, 0x1a); h.writeUInt16LE(0xfffe, 0x1c);
  h.writeUInt16LE(9, 0x1e); h.writeUInt16LE(6, 0x20); h.writeUInt32LE(1, 0x2c); h.writeUInt32LE(1, 0x30); h.writeUInt32LE(4096, 0x38);
  h.writeUInt32LE(END, 0x3c); h.writeUInt32LE(0, 0x40); h.writeUInt32LE(END, 0x44); h.writeUInt32LE(0, 0x48);
  for (let i = 0; i < 109; i++) h.writeUInt32LE(i === 0 ? 0 : FREE, 0x4c + i * 4);
  return Buffer.concat([h, fatSec, dir, ...datas]);
}
function makeDoc() {
  const p1 = Buffer.from('Báo giá CT28\r', 'latin1'); // phần chữ nén (cp1252)
  const t2 = 'Tủ lạnh TL-01\x07Giá 1.250.000đ\x07\r\x13 HYPERLINK "http://x" \x14Trang hãng\x15 hết.\r';
  const p2 = Buffer.from(t2, 'utf16le');
  const wd = Buffer.alloc(4096);
  wd.writeUInt16LE(0xa5ec, 0); wd.writeUInt16LE(0x0200, 0x0a);
  p1.copy(wd, 2048); p2.copy(wd, 3000);
  const n = 2, plc = Buffer.alloc((n + 1) * 4 + n * 8);
  plc.writeUInt32LE(0, 0); plc.writeUInt32LE(p1.length, 4); plc.writeUInt32LE(p1.length + t2.length, 8);
  plc.writeUInt32LE(((2048 * 2) | 0x40000000) >>> 0, 12 + 2); plc.writeUInt32LE(3000, 12 + 8 + 2);
  const clx = Buffer.concat([Buffer.from([0x02]), Buffer.alloc(4), plc]); clx.writeUInt32LE(plc.length, 1);
  wd.writeUInt32LE(0, 0x1a2); wd.writeUInt32LE(clx.length, 0x1a6);
  return cfb([{ name: 'WordDocument', data: wd }, { name: '1Table', data: clx }]);
}
const pptx = writeZip([
  { name: '[Content_Types].xml', data: '<Types/>' },
  { name: 'ppt/slides/slide2.xml', data: '<p:sld><a:p><a:r><a:t>Chương trình T1</a:t></a:r></a:p><a:p><a:r><a:t>Giảm 5% &amp; tặng quà</a:t></a:r></a:p></p:sld>' },
  { name: 'ppt/slides/slide1.xml', data: '<p:sld><a:p><a:r><a:t>Kế hoạch bán hàng</a:t></a:r></a:p></p:sld>' },
]);
const rtf = Buffer.from('{\\rtf1\\ansi\\uc1{\\fonttbl{\\f0 Arial;}}\\f0 Gi\\u225? b\\u225?n: 500.000\\u273?\\par D\\u242?ng 2\\tab x}', 'latin1');

// --- kiểm thử bộ đọc ---
const xs = readXls(fs.readFileSync(path.join(ROOT, 'test/fixtures/gia-mau.xls')));
assert.equal(xs[0].name, 'Bảng giá 29.12'); assert.equal(xs[1].name, 'Ghi chú');
assert.deepEqual(xs[0].rows[0], ['Mã hàng', 'Tên hàng', 'Giá bán', 'Ngày áp dụng', 'Tỉ lệ']);
assert.deepEqual(xs[0].rows[300], ['TL-0300', 'Tủ lạnh Sanaky dòng số 300 – loại đặc biệt cỡ lớn', '1300000', '29/12/2026', '37.5']);
assert.equal(xs[1].rows[2][1], '-12345');
for (let i = 1; i <= 300; i++) assert.equal(xs[0].rows[i][1], `Tủ lạnh Sanaky dòng số ${i} – loại đặc biệt cỡ lớn`, 'chuỗi qua CONTINUE dòng ' + i);
console.log('✓ đọc .xls: tên sheet, chữ tiếng Việt (kể cả qua bản ghi nối), số, ngày dd/mm/yyyy, số âm');
const dt = readDoc(makeDoc());
assert.equal(dt, 'Báo giá CT28\nTủ lạnh TL-01\tGiá 1.250.000đ\nTrang hãng hết.');
console.log('✓ đọc .doc: chữ nén + Unicode, ô bảng, bỏ mã trường giữ kết quả');
assert.equal(readPptx(pptx), '### Trang 1\nKế hoạch bán hàng\n\n### Trang 2\nChương trình T1\nGiảm 5% & tặng quà');
assert.equal(readRtf(rtf), 'Giá bán: 500.000đ\nDòng 2\tx');
console.log('✓ đọc .pptx đúng thứ tự trang, .rtf có dấu');

// --- AI giả ---
let mode = 'loop';
const bodies = [];
let slowMs = 0;
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', async () => {
    const body = JSON.parse(b);
    if (body.max_tokens === 16) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ content: [{ type: 'text', text: '2' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 1 } })); }
    bodies.push(body);
    if (slowMs) await new Promise((r) => setTimeout(r, slowMs));
    const last = JSON.stringify(body.messages.at(-1));
    const wrap = /\[Hệ thống AIGate\]/.test(last) && body.tool_choice?.type === 'none';
    let out;
    if (wrap) out = { content: [{ type: 'text', text: 'TỔNG HỢP: ' + (/hết số bước/.test(last) ? 'buoc' : /số tiền/.test(last) ? 'tien' : /quá lâu/.test(last) ? 'gio' : '?') }], stop_reason: 'end_turn' };
    else if (mode === 'xls') out = /tool_result/.test(last) ? { content: [{ type: 'text', text: 'KQ ' + body.messages.at(-1).content[0].content }], stop_reason: 'end_turn' } : { content: [{ type: 'tool_use', id: 'x1', name: 'tinh_bang', input: { file: 'Gia 29.12.xls', tinh: [{ cot: 'Giá bán', phep: 'tong', ten: 'Tổng' }, { cot: 'Mã hàng', phep: 'dem' }] } }], stop_reason: 'tool_use' };
    else out = { content: [{ type: 'tool_use', id: 'tu' + bodies.length, name: 'tinh_toan', input: { bieu_thuc: ['1+1'] } }], stop_reason: 'tool_use' };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ...out, usage: mode === 'pricey' ? { input_tokens: 400000, output_tokens: 10 } : { input_tokens: 100, output_tokens: 10 } }));
  });
}).listen(5721);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5722', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5721/', TOOL_MAX_MS: '1500' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, raw) {
  const r = await fetch('http://127.0.0.1:5722' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, ...(raw ? raw : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
const up = (name, buf) => call('/api/upload', buf, { 'x-file-name': encodeURIComponent(name), 'content-type': 'application/octet-stream' });
const ask = async (m, text, extra = {}) => { mode = m; bodies.length = 0; const r = await call('/api/chat', { text, ...extra }); assert.equal(r.status, 200, JSON.stringify(r.j)); return r.j.message; };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  let st = (await call('/api/admin/settings')).j;
  assert.equal(st.toolStepsFiles, 140); assert.equal(st.toolSteps, 12); assert.equal(st.toolMinutes, 10); assert.equal(st.questionMaxVnd, 50000);
  await call('/api/admin/settings', { toolStepsFiles: 999, toolSteps: 2 });
  st = (await call('/api/admin/settings')).j;
  assert.equal(st.toolStepsFiles, 140, 'không vượt 140'); assert.equal(st.toolSteps, 12, 'không dưới 4');
  console.log('✓ cài đặt mặc định 140 bước (có file) / 12 bước (không file), 10 phút, trần 50.000đ; chặn giá trị lạ');

  // Tải các loại file
  const xls = await up('Gia 29.12.xls', fs.readFileSync(path.join(ROOT, 'test/fixtures/gia-mau.xls')));
  assert.equal(xls.status, 200, JSON.stringify(xls.j)); assert.equal(xls.j.kind, 'excel'); assert.match(xls.j.note, /2 sheet/);
  for (const [n, b, re] of [['bao gia.doc', makeDoc(), /Báo giá CT28/], ['ke hoach.pptx', pptx, /Kế hoạch bán hàng/], ['gia.rtf', rtf, /Giá bán/], ['trang.html', Buffer.from('<html><body><h1>Bảng giá</h1><script>x()</script><p>Tủ 5tr</p></body></html>'), /Bảng giá[\s\S]*Tủ 5tr/]]) {
    const r = await up(n, b);
    assert.equal(r.status, 200, n + ' ' + JSON.stringify(r.j));
    assert.match(fs.readFileSync(path.join(tmp, 'files', 'dung', r.j.id + '.txt'), 'utf8'), re, n);
    if (n === 'trang.html') assert.doesNotMatch(fs.readFileSync(path.join(tmp, 'files', 'dung', r.j.id + '.txt'), 'utf8'), /x\(\)/);
  }
  let r = await up('hong.xls', Buffer.from('không phải excel'));
  assert.equal(r.status, 400); assert.match(r.j.error, /Không đọc được file \.xls/);
  r = await up('cu.ppt', Buffer.from('x'));
  assert.equal(r.status, 400); assert.match(r.j.error, /\.pptx hoặc PDF/);
  console.log('✓ tải được .xls, .doc, .pptx, .rtf, .html; file hỏng / .ppt báo rõ cách làm');

  // tinh_bang trên .xls
  let m = await ask('xls', 'tổng giá', { fileIds: [xls.j.id] });
  const t = JSON.parse(m.text.slice(3));
  assert.equal(t.so_dong_du_lieu, 300);
  assert.equal(t.ket_qua[0]['Tổng'], 300 * 1000000 + 1000 * 300 * 301 / 2);
  console.log('✓ tinh_bang tính đủ trên file .xls');

  // 140 bước khi có file
  m = await ask('loop', 'so giá', { fileIds: [xls.j.id] });
  assert.equal(m.text, 'TỔNG HỢP: buoc');
  assert.equal(bodies.length, 141, 'có file: 140 bước + 1 chốt, có ' + bodies.length);
  const marks = (bd) => bd.messages.flatMap((x) => (Array.isArray(x.content) ? x.content : [])).filter((c) => c.cache_control).length;
  assert.ok(bodies[5].messages.at(-1).content.at(-1).cache_control, 'bước sau đánh dấu bộ nhớ đệm ở kết quả mới nhất');
  assert.ok(bodies.every((bd) => marks(bd) <= 2), 'không quá 2 điểm đánh dấu trong lịch sử');
  // không file: 12 bước
  m = await ask('loop', 'tính');
  assert.equal(bodies.length, 13);
  console.log('✓ câu có file được 140 bước, không file 12 bước, hết bước thì tổng hợp');

  // Chặn theo tiền: người có hạn mức 20.000đ, mỗi bước tốn nhiều → dừng sớm trước khi vượt
  await call('/api/admin/users', { u: 'banhang1', name: 'Bán hàng 1', pw: 'banhang123', dept: 'Bán hàng' });
  await call('/api/login', { u: 'banhang1', pw: 'banhang123' });
  const x2 = await up('Gia 29.12.xls', fs.readFileSync(path.join(ROOT, 'test/fixtures/gia-mau.xls')));
  m = await ask('pricey', 'so giá', { fileIds: [x2.j.id] });
  assert.equal(m.text, 'TỔNG HỢP: tien');
  assert.ok(bodies.length < 20, 'dừng sớm theo tiền, có ' + bodies.length);
  console.log(`✓ chạm phần hạn mức còn lại thì dừng ở bước ${bodies.length - 1} và tổng hợp`);

  // Chặn theo thời gian (thử với 1,5 giây)
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  slowMs = 200;
  m = await ask('loop', 'so giá lâu', { fileIds: [xls.j.id] });
  slowMs = 0;
  assert.equal(m.text, 'TỔNG HỢP: gio');
  assert.ok(bodies.length < 20, 'dừng theo giờ, có ' + bodies.length);
  const u = fs.readFileSync(path.join(tmp, 'usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter((x) => x.steps);
  assert.ok(u.some((x) => x.wrap === 'gio') && u.some((x) => x.wrap === 'tien') && u.some((x) => x.steps === 140));
  console.log('✓ quá thời gian thì dừng và tổng hợp; sổ chi phí ghi số bước và lý do dừng');
} finally { srv.kill(); fake.close(); }
