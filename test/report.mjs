// Kiểm thử: câu trả lời bị cắt → tự viết tiếp; khối ```baocao → Word + trang in.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { readZip } from '../lib/zip.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-rp-'));
const calls = [];
const part1 = 'Em đã lập báo cáo.\n\n```baocao Bao cao kho Nghe An 29-11\n# BÁO CÁO CUỐI NGÀY THỦ KHO\n\n## 1. Tồn kho\n\n| Mã | Tồn đầu | Xuất | Tồn cuối |\n|---|---|---|---|\n| AW-M905BV | 51 | 6 | 45 |\n| AW-M10';
const part2 = '00FV | 116 | 6 | 110 |\n\n## 2. Ghi chú\n\n- Không có **chênh lệch**\n- Tiền đã bàn giao đủ\n```\n\nAnh kiểm tra lại số tồn trước khi gửi.';
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); calls.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    const cont = /viết TIẾP/.test(JSON.stringify(body.messages.at(-1)));
    res.end(JSON.stringify(cont
      ? { content: [{ type: 'text', text: part2 }], stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 100 } }
      : { content: [{ type: 'text', text: part1 }], stop_reason: 'max_tokens', usage: { input_tokens: 100, output_tokens: 100 } }));
  });
}).listen(5497);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5498', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5497/' }, stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body) {
  const r = await fetch('http://127.0.0.1:5498' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, 'content-type': 'application/json' }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, ct, j: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  const r = await call('/api/chat', { text: 'làm báo cáo pdf' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(calls.length, 2);
  assert.ok(!r.j.message.cut);
  const m = /\[\[doc:([a-z0-9]+):(.+?)\]\]/.exec(r.j.message.text);
  assert.ok(m, r.j.message.text);
  assert.ok(r.j.message.text.includes('Anh kiểm tra lại'));
  console.log('✓ tự viết tiếp khi bị cắt');
  const html = await call('/api/doc/' + m[1]);
  const h = html.j.toString();
  assert.ok(h.includes('AW-M1000FV') && h.includes('<table>') && h.includes('<b>chênh lệch</b>') && h.includes('window.print'));
  const dx = await call('/api/doc/' + m[1] + '?fmt=docx');
  assert.equal(dx.status, 200);
  const z = readZip(dx.j);
  const doc = z.get('word/document.xml').toString();
  assert.ok(doc.includes('AW-M1000FV') && doc.includes('<w:tbl>') && doc.includes('BÁO CÁO CUỐI NGÀY'));
  fs.writeFileSync(path.join(tmp, 'out.docx'), dx.j);
  console.log('✓ báo cáo Word + trang in', path.join(tmp, 'out.docx'));
} finally { srv.kill(); fake.close(); }
console.log('TẤT CẢ ĐẠT (báo cáo)');
