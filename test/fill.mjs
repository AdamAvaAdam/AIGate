// Kiểm thử "điền vào file gốc": tải mẫu có màu + công thức → AI (giả) trả khối dienfile → file tải về giữ kiểu ô, giữ công thức.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { writeXlsx } from '../lib/office.mjs';
import { readZip, writeZip } from '../lib/zip.mjs';
import { readCells } from '../lib/xlsx-fill.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-fill-'));
// Mẫu: dòng tiêu đề đậm (s=1), có ô công thức C3 = A3+B3, có tiền tố x: như file Bravo
let tpl = writeXlsx([{ name: 'Tong hop', rows: [['Chỉ tiêu', 'Số liệu', 'Tổng'], ['Đơn nhận', '', ''], ['', '', '']] }]);
{
  const z = readZip(tpl);
  let sh = z.get('xl/worksheets/sheet1.xml').toString();
  sh = sh.replace('<row r="3"></row>', '<row r="3"><c r="A3" s="1"/><c r="C3" s="1"><f>A3+B3</f></c></row>');
  sh = sh.replace(/<(\/?)(worksheet|sheetViews|sheetView|pane|cols|col|sheetData|row|c|v|is|t|f)\b/g, '<$1x:$2').replace('xmlns="', 'xmlns:x="');
  z.set('xl/worksheets/sheet1.xml', Buffer.from(sh));
  tpl = writeZip([...z].map(([name, data]) => ({ name, data })));
}
const reply = 'Em đã điền.\n```dienfile\n{"file":"Mau sep.xlsx","tenFile":"Bao cao 02-12","o":[{"sheet":"Tong hop","o":"B2","gt":5},{"sheet":"Tong hop","o":"A3","gt":"7"},{"sheet":"Tong hop","o":"B3","gt":"1.250.000"},{"sheet":"Tong hop","o":"C3","gt":999}]}\n```\nCòn thiếu số tồn.';
let lastBody = null;
const fake = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { lastBody = JSON.parse(b); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ content: [{ type: 'text', text: reply }], stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 50 } })); }); }).listen(5697);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5698', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5697/' }, stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, raw) {
  const r = await fetch('http://127.0.0.1:5698' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, ...(raw ? raw : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, j: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  let r = await call('/api/upload', tpl, { 'x-file-name': encodeURIComponent('Mau sep.xlsx'), 'content-type': 'application/octet-stream' });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.fillable, true);
  r = await call('/api/chat', { text: 'điền giúp', fileIds: [r.j.id] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const sent = JSON.stringify(lastBody.messages);
  assert.match(sent, /dien_duoc_file_goc/); assert.match(sent, /Dòng 3 \| A: \(trống\)|C: =A3\+B3/);
  const m = /\[\[file:([a-z0-9]+):(.+?)\]\]/.exec(r.j.message.text);
  assert.ok(m, r.j.message.text); assert.equal(m[2], 'Bao cao 02-12.xlsx');
  assert.match(r.j.message.text, /Đã điền 3 ô[\s\S]*1 ô công thức/);
  const out = await call('/api/out/' + m[1]);
  const cells = readCells(out.j)[0].cells;
  const get = (ref) => cells.find((c) => c.ref === ref);
  assert.equal(get('B2').value, '5'); assert.equal(get('A3').value, '7'); assert.equal(get('B3').value, '1250000');
  assert.equal(get('C3').formula, '=A3+B3');
  const sh = readZip(out.j).get('xl/worksheets/sheet1.xml').toString();
  assert.match(sh, /<x:c r="A3" s="1"><x:v>7<\/x:v><\/x:c>/); // giữ kiểu ô + tiền tố
  assert.match(readZip(out.j).get('xl/workbook.xml').toString(), /fullCalcOnLoad="1"/);
  console.log('✓ điền vào file gốc: giữ kiểu ô, giữ công thức, số đúng, Excel tự tính lại');
} finally { srv.kill(); fake.close(); }
console.log('TẤT CẢ ĐẠT (điền file gốc)');
