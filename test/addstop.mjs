// Kiểm thử bổ sung khi AI đang trả lời + nút dừng.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-add-'));
const bodies = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', async () => {
    const body = JSON.parse(b); bodies.push(body);
    const sent = JSON.stringify(body.messages);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const w = (e) => { try { res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`); } catch {} };
    w({ type: 'message_start', message: { usage: { input_tokens: 100 } } });
    w({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    const words = /BỔ SUNG/.test(sent) ? ['Đã ', 'tính ', 'với ', '61tr.'] : Array.from({ length: 60 }, (_, i) => `chữ${i} `);
    for (const x of words) { if (res.destroyed) return; w({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: x } }); await new Promise((r) => setTimeout(r, 50)); }
    w({ type: 'content_block_stop', index: 0 }); w({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 20 } }); res.end();
  });
}).listen(5689);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5688', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5689/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body) {
  const r = await fetch('http://127.0.0.1:5688' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return r;
}
// Chạy một lượt stream; khi thấy chữ đầu tiên thì gọi onFirst
async function runStream(body, onFirst) {
  const r = await call('/api/chat', { ...body, stream: true });
  const rd = r.body.getReader(), dec = new TextDecoder();
  let buf = '', fired = false; const evs = [];
  for (;;) {
    const c = await rd.read(); if (c.done) break;
    buf += dec.decode(c.value, { stream: true });
    let k; while ((k = buf.indexOf('\n\n')) >= 0) {
      const blk = buf.slice(0, k); buf = buf.slice(k + 2);
      const ev = /event: (\w+)/.exec(blk)?.[1]; if (!ev) continue;
      const d = JSON.parse(/data: (.*)/.exec(blk)[1]); evs.push({ ev, d });
      if (ev === 'delta' && !fired) { fired = true; await onFirst(); }
    }
  }
  return evs;
}
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  // 1) bổ sung giữa chừng
  let evs = await runStream({ text: 'tính doanh thu', runId: 'run1abcdef' }, async () => {
    const r = await call('/api/chat/add', { runId: 'run1abcdef', text: 'doanh thu là 61tr' });
    assert.equal(r.status, 200);
  });
  let done = evs.find((e) => e.ev === 'done').d;
  assert.equal(done.message.text, 'Đã tính với 61tr.');
  assert.ok(evs.some((e) => e.ev === 'status' && /Đã nhận bổ sung/.test(e.d.text)));
  assert.match(JSON.stringify(bodies.at(-1).messages), /doanh thu là 61tr/);
  const conv = await (await call('/api/convs/' + done.convId)).json();
  assert.deepEqual(conv.msgs[0].adds, ['doanh thu là 61tr']);
  assert.ok(done.message.vnd > 0);
  console.log('✓ bổ sung giữa chừng: AI làm lại với thông tin mới, lưu phần bổ sung');
  // 2) dừng
  evs = await runStream({ convId: done.convId, text: 'viết dài', runId: 'run2abcdef' }, async () => {
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await call('/api/chat/stop', { runId: 'run2abcdef' })).status, 200);
  });
  done = evs.find((e) => e.ev === 'done').d;
  assert.match(done.message.text, /^chữ0 [\s\S]*Đã dừng theo yêu cầu/);
  assert.doesNotMatch(done.message.text, /chữ59/);
  console.log('✓ dừng: giữ phần đã viết, ghi "đã dừng"');
  // 3) run đã xong / của người khác
  assert.equal((await call('/api/chat/add', { runId: 'run2abcdef', text: 'x' })).status, 404);
  // 4) lịch sử: lượt sau thấy phần bổ sung
  await runStream({ convId: done.convId, text: 'tiếp', runId: 'run3abcdef' }, async () => {});
  assert.match(JSON.stringify(bodies.at(-1).messages), /\[Bổ sung\]\\ndoanh thu là 61tr/);
  console.log('✓ lượt sau vẫn thấy phần bổ sung trong lịch sử');
} finally { srv.kill(); fake.close(); }
console.log('TẤT CẢ ĐẠT (bổ sung + dừng)');
