// Kiểm thử nhanh: chạy cổng với AI giả, thử thiết lập, đăng nhập, tải Excel, hỏi, tải file Excel trả về.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { writeXlsx, readXlsx, parseCsv } from '../lib/office.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-'));
let lastReq = null;

// 1. Đọc/ghi Excel
const x = writeXlsx([{ name: 'Tồn kho', rows: [['Mã', 'Tên', 'SL'], ['RT38', 'Tủ lạnh <Samsung> & "X"', 12], ['A', 'B', 1234567]] }, { name: 'Tồn kho', rows: [] }]);
const back = readXlsx(x);
assert.equal(back.length, 2);
assert.equal(back[0].name, 'Tồn kho');
assert.deepEqual(back[0].rows[1], ['RT38', 'Tủ lạnh <Samsung> & "X"', '12']);
assert.equal(back[0].rows[2][2], '1234567');
assert.deepEqual(parseCsv('a;b\n"x;y";2\n'), [['a', 'b'], ['x;y', '2']]);
console.log('✓ Excel/CSV');

// 2. AI giả
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    lastReq = { headers: req.headers, body: JSON.parse(b) };
    const reply = 'Tổng **12** chiếc.\n\n| Mã | SL |\n|---|---|\n| RT38 | 12 |\n\n```excel\n{"tenFile":"Bao cao thu","sheets":[{"ten":"TH","rows":[["Mã","SL"],["RT38",12]]}]}\n```';
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ model: 'claude-haiku-5-5', content: [{ type: 'text', text: reply }], stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 300 } }));
  });
}).listen(5299);

const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5298', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5299/v1/messages' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const B = 'http://127.0.0.1:5298';
let cookie = '';
async function call(p, body, extra = {}) {
  const r = await fetch(B + p, {
    method: body !== undefined ? 'POST' : 'GET',
    headers: { 'x-aig': '1', cookie, ...(extra.raw ? extra.headers : { 'content-type': 'application/json' }) },
    body: extra.raw ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, j: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
try {
  let r = await call('/api/state');
  assert.equal(r.j.needSetup, true);
  r = await call('/api/setup', { code: 'SAI', u: 'dung', pw: '12345678' });
  assert.equal(r.status, 403);
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  r = await call('/api/setup', { code, u: 'dung', name: 'Dũng', pw: 'matkhau123' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  r = await call('/api/login', { u: 'dung', pw: 'sai' });
  assert.equal(r.status, 401);
  r = await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  assert.equal(r.status, 200);
  console.log('✓ thiết lập + đăng nhập');

  r = await call('/api/chat', { text: 'chào' });
  assert.equal(r.status, 503); // chưa có khóa
  r = await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  assert.equal(r.status, 200);
  r = await call('/api/admin/settings');
  assert.equal(r.j.keyTail, 'AAAA');
  assert.equal(r.j.apiKeyEnc, undefined);
  console.log('✓ khóa API lưu mã hóa');

  r = await call('/api/upload', x, { raw: true, headers: { 'x-file-name': encodeURIComponent('Tồn kho.xlsx'), 'content-type': 'application/octet-stream' } });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const fid = r.j.id;
  r = await call('/api/upload', Buffer.from('abc'), { raw: true, headers: { 'x-file-name': 'a.xls' } });
  assert.equal(r.status, 400);
  r = await call('/api/chat', { text: 'Tổng tồn?', fileIds: [fid] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(lastReq.headers['x-api-key'], 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  assert.equal(lastReq.body.model, 'claude-haiku-5-5');
  const sent = JSON.stringify(lastReq.body.messages);
  assert.ok(sent.includes('RT38') && sent.includes('Tồn kho.xlsx'));
  const m = /\[\[file:([a-z0-9]+):(.+?)\]\]/.exec(r.j.message.text);
  assert.ok(m, r.j.message.text);
  assert.equal(r.j.message.vnd, Math.round((2000 * 0.1 + 300 * 0.5) / 1e6 * 26500));
  const conv = r.j.convId;
  r = await call('/api/out/' + m[1]);
  assert.equal(r.status, 200);
  assert.equal(readXlsx(r.j)[0].rows[1][0], 'RT38');
  console.log('✓ hỏi + xuất Excel');

  r = await call('/api/chat', { convId: conv, text: 'thêm cột' });
  assert.equal(lastReq.body.messages.length, 3);
  r = await call('/api/convs');
  assert.equal(r.j.length, 1);

  // tài khoản thủ kho + hạn mức
  r = await call('/api/admin/users', { u: 'thukho1', name: 'Thủ kho 1', pw: 'thukho123', dailyVnd: 1 });
  assert.equal(r.status, 200);
  const adminCookie = cookie; cookie = '';
  r = await call('/api/login', { u: 'thukho1', pw: 'thukho123' });
  r = await call('/api/admin/users');
  assert.equal(r.status, 403);
  r = await call('/api/convs/' + conv);
  assert.equal(r.status, 404); // không xem được của người khác
  r = await call('/api/chat', { text: 'a' });
  assert.equal(r.status, 200);
  assert.equal(r.j.message.vnd, undefined, 'nhân viên không thấy tiền từng câu');
  assert.equal(r.j.usage.used, undefined); assert.equal(r.j.usage.cap, undefined); assert.equal(r.j.usage.hours, 5);
  assert.equal(r.j.usage.usedPct, 100); assert.equal(r.j.usage.limited, true);
  const mine = await call('/api/me/usage');
  assert.equal(mine.j.used, undefined); assert.ok(mine.j.resetAt, 'báo giờ dùng tiếp'); assert.equal(mine.j.usedPct, 100);
  const cv = await call('/api/convs/' + r.j.convId);
  assert.ok(cv.j.msgs.every((x) => x.vnd === undefined));
  console.log('✓ nhân viên chỉ thấy %, không thấy tiền');
  r = await call('/api/chat', { text: 'b' });
  assert.equal(r.status, 429); // hết hạn mức 1đ
  assert.doesNotMatch(r.j.error, /\d+đ/); assert.match(r.j.error, /100%[\s\S]*chu kỳ 5 giờ[\s\S]*Dùng tiếp được từ \d\d:\d\d/);
  cookie = adminCookie; await call('/api/admin/users', { u: 'thukho1', limitHours: 1 }); cookie = '';
  await call('/api/login', { u: 'thukho1', pw: 'thukho123' });
  r = await call('/api/me/usage'); assert.equal(r.j.hours, 1);
  console.log('✓ phân quyền + hạn mức');
  cookie = adminCookie;
  for (let i = 0; i < 6; i++) await call('/api/login', { u: 'thukho1', pw: 'sai' });
  r = await call('/api/login', { u: 'thukho1', pw: 'thukho123' });
  assert.equal(r.status, 429);
  console.log('✓ khóa đăng nhập sau nhiều lần sai');
  r = await call('/api/admin/usage');
  assert.equal(r.status, 200);
  assert.equal(r.j.byUser.length, 2);
  console.log('✓ thống kê chi phí');
} finally {
  srv.kill(); fake.close();
}
console.log('TẤT CẢ ĐẠT');
