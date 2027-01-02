// 0.56.0: tự chuyển sang mô hình mạnh hơn (Opus) khi Sonnet làm không nổi: mã lỗi 3 lần liền, AI tự xin, trả lời rỗng,
// câu trước bị 👎 hoặc người dùng nhắn "sai"; tắt được ở Quản trị.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v056-'));
const OPUS = 'claude-opus-5-6', SON = 'claude-sonnet-5-5';
let mode = '';
const bodies = [];
const sse = (res, blocks, stop) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const w = (e) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  w({ type: 'message_start', message: { usage: { input_tokens: 100 }, container: { id: 'cont_1' } } });
  blocks.forEach((b, i) => {
    if (b.type === 'text') { w({ type: 'content_block_start', index: i, content_block: { type: 'text', text: '' } }); w({ type: 'content_block_delta', index: i, delta: { type: 'text_delta', text: b.text } }); }
    else if (b.type === 'thinking') { w({ type: 'content_block_start', index: i, content_block: { type: 'thinking', thinking: '', signature: '' } }); w({ type: 'content_block_delta', index: i, delta: { type: 'thinking_delta', thinking: b.thinking } }); w({ type: 'content_block_delta', index: i, delta: { type: 'signature_delta', signature: 'SIG' } }); }
    else if (b.type === 'tool_use' || b.type === 'server_tool_use') { w({ type: 'content_block_start', index: i, content_block: { type: b.type, id: b.id, name: b.name, input: {} } }); w({ type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }); }
    else w({ type: 'content_block_start', index: i, content_block: b });
    w({ type: 'content_block_stop', index: i });
  });
  w({ type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 10 } });
  w({ type: 'message_stop' }); res.end();
};
const bashErr = (n) => [].concat(...Array.from({ length: n }, (_, k) => [
  { type: 'server_tool_use', id: 's' + k, name: 'bash_code_execution', input: { command: '# Đọc file\npython3 a.py' } },
  { type: 'bash_code_execution_tool_result', tool_use_id: 's' + k, content: { type: 'bash_code_execution_result', stdout: '', stderr: 'KeyError', return_code: 1, content: [] } },
]));
const fake = http.createServer((req, res) => {
  const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
    const buf = Buffer.concat(chunks);
    const json = (st, o) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/v1/files') return json(200, { id: 'file_1', expires_at: new Date(Date.now() + 7 * 86400e3).toISOString() });
    const body = JSON.parse(buf.toString('utf8'));
    if (body.max_tokens === 16) return json(200, { content: [{ type: 'text', text: '1' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 1 } });
    bodies.push(body);
    const n = bodies.length;
    if (mode === 'codeerr') return n === 1 ? sse(res, bashErr(3), 'pause_turn') : sse(res, [{ type: 'text', text: 'Xong bằng mô hình mạnh.' }], 'end_turn');
    if (mode === 'ask') {
      if (n === 1) return sse(res, [{ type: 'thinking', thinking: 'Tổng lệch.' }, { type: 'tool_use', id: 't1', name: 'nho_mo_hinh_manh', input: { ly_do: 'tổng không khớp' } }], 'tool_use');
      if (body.model === OPUS && body.messages.some((m) => Array.isArray(m.content) && m.content.some((b) => b.type === 'thinking'))) return json(400, { type: 'error', error: { type: 'invalid_request_error', message: 'thinking block from a different model cannot be used' } });
      return sse(res, [{ type: 'text', text: 'Đã khớp tổng.' }], 'end_turn');
    }
    if (mode === 'noopus' && body.model === OPUS) return json(404, { type: 'error', error: { type: 'not_found_error', message: 'model: claude-opus-5-6' } });
    if (mode === 'empty') return n === 1 ? sse(res, [{ type: 'text', text: '' }], 'end_turn') : sse(res, [{ type: 'text', text: 'Đây là câu trả lời.' }], 'end_turn');
    return sse(res, [{ type: 'text', text: 'OK' }], 'end_turn');
  });
}).listen(5761);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5762', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5761/v1/messages', ANTHROPIC_FILES_URL: 'http://127.0.0.1:5761/v1/files' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((rs) => srv.stdout.once('data', rs));
let cookie = '';
async function call(p, body, raw) {
  const rr = await fetch('http://127.0.0.1:5762' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, ...(raw ? raw : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = rr.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = rr.headers.get('content-type') || '';
  return { status: rr.status, j: ct.includes('json') ? await rr.json() : null, text: ct.includes('json') ? '' : await rr.text() };
}
const ask = async (m, text, extra = {}) => {
  mode = m; bodies.length = 0;
  const x = await call('/api/chat', { text, stream: true, ...extra });
  const evs = x.text.split('\n\n').filter((b) => b.startsWith('event:')).map((b) => ({ ev: /event: (\w+)/.exec(b)[1], d: JSON.parse(/data: (.*)/.exec(b)[1]) }));
  const done = evs.find((e) => e.ev === 'done');
  assert.ok(done, 'phải có kết quả: ' + JSON.stringify(evs.filter((e) => e.ev === 'error')));
  return { ...done.d, evs };
};
const convMsg = (id) => JSON.parse(fs.readFileSync(path.join(tmp, 'convs', 'thuykt', id + '.json'), 'utf8')).msgs.at(-1);
try {
  const sc = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code: sc, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA', defaultDailyVnd: 200000 });
  await call('/api/admin/users', { u: 'thuykt', name: 'Kế toán Thủy', pw: 'ketoan123', dept: 'Kế toán' });
  await call('/api/login', { u: 'thuykt', pw: 'ketoan123' });
  const up = await call('/api/upload', Buffer.from('Ma,SL\nKPT1,2\nKPT2,3\n'), { 'x-file-name': encodeURIComponent('ban.csv'), 'content-type': 'application/octet-stream' });
  const fid = up.j.id;

  // 1) Mã lỗi 3 lần liền → lượt sau dùng Opus, câu trả lời ghi lý do chuyển
  let a = await ask('codeerr', 'cộng cột SL', { fileIds: [fid] });
  assert.equal(bodies[0].model, SON);
  assert.ok(bodies[0].tools.some((t) => t.name === 'nho_mo_hinh_manh'));
  assert.match(JSON.stringify(bodies[0].system), /NHỜ MÔ HÌNH MẠNH/);
  assert.equal(bodies[1].model, OPUS);
  assert.equal(a.message.text, 'Xong bằng mô hình mạnh.');
  assert.equal(convMsg(a.convId).esc, 'mã lỗi 3 lần liền');
  assert.equal(convMsg(a.convId).model, OPUS);
  assert.ok(a.evs.some((e) => e.ev === 'status' && /mô hình mạnh hơn/.test(e.d.text)));
  const convA = a.convId;

  // 2) AI tự xin (kèm khối suy nghĩ của Sonnet; Opus không nhận → bỏ khối suy nghĩ rồi gọi lại)
  a = await ask('ask', 'kiểm tra tổng', { fileIds: [fid] });
  assert.equal(bodies[0].model, SON);
  assert.equal(bodies[1].model, OPUS);
  assert.equal(bodies.length, 3);
  assert.match(JSON.stringify(bodies[2].messages.at(-1)), /Đã chuyển sang mô hình mạnh hơn/);
  assert.equal(a.message.text, 'Đã khớp tổng.');
  assert.match(convMsg(a.convId).esc, /AI xin: tổng không khớp/);

  // 3) Trả lời rỗng → viết lại bằng Opus
  a = await ask('empty', 'tóm tắt file', { fileIds: [fid] });
  assert.equal(bodies[0].model, SON);
  assert.equal(bodies.at(-1).model, OPUS);
  assert.equal(a.message.text, 'Đây là câu trả lời.');
  const convE = a.convId;

  // 4) Người dùng nhắn "sai rồi" → câu đó dùng Opus từ đầu
  a = await ask('', 'sai rồi, làm lại theo mã', { convId: convA });
  assert.equal(bodies[0].model, OPUS);
  assert.equal(convMsg(convA).esc, 'người dùng báo sai');

  // 5) 👎 câu trước → câu sau dùng Opus từ đầu, chỉ một câu
  const idx = JSON.parse(fs.readFileSync(path.join(tmp, 'convs', 'thuykt', convE + '.json'), 'utf8')).msgs.length - 1;
  let r = await call('/api/feedback', { convId: convE, idx, vote: -1 });
  assert.equal(r.status, 200);
  a = await ask('', 'lọc các dòng SL > 2', { convId: convE });
  assert.equal(bodies[0].model, OPUS);
  a = await ask('', 'cảm ơn em', { convId: convE });
  assert.equal(bodies[0].model, SON, 'chỉ câu ngay sau 👎');

  // 5b) Máy chủ AI không nhận Opus → quay lại Sonnet, vẫn có câu trả lời
  mode = 'noopus';
  a = await ask('noopus', 'sai rồi nhé', { convId: convE });
  assert.equal(bodies[0].model, OPUS);
  assert.equal(bodies[1].model, SON);
  assert.equal(a.message.text, 'OK');
  assert.match(convMsg(convE).esc, /quay lại/);

  // 6) Tắt ở Quản trị → không chuyển, không có công cụ xin
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { escalate: 'off' });
  await call('/api/login', { u: 'thuykt', pw: 'ketoan123' });
  a = await ask('codeerr', 'cộng cột SL lần nữa', { fileIds: [fid] });
  assert.equal(bodies[1].model, SON);
  assert.ok(!bodies[0].tools.some((t) => t.name === 'nho_mo_hinh_manh'));
  console.log('v056 OK');
} finally { srv.kill(); fake.close(); }
