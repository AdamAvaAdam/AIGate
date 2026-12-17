// 0.28.0: cả tài liệu gốc + bộ nhớ đệm ổn định; tra mạng bản mới cho Phân tích kỹ; câu AI chưa trả lời được; nói thay gõ qua Gemini.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v028-'));
const bodies = [];
const flags = { refuseNew: false, pause: false };
const sysText = (b) => (Array.isArray(b.system) ? b.system.map((x) => x.text).join('\n') : String(b.system));
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); bodies.push(body);
    const reply = (code, j) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (typeof body.system === 'string' && body.system.startsWith('Bạn phân loại')) return reply(200, { content: [{ type: 'text', text: '1' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 1 } });
    const ws = (body.tools || []).find((t) => t.name === 'web_search');
    if (flags.refuseNew && ws?.type === 'web_search_20260318') return reply(400, { type: 'error', error: { type: 'invalid_request_error', message: 'tools.0: this model requires allowed_callers ["direct"] for web_search_20260318' } });
    const last = body.messages.at(-1);
    const lastText = typeof last.content === 'string' ? last.content : last.content.map((x) => x.text || '').join(' ');
    if (flags.pause && !body.container) return reply(200, { content: [{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'x' } }], stop_reason: 'pause_turn', container: { id: 'container_abc', expires_at: '2026-12-17T10:00:00Z' }, usage: { input_tokens: 100, output_tokens: 10, server_tool_use: { web_search_requests: 1 } } });
    let text = 'Dạ em trả lời.';
    if (/KHONGBIET/.test(lastText)) text = 'Dạ, em chưa có thông tin về chính sách đổi trả hàng trưng bày. Anh hỏi phòng kinh doanh giúp em.';
    if (/TONKHO/.test(lastText)) text = 'AIGate chưa có số tồn kho, em không tìm thấy thông tin tồn kho mã này.';
    reply(200, { content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 0, cache_creation: { ephemeral_1h_input_tokens: 1000, ephemeral_5m_input_tokens: 0 } } });
  });
}).listen(5697);
const gem = { calls: [], gone: false };
const gfake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const model = /models\/([^:]+):generateContent/.exec(req.url)?.[1];
    gem.calls.push({ model, key: req.headers['x-goog-api-key'], body: JSON.parse(b) });
    res.writeHead(gem.gone && model === 'gemini-3.5-flash-lite' ? 404 : 200, { 'content-type': 'application/json' });
    if (gem.gone && model === 'gemini-3.5-flash-lite') return res.end(JSON.stringify({ error: { code: 404, message: 'models/gemini-3.5-flash-lite is not found' } }));
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Tủ đông Sanaky VH-4099A4K còn hàng không em' }] } }], usageMetadata: { promptTokenCount: 800, candidatesTokenCount: 20 } }));
  });
}).listen(5698);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5696', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5697/', GEMINI_URL: 'http://127.0.0.1:5698/v1beta' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, raw, tok) {
  const r = await fetch('http://127.0.0.1:5696' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', ...(tok ? { authorization: 'Bearer ' + tok } : { cookie }), ...(raw || { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && !tok) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
const chats = () => bodies.filter((b) => !(typeof b.system === 'string' && b.system.startsWith('Bạn phân loại')));
const usage = () => fs.readFileSync(path.join(tmp, 'usage.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA', autoRoute: 'off' });
  await call('/api/admin/users/bulk', { items: [{ u: 'bh1', name: 'Trần Văn Nam', dept: 'Bán hàng', createIfMissing: true }] });
  const bh = (await call('/api/admin/as', { u: 'bh1' })).j.token;
  const cat = '# TỦ ĐÔNG\n\n## Tủ đông Sanaky 2 cánh (mã VH-4099A4K)\nDung tích 400 lít, dàn đồng, 2 chế độ.\nNguồn: Đã rà soát và duyệt ngày 13/12/2026.\n\n## Tủ mát Alaska (mã LC-633H)\nDung tích 300 lít.\nNguồn: Đã rà soát và duyệt ngày 13/12/2026.';
  let r = await call('/api/admin/kb/doc', Buffer.from(cat), { 'x-file-name': encodeURIComponent('Danh mục.md'), 'x-scope': encodeURIComponent('Toàn công ty'), 'content-type': 'application/octet-stream' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  await call('/api/admin/kb/item', { text: 'Hàng trưng bày bán giảm 10% và không đổi trả.', scope: 'Toàn công ty' });

  // 1) Hai câu liên tiếp cùng cuộc trò chuyện: lời dặn giống hệt từng ký tự (bộ nhớ đệm dùng được), cả danh mục ở đầu
  r = await call('/api/chat', { text: 'tủ đông sanaky 2 cánh dung tích bao nhiêu' }, undefined, bh);
  const conv = r.j.convId;
  const a = chats().at(-1);
  r = await call('/api/chat', { convId: conv, text: 'hàng trưng bày có đổi trả không' }, undefined, bh);
  const b = chats().at(-1);
  assert.ok(Array.isArray(a.system)); assert.deepEqual(a.system, b.system, 'lời dặn không đổi giữa hai câu');
  assert.match(a.system[0].text, /Tủ đông Sanaky 2 cánh \(mã VH-4099A4K\)[\s\S]*400 lít/);
  assert.doesNotMatch(a.system[0].text, /Nguồn: Đã rà soát/, 'bỏ dòng nguồn lặp lại cho đỡ tốn');
  assert.deepEqual(a.system[0].cache_control, { type: 'ephemeral', ttl: '1h' });
  // tin nhắn đầu của câu 2 = tin nhắn câu 1 bỏ phần gửi kèm → tiền tố giống nhau, đọc từ bộ nhớ đệm
  const strip = (m) => ({ ...m, content: m.content.filter((x) => !/^\[AIGate gửi kèm/.test(x.text || '')).map(({ cache_control, ...x }) => x) });
  assert.deepEqual(strip(b.messages[0]), strip(a.messages[0]));
  const ref = b.messages.at(-1).content.at(-1);
  assert.match(ref.text, /^\[AIGate gửi kèm câu hỏi\][\s\S]*Hàng trưng bày bán giảm 10%/); assert.equal(ref.cache_control, undefined);
  assert.deepEqual(b.messages.at(-1).content.at(-2).cache_control, { type: 'ephemeral' }, 'điểm bộ nhớ đệm đặt trước phần gửi kèm');
  assert.doesNotMatch(sysText(b), /Hàng trưng bày bán giảm 10%/);
  // chi phí: ghi bộ nhớ đệm 1 giờ tính 2 lần giá đọc vào (Haiku 0,10 USD/1 triệu)
  const lastUse = usage().at(-1);
  assert.equal(lastUse.cat, 1); assert.equal(lastUse.usd, +((100 * 0.10 + 1000 * 0.10 * 2 + 10 * 0.5) / 1e6).toFixed(6));
  console.log('✓ cả danh mục ở đầu lời dặn, giữ nguyên giữa các câu; phần đổi theo câu đi kèm sau điểm bộ nhớ đệm; tính đúng giá ghi 1 giờ');

  // 2) Mô hình kỹ (mặc định chỉ mô hình thường) và tài liệu quá dài → không đưa cả, quay về tìm đoạn
  r = await call('/api/chat', { text: 'so sánh tủ đông sanaky 2 cánh với tủ mát alaska', deep: true });
  let q = chats().at(-1);
  assert.equal(q.model, 'claude-sonnet-5-5'); assert.equal(typeof q.system, 'string');
  assert.match(q.messages.at(-1).content.at(-1).text, /Tài liệu "Danh mục\.md"/);
  await call('/api/admin/settings', { catalogMaxChars: 10000 });
  await call('/api/admin/kb/doc', Buffer.from('# Dài\n\n' + 'Quy định giao hàng nội thành trong ngày, ngoại thành hôm sau. '.repeat(250)), { 'x-file-name': encodeURIComponent('Dài.txt'), 'x-scope': encodeURIComponent('Toàn công ty'), 'content-type': 'application/octet-stream' });
  await call('/api/chat', { text: 'tủ đông sanaky 2 cánh' }, undefined, bh);
  assert.equal(typeof chats().at(-1).system, 'string', 'quá mức ký tự thì không đưa cả');
  await call('/api/admin/settings', { catalogMaxChars: 170000 });
  console.log('✓ mô hình kỹ hoặc tài liệu quá dài: không đưa cả, vẫn có đoạn liên quan');

  // 3) Phân tích kỹ: tra mạng bản mới; máy chủ AI tạm dừng thì gửi lại mã hộp chạy mã; mô hình từ chối → bản cũ, nhớ lại
  flags.pause = true;
  r = await call('/api/chat', { text: 'Tìm hiểu sâu về Điện máy Bình Minh' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  let rs = chats().slice(-2);
  assert.equal(rs[0].tools.find((t) => t.name === 'web_search').type, 'web_search_20260318');
  assert.equal(rs[0].tools.find((t) => t.name === 'web_search').response_inclusion, 'excluded');
  assert.equal(rs[0].container, undefined); assert.equal(rs[1].container, 'container_abc', 'gửi lại mã hộp sau khi tạm dừng');
  assert.equal(rs[1].messages.at(-1).role, 'assistant');
  flags.pause = false;
  // hỏi thường vẫn bản cũ
  await call('/api/chat', { text: 'thời tiết hà nội hôm nay' });
  assert.equal(chats().at(-1).tools.find((t) => t.name === 'web_search').type, 'web_search_20250305');
  flags.refuseNew = true;
  const n0 = chats().length;
  r = await call('/api/chat', { text: 'Tìm hiểu sâu về Điện máy Hoàng Long' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  rs = chats().slice(n0);
  assert.equal(rs.length, 2); assert.equal(rs[1].tools.find((t) => t.name === 'web_search').type, 'web_search_20250305');
  await call('/api/chat', { text: 'Tìm hiểu sâu về Điện máy Thành Đô' });
  assert.equal(chats().at(-1).tools.find((t) => t.name === 'web_search').type, 'web_search_20250305', 'nhớ mô hình đã từ chối');
  flags.refuseNew = false;
  await call('/api/admin/settings', { researchSearchNew: 'off' });
  console.log('✓ Phân tích kỹ dùng tra mạng bản mới, gửi lại mã hộp khi tạm dừng, bị từ chối thì về bản cũ');

  // 4) Câu AI chưa trả lời được: câu "chưa có thông tin" + 👎; không tính câu báo chưa có tồn kho; chỉ quản trị cao nhất xem
  r = await call('/api/chat', { text: 'KHONGBIET chính sách đổi trả hàng trưng bày' }, undefined, bh);
  await call('/api/chat', { text: 'TONKHO mã VH-4099A4K còn không' }, undefined, bh);
  r = await call('/api/chat', { text: 'bảo hành tủ mát alaska mấy năm' }, undefined, bh);
  await call('/api/feedback', { convId: r.j.convId, idx: r.j.message.idx, vote: -1, note: '' }, undefined, bh);
  let g = await call('/api/admin/gaps');
  assert.equal(g.status, 200);
  assert.equal(g.j.items.length, 2, JSON.stringify(g.j.items));
  const ai = g.j.items.find((x) => x.kind === 'ai'), down = g.j.items.find((x) => x.kind === 'down');
  assert.match(ai.q, /chính sách đổi trả hàng trưng bày/); assert.match(ai.a, /chưa có thông tin/); assert.equal(ai.name, 'Trần Văn Nam'); assert.equal(ai.dept, 'Bán hàng');
  assert.match(down.q, /bảo hành tủ mát alaska/);
  assert.equal((await call('/api/admin/gaps', undefined, undefined, bh)).status, 403);
  // hỏi lại cùng câu → gộp, đếm số lần
  await call('/api/chat', { text: 'KHONGBIET chính sách đổi trả hàng trưng bày' }, undefined, bh);
  g = await call('/api/admin/gaps');
  assert.equal(g.j.items.find((x) => x.kind === 'ai').n, 2);
  // bỏ qua → mất khỏi danh sách; nhân viên xóa cuộc trò chuyện → không hiện nữa
  assert.equal((await call('/api/admin/gaps', { ids: g.j.items.find((x) => x.kind === 'down').ids })).status, 200);
  g = await call('/api/admin/gaps');
  assert.ok(!g.j.items.some((x) => x.kind === 'down'));
  const aiConv = g.j.items.find((x) => x.kind === 'ai');
  const convOf = JSON.parse(fs.readFileSync(path.join(tmp, 'gaps.jsonl'), 'utf8').trim().split('\n')[0]).conv;
  assert.equal((await fetch('http://127.0.0.1:5696/api/convs/' + convOf, { method: 'DELETE', headers: { 'x-aig': '1', authorization: 'Bearer ' + bh } })).status, 200);
  g = await call('/api/admin/gaps');
  assert.equal(g.j.items.find((x) => x.kind === 'ai')?.n || 0, aiConv.n - 1, 'nhân viên xóa cuộc trò chuyện thì câu đó không hiện nữa');
  console.log('✓ câu AI chưa trả lời được: ghi câu "chưa có thông tin" và 👎, gộp câu trùng, bỏ qua được, chỉ quản trị cao nhất xem');

  // 5) Nói thay gõ: chưa có khóa Gemini → trình duyệt tự nghe; có khóa → ghi âm gửi máy chủ, Gemini chép lại, tính vào chi phí
  let me = (await call('/api/me/usage', undefined, undefined, bh)).j;
  assert.equal(me.voice, 'browser');
  const wav = Buffer.alloc(32044, 1); wav.write('RIFF', 0); wav.write('WAVE', 8);
  r = await call('/api/stt', wav, { 'content-type': 'audio/wav' }, bh);
  assert.equal(r.status, 409);
  await call('/api/admin/settings', { geminiKey: 'AIzaTEST_AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  me = (await call('/api/me/usage', undefined, undefined, bh)).j;
  assert.equal(me.voice, 'gemini'); assert.equal(me.voiceMaxSec, 90);
  r = await call('/api/stt', wav, { 'content-type': 'audio/wav' }, bh);
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.text, 'Tủ đông Sanaky VH-4099A4K còn hàng không em');
  const gc = gem.calls.at(-1);
  assert.equal(gc.model, 'gemini-3.5-flash-lite'); assert.equal(gc.key, 'AIzaTEST_AAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  assert.equal(gc.body.contents[0].parts[1].inlineData.mimeType, 'audio/wav'); assert.match(gc.body.contents[0].parts[0].text, /NGUYÊN VĂN/);
  const su = usage().at(-1); assert.equal(su.kind, 'stt'); assert.equal(su.u, 'bh1'); assert.ok(su.vnd >= 0);
  gem.gone = true;
  r = await call('/api/stt', wav, { 'content-type': 'audio/wav' }, bh);
  assert.equal(r.status, 200); assert.equal(gem.calls.at(-1).model, 'gemini-3.1-flash-lite', 'mô hình ngừng → mô hình dự phòng');
  assert.equal((await call('/api/stt', Buffer.from('x'.repeat(3000)), { 'content-type': 'text/plain' }, bh)).status, 415);
  await call('/api/admin/settings', { voiceInput: 'browser' });
  assert.equal((await call('/api/me/usage', undefined, undefined, bh)).j.voice, 'browser');
  console.log('✓ nói thay gõ: Gemini chép lời, tính vào chi phí, mô hình ngừng thì dùng dự phòng, tắt thì về trình duyệt');
  console.log('\nOK 0.28.0');
} finally { srv.kill(); fake.close(); gfake.close(); }
