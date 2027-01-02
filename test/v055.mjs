// 0.55.0: việc nặng chạy nhiều bước như ChatGPT — không cắt cứng 10 phút (chỉ cắt khi máy chủ AI im lặng quá lâu, thử lại, rồi tổng hợp
// từ phần đã làm thay vì lỗi đỏ), giữ hộp chạy mã theo cuộc trò chuyện ("làm tiếp"), file Excel/CSV lớn tới 200 MB đi thẳng vào máy chạy mã.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v055-'));
let mode = '', hangsLeft = 0, uploadedBytes = 0;
const bodies = [];
const sse = (res, text, extra = {}) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const e of [
    { type: 'message_start', message: { usage: { input_tokens: 100, output_tokens: 1 }, ...extra } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', ...(extra.container ? { container: extra.container } : {}) }, usage: { output_tokens: 10 } },
    { type: 'message_stop' },
  ]) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  res.end();
};
const hang = (res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 100 } } })}\n\n`); };
const fake = http.createServer((req, res) => {
  const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
    const buf = Buffer.concat(chunks);
    const json = (st, o) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && req.url === '/v1/files') { uploadedBytes = buf.length; return json(200, { id: 'file_big1', expires_at: new Date(Date.now() + 7 * 86400e3).toISOString() }); }
    const body = JSON.parse(buf.toString('utf8'));
    if (body.max_tokens === 16) return json(200, { content: [{ type: 'text', text: '1' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 1 } });
    bodies.push(body);
    if (!body.stream) return json(200, { content: [{ type: 'text', text: 'json' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 2 } });
    if (mode === 'hang') { if (hangsLeft-- > 0) return hang(res); return sse(res, 'Em đã làm xong phần đầu: 1.200 dòng. Anh nhắn "làm tiếp" để em làm phần còn lại.'); }
    if (mode === 'slowcode') {
      // chạy mã mất 2,5 giây không gửi gì (lâu hơn mức chờ thường 1,2 giây, ít hơn mức chờ khi đang chạy mã)
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const w = (e) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
      w({ type: 'message_start', message: { usage: { input_tokens: 100 }, container: { id: 'cont_9' } } });
      w({ type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 's1', name: 'bash_code_execution', input: {} } });
      w({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ command: '# Đọc sheet Ban 29.12\npython3 doc.py' }) } });
      w({ type: 'content_block_stop', index: 0 });
      return setTimeout(() => {
        w({ type: 'content_block_start', index: 1, content_block: { type: 'bash_code_execution_tool_result', tool_use_id: 's1', content: { type: 'bash_code_execution_result', stdout: 'chuan bi\nĐã đọc 152.300 dòng sheet Ban\n', stderr: '', return_code: 0, content: [] } } });
        w({ type: 'content_block_stop', index: 1 });
        w({ type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } });
        w({ type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'Sheet Ban có 152.300 dòng.' } });
        w({ type: 'content_block_stop', index: 2 });
        w({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 10 } });
        w({ type: 'message_stop' }); res.end();
      }, 2500);
    }
    if (mode === 'box') return sse(res, 'Đã đọc file.', { container: { id: 'cont_9', expires_at: new Date(Date.now() + 30 * 86400e3).toISOString() } });
    if (mode === 'boxgone') {
      if (body.container) return json(400, { type: 'error', error: { type: 'invalid_request_error', message: 'container cont_9 not found or expired' } });
      return sse(res, 'Làm tiếp bằng hộp mới.', { container: { id: 'cont_10' } });
    }
    return sse(res, 'OK');
  });
}).listen(5751);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5752', DATA_DIR: tmp, CLAUDE_IDLE_MS: '1200', CLAUDE_CODE_IDLE_MS: '5000', ANTHROPIC_URL: 'http://127.0.0.1:5751/v1/messages', ANTHROPIC_FILES_URL: 'http://127.0.0.1:5751/v1/files' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((rs) => srv.stdout.once('data', rs));
let cookie = '';
async function call(p, body, raw) {
  const rr = await fetch('http://127.0.0.1:5752' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, ...(raw ? raw : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = rr.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = rr.headers.get('content-type') || '';
  return { status: rr.status, j: ct.includes('json') ? await rr.json() : null, text: ct.includes('json') ? '' : await rr.text() };
}
const up = (name, b) => call('/api/upload', b, { 'x-file-name': encodeURIComponent(name), 'content-type': 'application/octet-stream' });
const ask = async (m, text, extra = {}) => {
  mode = m; bodies.length = 0;
  const x = await call('/api/chat', { text, stream: true, ...extra });
  assert.equal(x.status, 200, x.text || JSON.stringify(x.j));
  const evs = x.text.split('\n\n').filter((b) => b.startsWith('event:')).map((b) => ({ ev: /event: (\w+)/.exec(b)[1], d: JSON.parse(/data: (.*)/.exec(b)[1]) }));
  const done = evs.find((e) => e.ev === 'done');
  assert.ok(done, 'phải có kết quả, không phải lỗi: ' + JSON.stringify(evs.filter((e) => e.ev === 'error')));
  return { ...done.d, evs };
};
try {
  const sc = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code: sc, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  await call('/api/admin/users', { u: 'thuykt', name: 'Kế toán Thủy', pw: 'ketoan123', dept: 'Kế toán' });
  await call('/api/login', { u: 'thuykt', pw: 'ketoan123' });

  // Máy chủ báo cỡ file được gửi (bật chạy mã → 200 MB)
  let st = await call('/api/state');
  assert.equal(st.j.maxUploadMB, 200);

  // 0) luồng trả lời mở đầu bằng dòng chú thích 2 KB (để Caddy/trình duyệt không giữ các dòng trạng thái ngắn)
  { mode = ''; const rr = await fetch('http://127.0.0.1:5752/api/chat', { method: 'POST', headers: { 'x-aig': '1', cookie, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'chào', stream: true }) });
    const txt = await rr.text(); assert.ok(txt.startsWith(':' + ' '.repeat(2048)), 'có dòng đệm'); }

  // 1) AI im lặng quá lâu một lần → tự chạy lại, người dùng nhận câu trả lời bình thường
  hangsLeft = 1;
  let a = await ask('hang', 'tổng hợp giúp em');
  assert.match(a.message.text, /1\.200 dòng/);
  assert.equal(bodies.length, 2);
  assert.ok(a.evs.some((e) => e.ev === 'status' && /chạy lâu, em đang chạy lại/.test(e.d.text)));

  // 2) Hai lần liền → AI được bảo viết từ phần đã làm (không gọi công cụ), không báo lỗi đỏ
  hangsLeft = 2;
  a = await ask('hang', 'tổng hợp lại', { convId: a.convId });
  assert.equal(bodies.length, 3);
  assert.equal(bodies[2].tool_choice?.type, 'none');
  assert.match(JSON.stringify(bodies[2].messages.at(-1)), /chạy quá lâu nên bị dừng/);
  assert.match(a.message.text, /làm tiếp/);

  // 3) Lần nào cũng im → câu hẹn "làm tiếp" thay cho "AI trả lời quá lâu"
  hangsLeft = 99;
  a = await ask('hang', 'làm tiếp', { convId: a.convId });
  assert.equal(bodies.length, 3);
  assert.match(a.message.text, /nhắn \*\*"làm tiếp"\*\*/);
  assert.doesNotMatch(a.message.text, /AI trả lời quá lâu/);
  const errLog = fs.readFileSync(path.join(tmp, 'error.log'), 'utf8');
  assert.match(errLog, /ai_lau/);

  // 4) File CSV 16 MB (quá 15 MB) → nhận, không đọc trên máy chủ, gửi thẳng cho máy chạy mã
  const line = 'KPT1234567,Tủ đông Sanaky VH-4099A4K,12,5990000,71880000\n';
  const bigCsv = Buffer.from('Ma,Ten,SL,Gia,ThanhTien\n' + line.repeat(Math.ceil(16.2 * 1048576 / Buffer.byteLength(line))));
  let r = await up('Ban 29-12.csv', bigCsv);
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.big, true);
  assert.match(r.j.note, /file lớn .* chạy mã/);
  const bigId = r.j.id;
  assert.ok(fs.existsSync(path.join(tmp, 'files', 'thuykt', bigId + '.bin')));
  assert.ok(!fs.existsSync(path.join(tmp, 'files', 'thuykt', bigId + '.upload')));
  assert.match(fs.readFileSync(path.join(tmp, 'files', 'thuykt', bigId + '.txt'), 'utf8'), /FILE LỚN/);
  // file không phải Excel/CSV quá 15 MB vẫn bị chặn
  r = await up('anh.pdf', Buffer.alloc(16 * 1048576, 1));
  assert.equal(r.status, 413);

  // 5) Câu có file: file lớn lên máy chủ AI, lời dặn có chia bước + OUTPUT_DIR, hộp chạy mã được nhớ theo cuộc trò chuyện
  a = await ask('box', 'đối chiếu giá', { fileIds: [bigId] });
  assert.ok(uploadedBytes > bigCsv.length, 'file lớn được gửi lên kho file');
  const sys = JSON.stringify(bodies[0].system);
  assert.match(sys, /OUTPUT_DIR/);
  assert.match(sys, /CHIA NHỎ TỪNG BƯỚC/);
  assert.match(sys, /FILE LỚN/);
  assert.ok(bodies[0].tools.some((t) => t.type === 'code_execution_20260521'));
  const conv = JSON.parse(fs.readFileSync(path.join(tmp, 'convs', 'thuykt', a.convId + '.json'), 'utf8'));
  assert.equal(conv.codeContainer?.id, 'cont_9');

  // 5b) Máy chạy mã chạy một lệnh lâu (không gửi gì về) → chờ theo mức riêng khi chạy mã, không cắt; báo bước và kết quả cho người dùng
  a = await ask('slowcode', 'đếm dòng sheet Ban', { convId: a.convId });
  assert.equal(bodies.length, 1, 'không phải chạy lại');
  assert.match(a.message.text, /152\.300 dòng/);
  assert.ok(a.evs.some((e) => e.ev === 'status' && e.d.text === 'Bước 1: Đọc sheet Ban 29.12…'), JSON.stringify(a.evs.filter((e) => e.ev === 'status')));
  assert.ok(a.evs.some((e) => e.ev === 'status' && e.d.text === 'Xong bước 1: Đã đọc 152.300 dòng sheet Ban'));
  assert.match(JSON.stringify(bodies[0].system), /BÁO TIẾN ĐỘ/);

  // 6) Câu sau trong cùng cuộc ("làm tiếp") dùng lại hộp cũ; hộp đã hết hạn → tự dùng hộp mới, không lỗi
  mode = 'box'; bodies.length = 0;
  a = await ask('box', 'làm tiếp', { convId: a.convId });
  assert.equal(bodies[0].container, 'cont_9');
  a = await ask('boxgone', 'làm tiếp nữa', { convId: a.convId });
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0].container, 'cont_9');
  assert.equal(bodies[1].container, undefined);
  assert.match(a.message.text, /hộp mới/);
  const conv2 = JSON.parse(fs.readFileSync(path.join(tmp, 'convs', 'thuykt', a.convId + '.json'), 'utf8'));
  assert.equal(conv2.codeContainer?.id, 'cont_10');

  // 7) Tắt chạy mã → chỉ nhận tới 15 MB như cũ
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { codeExec: 'off' });
  st = await call('/api/state');
  assert.equal(st.j.maxUploadMB, 15);
  r = await up('Ban 30-12.csv', bigCsv);
  assert.equal(r.status, 413);
  assert.match(r.j.error, /Chạy mã trên file/);
  console.log('v055 OK');
} finally { srv.kill(); fake.close(); }
