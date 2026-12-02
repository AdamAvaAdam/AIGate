// Kiểm thử trả lời dạng stream (chữ hiện dần + trạng thái công cụ) và bảng lớn chỉ gửi mẫu.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-stream-'));
const bodies = [];
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`); res.end(); };
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); bodies.push(body);
    const last = body.messages.at(-1);
    const isResult = Array.isArray(last.content) && last.content[0]?.type === 'tool_result';
    if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ content: [{ type: 'text', text: 'json' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 2 } })); }
    if (/MANG/.test(JSON.stringify(last))) return sse(res, [
      { type: 'message_start', message: { usage: { input_tokens: 100 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 'srv1', name: 'web_search', input: {} } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"query":"bảo hành tủ đông Sanaky"}' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 'srv1', content: [{ type: 'web_search_result', url: 'https://sanaky.vn/bao-hanh', title: 'Chính sách bảo hành Sanaky', encrypted_content: 'x' }] } },
      { type: 'content_block_stop', index: 1 },
      { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'Sanaky bảo hành 24 tháng.' } },
      { type: 'content_block_delta', index: 2, delta: { type: 'citations_delta', citation: { type: 'web_search_result_location', url: 'https://sanaky.vn/bao-hanh', title: 'Chính sách bảo hành Sanaky', cited_text: '24 tháng' } } },
      { type: 'content_block_stop', index: 2 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 20, server_tool_use: { web_search_requests: 1 } } },
    ]);
    if (!isResult) return sse(res, [
      { type: 'message_start', message: { usage: { input_tokens: 100, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Cần cộng ' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hai số.' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'SIG123' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Để em tính.' } },
      { type: 'content_block_stop', index: 1 },
      { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'tu1', name: 'tinh_toan', input: {} } },
      { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"bieu_thuc": ["40000' } },
      { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '000+55000000"]}' } },
      { type: 'content_block_stop', index: 2 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 30 } },
      { type: 'message_stop' },
    ]);
    const prev = body.messages.at(-2).content;
    if (prev[0].type !== 'thinking' || prev[0].thinking !== 'Cần cộng hai số.' || prev[0].signature !== 'SIG123') { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'each thinking block must contain thinking' } })); }
    const r = JSON.parse(last.content[0].content)[0].ket_qua;
    return sse(res, [
      { type: 'message_start', message: { usage: { input_tokens: 150, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Anh/chị đã bán ' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: `${r}đ.` } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 12 } },
    ]);
  });
}).listen(5693);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5692', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5693/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, raw) {
  const r = await fetch('http://127.0.0.1:5692' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, ...(raw || { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return r;
}
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  let r = await call('/api/chat', { text: 'tính', stream: true });
  assert.match(r.headers.get('content-type'), /event-stream/);
  const raw = await r.text();
  const evs = raw.split('\n\n').filter((b) => b.startsWith('event:')).map((b) => ({ ev: /event: (\w+)/.exec(b)[1], d: JSON.parse(/data: (.*)/.exec(b)[1]) }));
  const kinds = evs.map((e) => e.ev);
  assert.deepEqual([...new Set(kinds)].sort(), ['delta', 'done', 'reset', 'status']);
  assert.ok(evs.some((e) => e.ev === 'status' && /Đang tính toán/.test(e.d.text)));
  assert.ok(kinds.indexOf('reset') > kinds.indexOf('delta'), 'xóa chữ trước khi dùng công cụ');
  const done = evs.find((e) => e.ev === 'done').d;
  assert.equal(done.message.text, 'Anh/chị đã bán 95000000đ.');
  const streamed = evs.slice(kinds.lastIndexOf('reset')).filter((e) => e.ev === 'delta').map((e) => e.d.text).join('');
  assert.equal(streamed, 'Anh/chị đã bán 95000000đ.');
  assert.ok(done.message.vnd > 0, 'tính tiền theo usage của stream');
  console.log('✓ stream: chữ hiện dần, trạng thái công cụ, kết quả đúng');
  r = await call('/api/chat', { text: 'MANG bảo hành', stream: true });
  const raw2 = await r.text();
  assert.match(raw2, /Đang tìm trên mạng: “bảo hành tủ đông Sanaky”/);
  const done2 = JSON.parse(/event: done\ndata: (.*)/.exec(raw2)[1]);
  assert.match(done2.message.text, /^Sanaky bảo hành 24 tháng\.\n\n\*\*Nguồn tra cứu:\*\* \[Chính sách bảo hành Sanaky\]\(https:\/\/sanaky\.vn\/bao-hanh\)$/);
  assert.ok(done2.message.vnd >= 265, 'tính tiền lượt tìm: ' + done2.message.vnd);
  assert.ok(bodies.at(-1).tools.some((t) => t.type === 'web_search_20250305'));
  console.log('✓ tra mạng: trạng thái, nguồn trích dẫn, tính tiền lượt tìm');
  // không stream vẫn chạy như cũ
  r = await call('/api/chat', { text: 'x' });
  assert.equal((await r.json()).message.text, 'json');
  // lỗi trước khi bắt đầu → JSON
  await call('/api/admin/users', { u: 'dung', dailyVnd: 0.0001 });
  r = await call('/api/chat', { text: 'y', stream: true });
  assert.equal(r.status, 429); assert.match((await r.json()).error, /100%/);
  await call('/api/admin/users', { u: 'dung', dailyVnd: null });
  console.log('✓ không stream vẫn chạy, lỗi hạn mức trả JSON');
  // bảng lớn: chỉ gửi mẫu + thống kê
  const lines = ['Khách,Số tiền'];
  for (let i = 0; i < 1000; i++) lines.push(`Khách ${i % 7},${(i + 1) * 1000}`);
  const up = await (await call('/api/upload', Buffer.from(lines.join('\n')), { 'x-file-name': 'cong-no.csv', 'content-type': 'application/octet-stream' })).json();
  assert.match(up.note, /bảng lớn/);
  await call('/api/chat', { text: 'tổng', fileIds: [up.id] });
  const sent = JSON.stringify(bodies.at(-1).messages);
  assert.match(sent, /BẢNG LỚN: 1000 dòng/); assert.match(sent, /tổng 500500000/); assert.match(sent, /7 giá trị khác nhau/);
  assert.doesNotMatch(sent, /Khách 3,500000|500000\\t/);
  assert.ok(sent.length < 20000, 'gửi ít: ' + sent.length);
  console.log('✓ bảng lớn: chỉ gửi tên cột, thống kê và dòng mẫu (' + sent.length + ' ký tự)');
} finally { srv.kill(); fake.close(); }
console.log('TẤT CẢ ĐẠT (stream + bảng lớn)');
