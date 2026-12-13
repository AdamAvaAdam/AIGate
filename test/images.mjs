// Kiểm thử tạo ảnh: Claude giả gọi công cụ tao_anh → Gemini giả trả ảnh → ảnh lưu & tải được, hạn mức ảnh/ngày.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-img-'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let claudeCalls = []; let geminiCalls = []; let openaiCalls = [];

const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.url.startsWith('/claude')) {
      const body = JSON.parse(b); claudeCalls.push(body);
      // Như API thật: chỉ Haiku 5.5 trong các model ở đây cho ép tool_choice "tool"; model khác trả 400
      if (body.tool_choice?.type === 'tool' && body.model !== 'claude-haiku-5-5') {
        res.statusCode = 400;
        return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'tool_choice: type "tool" and "any" are not supported for this model.' } }));
      }
      const last = body.messages[body.messages.length - 1];
      const isResult = Array.isArray(last.content) && last.content[0]?.type === 'tool_result';
      if (!isResult && body.tools?.some((t) => t.name === 'tao_anh')) {
        return res.end(JSON.stringify({ content: [{ type: 'tool_use', id: 'tu1', name: 'tao_anh', input: { mo_ta: 'Poster khuyến mại tủ lạnh', ti_le: '9:16' } }], stop_reason: 'tool_use', usage: { input_tokens: 1000, output_tokens: 50 } }));
      }
      const msg = isResult ? (last.content[0].is_error ? 'Lỗi: ' + last.content[0].content : 'Em đã tạo ảnh poster.') : 'Chưa bật ảnh';
      return res.end(JSON.stringify({ content: [{ type: 'text', text: msg }], stop_reason: 'end_turn', usage: { input_tokens: 1200, output_tokens: 30 } }));
    }
    if (req.url.includes(':generateContent')) {
      geminiCalls.push({ url: req.url, key: req.headers['x-goog-api-key'], body: JSON.parse(b) });
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }, { inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }] }, finishReason: 'STOP' }] }));
    }
    if (req.url.includes('/images/generations')) {
      openaiCalls.push(JSON.parse(b));
      return res.end(JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] }));
    }
    res.end('{}');
  });
}).listen(5397);

const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5398', DATA_DIR: tmp,
  ANTHROPIC_URL: 'http://127.0.0.1:5397/claude', GEMINI_URL: 'http://127.0.0.1:5397/gem', OPENAI_URL: 'http://127.0.0.1:5397/oai' }, stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => srv.stdout.once('data', r));
const B = 'http://127.0.0.1:5398';
let cookie = '';
async function call(p, body) {
  const r = await fetch(B + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, 'content-type': 'application/json' }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, ct, j: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });

  // Chưa có khóa ảnh → không gửi công cụ
  let r = await call('/api/chat', { text: 'vẽ poster' });
  assert.equal(r.status, 200);
  assert.ok(!claudeCalls.at(-1).tools.some((t) => t.name === 'tao_anh'));
  r = await call('/api/me/usage');
  assert.equal(r.j.canImage, false);

  r = await call('/api/admin/settings', { geminiKey: 'AIzaFAKEFAKEFAKEFAKEFAKE123', openaiKey: 'sk-proj-FAKEFAKEFAKEFAKEFAKE12' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  r = await call('/api/admin/settings');
  assert.equal(r.j.geminiTail, 'E123'); assert.equal(r.j.openaiTail, 'KE12'); assert.equal(r.j.geminiKeyEnc, undefined);
  r = await call('/api/me/usage');
  assert.equal(r.j.canImage, true); assert.equal(r.j.imagesLeft, 5);
  console.log('✓ lưu khóa ảnh');

  r = await call('/api/chat', { text: 'vẽ poster khuyến mại tủ lạnh', image: true });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.message.images.length, 1);
  assert.equal(geminiCalls.length, 1);
  assert.equal(geminiCalls[0].key, 'AIzaFAKEFAKEFAKEFAKEFAKE123');
  assert.ok(geminiCalls[0].url.includes('gemini-3.1-flash-lite-image'));
  assert.equal(geminiCalls[0].body.generationConfig.imageConfig.aspectRatio, '9:16');
  assert.deepEqual(claudeCalls.at(-2).tool_choice, { type: 'tool', name: 'tao_anh' });
  assert.equal(r.j.message.vnd, Math.round(((1000 * 0.1 + 50 * 0.5) + (1200 * 0.1 + 30 * 0.5)) / 1e6 * 26500) + 1000);
  // Phân tích kỹ (Sonnet 5.5) + Tạo ảnh: không gửi tool_choice ép buộc, vẫn tạo được ảnh
  let n0 = claudeCalls.length;
  let r2 = await call('/api/chat', { text: 'vẽ banner tủ đông', image: true, deep: true });
  assert.equal(r2.status, 200, JSON.stringify(r2.j));
  assert.equal(r2.j.message.images.length, 1);
  assert.equal(claudeCalls[n0].model, 'claude-sonnet-5-5');
  assert.equal(claudeCalls[n0].tool_choice, undefined);
  assert.ok(JSON.stringify(claudeCalls[n0].messages.at(-1)).includes('tao_anh'));
  console.log('✓ Phân tích kỹ + Tạo ảnh không lỗi');
  // Model lạ bị API từ chối ép công cụ → tự gọi lại không ép
  await call('/api/admin/settings', { modelFast: 'claude-moi-chua-biet' });
  n0 = claudeCalls.length;
  r2 = await call('/api/chat', { text: 'vẽ logo', image: true });
  assert.equal(r2.status, 200, JSON.stringify(r2.j));
  assert.equal(r2.j.message.images.length, 1);
  assert.deepEqual(claudeCalls[n0].tool_choice, { type: 'tool', name: 'tao_anh' });
  assert.equal(claudeCalls[n0 + 1].tool_choice, undefined);
  await call('/api/admin/settings', { modelFast: 'claude-haiku-5-5' });
  console.log('✓ model từ chối ép công cụ → gọi lại không ép');
  const img = await call('/api/img/' + r.j.message.images[0].id);
  assert.equal(img.status, 200); assert.equal(img.ct, 'image/png'); assert.ok(img.j.equals(PNG));
  console.log('✓ tạo ảnh qua Gemini, tính tiền, tải ảnh');

  // Đổi mặc định sang OpenAI
  await call('/api/admin/settings', { imageProvider: 'openai' });
  r = await call('/api/chat', { convId: r.j.convId, text: 'vẽ lại bằng chatgpt' });
  assert.equal(openaiCalls.length, 1); assert.equal(openaiCalls[0].size, '1024x1536');
  console.log('✓ tạo ảnh qua OpenAI');

  // Hạn mức ảnh: đặt người dùng 4 ảnh/ngày → đã dùng 4 → lần sau báo lỗi
  await call('/api/admin/users', { u: 'dung', imagesPerDay: 4 });
  r = await call('/api/me/usage'); assert.equal(r.j.imagesLeft, 0);
  r = await call('/api/chat', { text: 'vẽ nữa' });
  assert.equal(r.status, 200);
  const tr = claudeCalls.at(-1).messages.at(-1).content[0];
  assert.equal(tr.type, 'tool_result'); assert.ok(tr.is_error); assert.match(tr.content, /đủ 4 ảnh/);
  assert.equal(geminiCalls.length + openaiCalls.length, 4);
  console.log('✓ hạn mức ảnh/ngày');
  await call('/api/admin/users', { u: 'dung', imagesPerDay: 0 });
  await call('/api/chat', { text: 'vẽ' });
  assert.ok(!claudeCalls.at(-1).tools.some((t) => t.name === 'tao_anh'));
  console.log('✓ tắt tạo ảnh theo người');
} finally {
  srv.kill(); fake.close();
}
console.log('TẤT CẢ ĐẠT (ảnh)');
