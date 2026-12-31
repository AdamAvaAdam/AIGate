// 0.47.2: không còn câu trả lời rỗng "(AI không trả lời)".
// (1) AI gọi công cụ tới hết số bước → bước chốt không cho gọi thêm, AI tổng hợp câu trả lời
// (2) câu có file bảng (CSV/Excel) được nhiều bước hơn (14 thay vì 8)
// (3) AI trả về rỗng → nhắc viết lại một lần; vẫn rỗng → báo lý do và cách làm, ghi nhật ký lỗi
// (4) bộ lọc an toàn từ chối → báo rõ; (5) AI vẫn cố gọi công cụ ở bước chốt → báo chia nhỏ
// (6) luồng trả lời bị ngắt giữa chừng → tự thử lại một lần
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v0472-'));
let mode = 'loop';
const bodies = [];
let cutOnce = false;
const toolCall = (n) => ({ content: [{ type: 'tool_use', id: 'tu' + n, name: 'tinh_toan', input: { bieu_thuc: ['1+1'] } }], stop_reason: 'tool_use' });
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`); res.end(); };
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b);
    if (body.max_tokens === 16) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ content: [{ type: 'text', text: '2' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 1 } })); }
    bodies.push(body);
    const lastTxt = JSON.stringify(body.messages.at(-1));
    let out;
    if (body.stream) {
      if (!cutOnce) { cutOnce = true; return sse(res, [
        { type: 'message_start', message: { usage: { input_tokens: 100 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Đang so' } },
      ]); }
      return sse(res, [
        { type: 'message_start', message: { usage: { input_tokens: 100 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Giá khớp CT28.' } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
        { type: 'message_stop' },
      ]);
    }
    if (mode === 'loop') out = /Đã dùng hết số bước công cụ/.test(lastTxt) && body.tool_choice?.type === 'none' ? { content: [{ type: 'text', text: 'Đã kiểm tra 120 dòng, 3 dòng lệch giá.' }], stop_reason: 'end_turn' } : toolCall(bodies.length);
    else if (mode === 'stubborn') out = toolCall(bodies.length);
    else if (mode === 'empty1') out = /Em chưa viết câu trả lời nào/.test(lastTxt) ? { content: [{ type: 'text', text: 'Bảng giá 29/12 khớp với CT28.' }], stop_reason: 'end_turn' } : { content: [], stop_reason: 'end_turn' };
    else if (mode === 'empty') out = { content: [{ type: 'text', text: '' }], stop_reason: 'end_turn' };
    else if (mode === 'refusal') out = { content: [], stop_reason: 'refusal' };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ...out, usage: { input_tokens: 100, output_tokens: 10 } }));
  });
}).listen(5711);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5712', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5711/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, raw) {
  const r = await fetch('http://127.0.0.1:5712' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, ...(raw ? raw : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return r;
}
const ask = async (m, text, extra = {}) => { mode = m; bodies.length = 0; const r = await call('/api/chat', { text, ...extra }); const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j)); return j.message; };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  await call('/api/admin/users', { u: 'banhang1', name: 'Bán hàng 1', pw: 'banhang123', dept: 'Bán hàng' });
  await call('/api/login', { u: 'banhang1', pw: 'banhang123' });

  // (1) không file: 8 bước công cụ, bước thứ 9 chốt (tool_choice none + lời dặn) → có câu trả lời
  let m = await ask('loop', 'tính giúp');
  assert.equal(m.text, 'Đã kiểm tra 120 dòng, 3 dòng lệch giá.');
  assert.equal(bodies.length, 13, 'không file: 12 bước công cụ (0.48.0) + 1 bước chốt, có ' + bodies.length);
  assert.equal(bodies.at(-1).tool_choice?.type, 'none');
  assert.ok(bodies.slice(0, -1).every((x) => !x.tool_choice), 'các bước trước không ép');
  console.log('✓ hết số bước công cụ: bước chốt tổng hợp câu trả lời, không rỗng');

  // (2) có file CSV: 14 bước + 1 chốt
  const csv = ['Mã,Giá', ...Array.from({ length: 30 }, (_, i) => `M${i},${(i + 1) * 1000}`)].join('\n');
  const up = await (await call('/api/upload', Buffer.from(csv), { 'x-file-name': encodeURIComponent('Gia 29.12.csv'), 'content-type': 'application/octet-stream' })).json();
  m = await ask('loop', 'Bạn ktra giống CT28 cho tôi', { fileIds: [up.id] });
  assert.equal(m.text, 'Đã kiểm tra 120 dòng, 3 dòng lệch giá.');
  assert.equal(bodies.length, 141, 'có file: 140 bước (0.48.0) + 1 chốt, có ' + bodies.length);
  console.log('✓ câu có file được 140 bước công cụ');

  // (3a) rỗng một lần → nhắc → có câu trả lời
  m = await ask('empty1', 'kiểm tra giá 29.12');
  assert.equal(m.text, 'Bảng giá 29/12 khớp với CT28.');
  assert.equal(bodies.length, 2);
  console.log('✓ trả lời rỗng: tự nhắc viết lại một lần');

  // (3b) rỗng hai lần → báo lý do, không "(AI không trả lời)", ghi nhật ký (không có nội dung câu hỏi)
  m = await ask('empty', 'kiểm tra lại đi');
  assert.doesNotMatch(m.text, /\(AI không trả lời\)/);
  assert.match(m.text, /máy chủ AI trả về rỗng/);
  assert.match(m.text, /gửi lại/);
  const log = fs.readFileSync(path.join(tmp, 'error.log'), 'utf8');
  assert.match(log, /\[tra_loi_rong\].*"why":"empty"/);
  assert.doesNotMatch(log, /kiểm tra lại đi/, 'nhật ký không chép câu hỏi');
  console.log('✓ vẫn rỗng: báo lý do + cách làm, ghi nhật ký lỗi');

  // (4) từ chối
  m = await ask('refusal', 'xem file');
  assert.match(m.text, /từ chối/); assert.equal(bodies.length, 1, 'từ chối thì không nhắc lại');
  console.log('✓ bộ lọc an toàn từ chối: báo rõ');

  // (5) AI cứ gọi công cụ cả ở bước chốt → báo chia nhỏ
  m = await ask('stubborn', 'so hai file');
  assert.match(m.text, /chia nhỏ/);
  assert.match(fs.readFileSync(path.join(tmp, 'error.log'), 'utf8'), /"why":"steps"/);
  console.log('✓ quá nhiều bước: báo chia nhỏ yêu cầu');

  // (6) stream bị ngắt giữa chừng → thử lại một lần, ra câu trả lời đầy đủ
  mode = 'stream'; bodies.length = 0;
  const r = await call('/api/chat', { text: 'so giá', stream: true });
  const raw = await r.text();
  const done = JSON.parse(/event: done\ndata: (.*)/.exec(raw)[1]);
  assert.equal(done.message.text, 'Giá khớp CT28.');
  assert.equal(bodies.length, 2);
  assert.match(raw, /bị ngắt giữa chừng, em đang thử lại/);
  console.log('✓ luồng bị ngắt: tự thử lại một lần');
} finally { srv.kill(); fake.close(); }
