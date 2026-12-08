// Nhân viên xóa trò chuyện: biến mất khỏi danh sách của họ, quản trị cao nhất vẫn xem được (ghi "ĐÃ XÓA"); người khác không xem được.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-convdel-'));
const fake = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ content: [{ type: 'text', text: 'Chào chị' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 3 } })); }); }).listen(5711);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5710', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5711/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {}; let who = '';
const call = async (p, b, method) => { const r = await fetch('http://127.0.0.1:5710' + p, { method: method || (b ? 'POST' : 'GET'), headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '' }, body: b && JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0]; return { status: r.status, j: await r.json().catch(() => null) }; };
const as = (u, pw) => { who = u; return call('/api/login', { u, pw }); };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  await call('/api/admin/users/bulk', { items: [{ u: 'phuong', name: 'Nguyễn Thị Phượng', dept: 'Kho', pw: 'nhanvien1a', createIfMissing: true }, { u: 'qt.phu', name: 'QT phụ', pw: 'matkhau123', createIfMissing: true }] });
  await call('/api/admin/users', { u: 'qt.phu', role: 'admin' });
  await as('phuong', 'nhanvien1a');
  const c1 = (await call('/api/chat', { text: 'tồn kho tủ lạnh' })).j.convId;
  const c2 = (await call('/api/chat', { text: 'báo cáo xuất hàng' })).j.convId;
  assert.equal((await call('/api/convs/' + c1, undefined, 'DELETE')).status, 200);
  assert.deepEqual((await call('/api/convs')).j.map((c) => c.id), [c2]);
  assert.equal((await call('/api/convs/' + c1)).status, 404, 'nhân viên không mở lại được trò chuyện đã xóa');
  await as('dung', 'matkhau123');
  const list = (await call('/api/admin/convs/phuong')).j;
  assert.equal(list.length, 2); assert.equal(list.find((c) => c.id === c1).deleted, true);
  const v = (await call(`/api/admin/convs/phuong/${c1}`)).j;
  assert.match(v.title, /nhân viên đã xóa/); assert.ok(v.msgs.some((m) => /tồn kho/.test(m.text)));
  await as('qt.phu', 'matkhau123');
  assert.equal((await call(`/api/admin/convs/phuong/${c1}`)).status, 403);
  console.log('✓ nhân viên xóa trò chuyện: ẩn khỏi họ, quản trị cao nhất vẫn xem (ghi đã xóa), quản trị phụ không xem được');
} finally { srv.kill(); fake.close(); }
console.log('TẤT CẢ ĐẠT (xóa trò chuyện)');
