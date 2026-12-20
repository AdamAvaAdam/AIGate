// Kiểm thử AI tự học: 👍/👎 + đính chính → chờ duyệt → duyệt → AI dùng; tài liệu gốc; phạm vi bộ phận.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-kb-'));
const sysText = (b) => (Array.isArray(b.system) ? b.system.map((x) => x.text).join('\n') : String(b.system));
const lastRef = (b) => { const c = b.messages.at(-1).content; return Array.isArray(c) ? c.filter((x) => /^\[AIGate gửi kèm/.test(x.text || '')).map((x) => x.text).join('\n') : ''; };
const seen = (b) => sysText(b) + JSON.stringify(b.messages);
const bodies = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); bodies.push(body);
    const last = body.messages.at(-1);
    const lastText = typeof last.content === 'string' ? last.content : last.content.map((x) => x.text || '').join(' ');
    const isResult = Array.isArray(last.content) && last.content[0]?.type === 'tool_result';
    let out;
    if (/^Bạn biên tập/.test(body.system)) out = { content: [{ type: 'text', text: 'Tủ đông Sanaky được bảo hành 24 tháng.' }], stop_reason: 'end_turn' };
    else if (isResult) out = { content: [{ type: 'text', text: 'KQ: ' + last.content[0].content }], stop_reason: 'end_turn' };
    else if (/DEXUAT/.test(lastText)) out = { content: [{ type: 'tool_use', id: 'a1', name: 'de_xuat_kien_thuc', input: { noi_dung: 'Hàng trả lại phải có biên bản ký 2 bên trước khi nhập kho.', pham_vi: 'bo_phan' } }], stop_reason: 'tool_use' };
    else if (/TRA/.test(lastText)) out = { content: [{ type: 'tool_use', id: 'a2', name: 'tra_kien_thuc', input: { tu_khoa: 'kiểm kê cuối tháng' } }], stop_reason: 'tool_use' };
    else out = { content: [{ type: 'text', text: 'Tủ đông bảo hành 12 tháng.' }], stop_reason: 'end_turn' };
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ...out, usage: { input_tokens: 50, output_tokens: 10 } }));
  });
}).listen(5687);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5686', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5687/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, raw, tok) {
  const r = await fetch('http://127.0.0.1:5686' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', ...(tok ? { authorization: 'Bearer ' + tok } : { cookie }), ...(raw || { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && !tok) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  await call('/api/admin/users/bulk', { items: [{ u: 'kho1', name: 'Lê Thị Hoa', dept: 'Kho Nghệ An', createIfMissing: true }, { u: 'bh1', name: 'Trần Văn Nam', dept: 'Bán hàng', createIfMissing: true }] });
  const kho = (await call('/api/admin/as', { u: 'kho1' })).j.token, bh = (await call('/api/admin/as', { u: 'bh1' })).j.token;
  // tài liệu gốc (phạm vi Toàn công ty)
  const doc = '# QUY TRÌNH KIỂM KÊ CUỐI THÁNG\n\nKiểm kê cuối tháng làm vào ngày làm việc cuối cùng, sau 17h. Thủ kho in danh sách tồn từ phần mềm, đếm thực tế từng mã, ghi chênh lệch.\n\n# BẢO HÀNH\n\nHàng điện lạnh bảo hành theo hãng.';
  let r = await call('/api/admin/kb/doc', Buffer.from(doc), { 'x-file-name': encodeURIComponent('Quy trình kho.txt'), 'x-scope': encodeURIComponent('Toàn công ty'), 'content-type': 'application/octet-stream' });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.ok(r.j.chunks >= 1);
  // 1) hỏi → AI trả lời sai → 👎 + đính chính
  r = await call('/api/chat', { text: 'tủ đông bảo hành bao lâu' }, undefined, kho);
  const conv = r.j.convId, idx = r.j.message.idx;
  assert.equal(typeof idx, 'number');
  r = await call('/api/feedback', { convId: conv, idx, vote: -1, note: 'Sanaky bảo hành 24 tháng chứ không phải 12' }, undefined, kho);
  assert.equal(r.status, 200); assert.equal(r.j.queued, true);
  let kb = (await call('/api/admin/kb')).j;
  const pend = kb.items.find((x) => x.status === 'cho_duyet');
  assert.equal(pend.text, 'Tủ đông Sanaky được bảo hành 24 tháng.'); assert.equal(pend.scope, 'Kho Nghệ An'); assert.equal(pend.src.kind, 'feedback');
  assert.equal(kb.feedback.down, 1);
  const mem = (await call('/api/ledger', undefined, undefined, kho)).j.notes;
  assert.ok(mem.some((n) => /Đính chính: Sanaky bảo hành 24 tháng/.test(n.text)), 'người đính chính được nhớ ngay');
  console.log('✓ 👎 + đính chính → AI viết lại thành kiến thức, chờ duyệt; người đó được nhớ ngay');
  // 2) chưa duyệt thì người khác chưa thấy; duyệt phạm vi "Kho" → kho thấy, bán hàng không thấy
  await call('/api/chat', { text: 'bảo hành tủ đông sanaky mấy tháng' }, undefined, bh);
  assert.doesNotMatch(seen(bodies.at(-1)), /24 tháng/);
  await call('/api/admin/kb/item', { id: pend.id, text: pend.text, scope: 'Kho', status: 'da_duyet' });
  await call('/api/chat', { text: 'bảo hành tủ đông sanaky mấy tháng' }, undefined, kho);
  // 0.28.0: kiến thức tìm được đi kèm câu hỏi (sau điểm bộ nhớ đệm), lời dặn chung không đổi
  assert.match(lastRef(bodies.at(-1)), /Kiến thức công ty liên quan[\s\S]*Tủ đông Sanaky được bảo hành 24 tháng/);
  await call('/api/chat', { text: 'bảo hành tủ đông sanaky mấy tháng' }, undefined, bh);
  assert.doesNotMatch(seen(bodies.at(-1)), /24 tháng/);
  console.log('✓ duyệt rồi mới dùng; đúng phạm vi bộ phận');
  // 3) tài liệu gốc được đưa vào + tra_kien_thuc
  // 0.36.0: câu quy trình (không về hàng hóa) không kèm cả tài liệu, chỉ đoạn liên quan đi kèm câu hỏi
  await call('/api/chat', { text: 'quy trình kiểm kê cuối tháng thế nào' }, undefined, bh);
  assert.equal(typeof bodies.at(-1).system, 'string');
  assert.match(lastRef(bodies.at(-1)), /Tài liệu "Quy trình kho\.txt"[\s\S]*sau 17h/);
  // chọn "mọi câu" thì như 0.28.0: cả tài liệu gốc nằm đầu lời dặn
  assert.equal((await call('/api/admin/settings', { catalogWhen: 'luon' })).status, 200);
  await call('/api/chat', { text: 'quy trình kiểm kê cuối tháng thế nào' }, undefined, bh);
  assert.equal((await call('/api/admin/settings', { catalogWhen: 'hang' })).status, 200);
  { const b = bodies.at(-1);
    // 0.28.0: cả tài liệu gốc nằm đầu lời dặn, giữ bộ nhớ đệm 1 giờ; đoạn tài liệu không lặp lại ở phần gửi kèm
    assert.ok(Array.isArray(b.system)); assert.equal(b.system.length, 2);
    assert.match(b.system[0].text, /TÀI LIỆU GỐC CỦA CÔNG TY[\s\S]*Tài liệu "Quy trình kho\.txt"[\s\S]*sau 17h/);
    assert.deepEqual(b.system[0].cache_control, { type: 'ephemeral', ttl: '1h' }); assert.deepEqual(b.system[1].cache_control, { type: 'ephemeral' });
    assert.doesNotMatch(lastRef(b), /Quy trình kho\.txt/); }
  // tắt đưa cả tài liệu → quay về tìm đoạn liên quan, đi kèm câu hỏi; lời dặn là chữ thường như trước
  assert.equal((await call('/api/admin/settings', { catalogFull: 'off' })).status, 200);
  await call('/api/chat', { text: 'quy trình kiểm kê cuối tháng thế nào' }, undefined, bh);
  assert.equal(typeof bodies.at(-1).system, 'string');
  assert.match(lastRef(bodies.at(-1)), /Tài liệu "Quy trình kho\.txt"[\s\S]*sau 17h/);
  assert.equal((await call('/api/admin/settings', { catalogFull: 'fast' })).status, 200);
  console.log('✓ 0.28.0: cả tài liệu gốc trong bộ nhớ đệm 1 giờ; tắt thì về tìm đoạn');
  r = await call('/api/chat', { text: 'TRA giúp' }, undefined, bh);
  assert.match(r.j.message.text, /Quy trình kho\.txt[\s\S]*sau 17h/);
  console.log('✓ tài liệu gốc: tự đưa đoạn liên quan + công cụ tra, có nguồn');
  // 4) AI tự đề xuất kiến thức
  await call('/api/chat', { text: 'DEXUAT nhé' }, undefined, kho);
  kb = (await call('/api/admin/kb')).j;
  const ai = kb.items.find((x) => x.src?.kind === 'ai');
  assert.equal(ai.status, 'cho_duyet'); assert.equal(ai.scope, 'Kho Nghệ An'); assert.equal(ai.srcName, 'Lê Thị Hoa');
  console.log('✓ AI tự đề xuất kiến thức chung → chờ duyệt');
  // 5) 👍, bỏ, xóa, quyền
  r = await call('/api/feedback', { convId: conv, idx, vote: 1 }, undefined, kho); assert.equal(r.status, 200);
  assert.equal((await call('/api/feedback', { convId: conv, idx, vote: 1 }, undefined, bh)).status, 404, 'không chấm hội thoại người khác');
  assert.equal((await call('/api/admin/kb', undefined, undefined, kho)).status, 403);
  await call('/api/admin/kb/item', { id: ai.id, status: 'tu_choi' });
  kb = (await call('/api/admin/kb')).j;
  assert.ok(!kb.items.some((x) => x.id === ai.id));
  await call('/api/admin/kb/doc', { del: kb.docs[0].id });
  assert.equal((await call('/api/admin/kb')).j.docs.length, 0);
  console.log('✓ 👍, từ chối, xóa tài liệu, phân quyền');
} finally { srv.kill(); fake.close(); }
console.log('TẤT CẢ ĐẠT (tự học)');
