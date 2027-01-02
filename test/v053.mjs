// 0.53.0: câu có file Excel/CSV dùng mô hình kỹ; lời dặn làm theo FILE MẪU, tự kiểm lại, hỏi lại khi hai nghĩa;
// file do mã tạo ra trong hộp chạy mã (Excel nhiều sheet…) được tải về và gắn nút tải.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { writeXlsx, readXlsx } from '../lib/office.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v053-'));
const outXlsx = writeXlsx([{ name: 'Tong_hop', rows: [['Chỉ tiêu', 'Số'], ['Dòng lệch', 20]] }, { name: 'Chenh_lech_gia', rows: [['Mã', 'Chênh'], ['KPT1', 50000]] }]);
let mode = '';
const bodies = [], gets = [];
const fake = http.createServer((req, res) => {
  const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
    const buf = Buffer.concat(chunks);
    const send = (st, o) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && req.url === '/v1/files') return send(200, { id: 'file_in1', expires_at: new Date(Date.now() + 7 * 86400e3).toISOString() });
    if (req.method === 'GET' && req.url.startsWith('/v1/files/')) {
      gets.push(req.url);
      if (req.url === '/v1/files/file_out1') return send(200, { id: 'file_out1', filename: 'Kiem tra gia 29-12-2026.xlsx', size_bytes: outXlsx.length, downloadable: true });
      if (req.url === '/v1/files/file_out1/content') { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(outXlsx); }
      if (req.url === '/v1/files/file_bad') return send(200, { id: 'file_bad', filename: '../../etc/x.sh', size_bytes: 10 });
      return send(404, { error: { message: 'not found' } });
    }
    const body = JSON.parse(buf.toString('utf8'));
    if (body.max_tokens === 16) return send(200, { content: [{ type: 'text', text: '1' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 1 } });
    bodies.push(body);
    const u = { input_tokens: 100, output_tokens: 10 };
    if (mode === 'out') return send(200, { container: { id: 'cont_1' }, stop_reason: 'end_turn', usage: u, content: [
      { type: 'server_tool_use', id: 's1', name: 'bash_code_execution', input: { command: 'python3 lam.py' } },
      { type: 'bash_code_execution_tool_result', tool_use_id: 's1', content: { type: 'bash_code_execution_result', stdout: 'ok', stderr: '', return_code: 0, content: [{ type: 'bash_code_execution_output', file_id: 'file_out1' }, { type: 'bash_code_execution_output', file_id: 'file_bad' }, { type: 'bash_code_execution_output', file_id: 'file_in1' }] } },
      { type: 'text', text: 'Em đã làm bản rà soát 29/12 theo mẫu CT28: 20 dòng lệch giá. File: Kiem tra gia 29-12-2026.xlsx' }] });
    return send(200, { content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn', usage: u });
  });
}).listen(5741);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5742', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5741/v1/messages', ANTHROPIC_FILES_URL: 'http://127.0.0.1:5741/v1/files' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((rs) => srv.stdout.once('data', rs));
let cookie = '';
async function call(p, body, raw) {
  const rr = await fetch('http://127.0.0.1:5742' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, ...(raw ? raw : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = rr.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = rr.headers.get('content-type') || '';
  return { status: rr.status, ct, disp: rr.headers.get('content-disposition'), j: ct.includes('json') ? await rr.json() : null, buf: ct.includes('json') ? null : Buffer.from(await rr.arrayBuffer()) };
}
const up = (name, b) => call('/api/upload', b, { 'x-file-name': encodeURIComponent(name), 'content-type': 'application/octet-stream' });
const ask = async (m, text, extra = {}) => { mode = m; bodies.length = 0; const x = await call('/api/chat', { text, ...extra }); assert.equal(x.status, 200, JSON.stringify(x.j)); return x.j; };
try {
  const sc = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code: sc, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  await call('/api/admin/users', { u: 'thuykt', name: 'Kế toán Thủy', pw: 'ketoan123', dept: 'Kế toán' });
  await call('/api/login', { u: 'thuykt', pw: 'ketoan123' });

  // Câu không file: mô hình thường tự chấm 1 → Haiku
  let a = await ask('', 'chào em');
  assert.equal(bodies[0].model, 'claude-haiku-5-5');
  // Có file Excel: tự lên mô hình kỹ dù tự chấm 1
  const f = await up('Gia 29.12.xlsx', writeXlsx([{ name: 'Ban', rows: [['Mã', 'Giá'], ['A', 1]] }]));
  const m = await up('Kiem_tra_CT28_Ra_soat.xlsx', writeXlsx([{ name: 'Tong_hop', rows: [['x']] }]));
  a = await ask('out', 'Bạn ktra ngày 29.12 giống ngày 28.12', { fileIds: [f.j.id, m.j.id] });
  assert.equal(bodies[0].model, 'claude-sonnet-5-5', 'có file Excel → mô hình kỹ');
  const sys = typeof bodies[0].system === 'string' ? bodies[0].system : bodies[0].system.map((x) => x.text).join('\n');
  assert.match(sys, /FILE MẪU/); assert.match(sys, /KHÔNG so sánh hai file/); assert.match(sys, /OUTPUT_DIR/); assert.match(sys, /TỰ KIỂM LẠI/); assert.match(sys, /HỎI LẠI KHI HAI NGHĨA/);
  console.log('✓ câu có file Excel dùng mô hình kỹ; lời dặn có file mẫu, tự kiểm lại, lưu file kết quả, hỏi lại khi hai nghĩa');

  // File do mã tạo ra được tải về, gắn nút tải; bỏ file lạ và file đầu vào
  const msg = a.message;
  assert.equal(msg.files.length, 1, JSON.stringify(msg.files));
  assert.equal(msg.files[0].name, 'Kiem tra gia 29-12-2026.xlsx');
  assert.match(msg.text, /\[\[file:[a-z0-9]+:Kiem tra gia 29-12-2026\.xlsx\]\]/);
  assert.ok(!gets.some((g) => g.includes('file_in1')), 'không tải lại file đầu vào');
  assert.ok(!gets.includes('/v1/files/file_bad/content'), 'không tải file loại lạ');
  const dl = await call('/api/out/' + msg.files[0].id);
  assert.equal(dl.status, 200); assert.match(dl.disp, /Kiem%20tra%20gia%2029-12-2026\.xlsx/);
  assert.deepEqual(readXlsx(dl.buf).map((x) => x.name), ['Tong_hop', 'Chenh_lech_gia']);
  console.log('✓ file Excel nhiều sheet do mã tạo được lấy về, tải được đủ các sheet; bỏ file lạ và file đầu vào');
  const usage = fs.readFileSync(path.join(tmp, 'usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter((x) => x.u === 'thuykt' && !x.kind);
  assert.ok(usage.some((x) => x.why === 'có file Excel/CSV: dùng mô hình kỹ'));
} finally { srv.kill(); fake.close(); }
