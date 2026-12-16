// Kiểm thử "Tìm hiểu sâu" (0.22.0): tích ô hoặc câu bắt đầu "Tìm hiểu sâu…" → mô hình kỹ, tối đa 8 lượt tìm,
// lời dặn phạm vi (doanh nghiệp/sản phẩm, không dò đời tư), báo cáo có nguồn, đếm vào sổ chi phí,
// giới hạn số lần/người/ngày, chặn khi hạn mức còn ít, quản trị tắt được, câu hỏi thường không bị ảnh hưởng.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const AI_PORT = 5737, SRV_PORT = 5738;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aig-rs-'));
const bodies = [];
const REPORT = '**Tóm tắt**\n- Điện máy Bình Minh có 3 cửa hàng ở Hà Nội [1]\n\n## Sản phẩm\nTủ đông, tủ mát [1]\n\n## Chưa rõ / cần kiểm tra thêm\n- Doanh thu\n\n## Nguồn\n[1] https://binhminh.example.vn/gioi-thieu';
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); bodies.push(body);
    const sysTxt = typeof body.system === 'string' ? body.system : JSON.stringify(body.system || '');
    // Phân tích kỹ: AI chỉ tra mạng khi câu cần thông tin bên ngoài (ở đây: câu nhắc tới Bình Minh)
    const research = /CHẾ ĐỘ TÌM HIỂU SÂU/.test(sysTxt) || (/CHẾ ĐỘ PHÂN TÍCH KỸ/.test(sysTxt) && /Bình Minh/.test(JSON.stringify(body.messages || [])));
    const out = !body.tools ? { content: [{ type: 'text', text: '1' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 1 } }
      : research ? {
        content: [
          { type: 'server_tool_use', id: 'srv1', name: 'web_search', input: { query: 'Điện máy Bình Minh' } },
          { type: 'web_search_tool_result', tool_use_id: 'srv1', content: [{ type: 'web_search_result', url: 'https://binhminh.example.vn/gioi-thieu', title: 'Giới thiệu Bình Minh' }] },
          { type: 'text', text: REPORT },
        ],
        stop_reason: 'end_turn', usage: { input_tokens: 4000, output_tokens: 1500, server_tool_use: { web_search_requests: 3 } },
      }
      : { content: [{ type: 'text', text: 'Trả lời thường.' }], stop_reason: 'end_turn', usage: { input_tokens: 20, output_tokens: 5 } };
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(out));
  });
}).listen(AI_PORT);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(SRV_PORT), DATA_DIR: tmp, ANTHROPIC_URL: `http://127.0.0.1:${AI_PORT}/` }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {}; let who = '';
async function call(p, body) {
  const r = await fetch(`http://127.0.0.1:${SRV_PORT}` + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0];
  return { status: r.status, j: await r.json().catch(() => null) };
}
const as = async (u, pw) => { who = u; const r = await call('/api/login', { u, pw }); assert.equal(r.status, 200, u); };
const lastAiReq = () => bodies.filter((b) => b.tools).at(-1);
const sysOf = (b) => (typeof b.system === 'string' ? b.system : JSON.stringify(b.system));
const usage = () => fs.readFileSync(path.join(tmp, 'usage.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  who = 'dung'; await call('/api/setup', { code, u: 'dung', name: 'Dũng', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA', researchPerDay: 2 });
  let r = await call('/api/admin/users/bulk', { items: [
    { u: 'nv1', name: 'Nguyễn Văn Một', dept: 'Bán hàng', pw: 'banhang111', createIfMissing: true },
    { u: 'nv2', name: 'Trần Thị Hai', dept: 'Bán hàng', pw: 'banhang222', createIfMissing: true },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.j));

  await as('nv1', 'banhang111');
  r = await call('/api/me/usage');
  assert.equal(r.j.canResearch, true); assert.equal(r.j.researchCap, 2); assert.equal(r.j.researchLeft, 2);

  // câu thường: mô hình thường, 3 lượt tìm, chỉ gợi ý tích ô
  r = await call('/api/chat', { text: 'Điện máy Bình Minh ở đâu' });
  assert.equal(r.status, 200);
  let q = lastAiReq();
  assert.equal(q.model, 'claude-haiku-5-5');
  assert.equal(q.tools.find((t) => t.name === 'web_search').max_uses, 3);
  assert.doesNotMatch(sysOf(q), /CHẾ ĐỘ TÌM HIỂU SÂU/); assert.match(sysOf(q), /tích ô 🔎 Phân tích kỹ/);
  assert.equal(usage().filter((x) => x.research).length, 0);
  console.log('✓ câu hỏi thường không đổi: mô hình thường, tối đa 3 lượt tìm, chỉ gợi ý tích ô');

  // tích ô Tìm hiểu sâu
  r = await call('/api/chat', { text: 'Điện máy Bình Minh bán những gì, có mấy cửa hàng', research: true });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  q = lastAiReq();
  assert.equal(q.model, 'claude-sonnet-5-5', 'dùng mô hình kỹ');
  assert.equal(q.tools.find((t) => t.name === 'web_search').max_uses, 8);
  const sys = sysOf(q);
  assert.match(sys, /CHẾ ĐỘ TÌM HIỂU SÂU/); assert.match(sys, /tối đa 8 lượt/); assert.match(sys, /tối đa 6 trang/); assert.match(sys, /Mỗi câu hỏi đọc tối đa 6 link/);
  assert.match(sys, /KHÔNG dò đời tư của một người cụ thể/); assert.match(sys, /## Nguồn/);
  assert.doesNotMatch(sys, /tích ô 🔎 Phân tích kỹ \(dưới ô chat\)/);
  const cc = JSON.stringify(q.messages).split('"cache_control"').length - 1;
  assert.ok(cc >= 1 && cc <= 2, 'tối đa 2 điểm nhớ đệm trong tin nhắn: ' + cc);
  assert.match(r.j.message.text, /\*\*Tóm tắt\*\*/); assert.match(r.j.message.text, /## Nguồn/);
  assert.doesNotMatch(r.j.message.text, /\*\*Nguồn tra cứu:\*\*/, 'báo cáo đã có mục Nguồn thì không thêm dòng nguồn thứ hai');
  let row = usage().filter((x) => x.research).at(-1);
  assert.ok(row && row.u === 'nv1' && row.web === 3 && row.why === 'tìm hiểu sâu', JSON.stringify(row));
  assert.ok(row.vnd > 0);
  r = await call('/api/me/usage'); assert.equal(r.j.researchLeft, 1);
  console.log('✓ tích ô 🔎: mô hình kỹ, 8 lượt tìm, 6 trang, dặn chỉ tìm doanh nghiệp/sản phẩm, không dò đời tư; báo cáo có Nguồn; ghi sổ chi phí');

  // gõ "Tìm hiểu sâu …" cũng bật
  r = await call('/api/chat', { text: 'Tìm hiểu sâu về hãng tủ đông Sanaky' });
  assert.equal(r.status, 200); assert.match(sysOf(lastAiReq()), /CHẾ ĐỘ TÌM HIỂU SÂU/);
  r = await call('/api/me/usage'); assert.equal(r.j.researchLeft, 0);
  // hết lượt trong ngày → báo rõ, hỏi thường vẫn được
  const n0 = bodies.length;
  r = await call('/api/chat', { text: 'so sánh 3 đối thủ', research: true });
  assert.equal(r.status, 429); assert.match(r.j.error, /đã dùng hết 2 lần Tìm hiểu sâu/);
  assert.equal(bodies.length, n0, 'không gọi AI khi đã hết lượt');
  r = await call('/api/chat', { text: 'so sánh 3 đối thủ' }); assert.equal(r.status, 200);
  console.log('✓ câu bắt đầu "Tìm hiểu sâu" cũng bật; hết lượt trong ngày thì chặn trước khi tốn tiền, hỏi thường vẫn được');

  // người khác có lượt riêng; hạn mức còn ít thì chặn
  await as('dung', 'matkhau123');
  r = await call('/api/admin/users', { u: 'nv2', dailyVnd: 5000 }); assert.equal(r.status, 200, JSON.stringify(r.j));
  await as('nv2', 'banhang222');
  r = await call('/api/me/usage'); assert.equal(r.j.researchLeft, 2);
  r = await call('/api/chat', { text: 'đối thủ ở Hải Phòng', research: true });
  assert.equal(r.status, 429); assert.match(r.j.error, /không đủ cho một lần Tìm hiểu sâu/);
  console.log('✓ mỗi người có lượt riêng; hạn mức còn ít thì chặn Tìm hiểu sâu');

  // 0.25.0: một ô "🔎 Phân tích kỹ" gộp Phân tích kỹ + Tìm hiểu sâu
  r = await call('/api/me/usage'); assert.equal(r.j.canKy, true, 'nhân viên thường thấy ô khi Tìm hiểu sâu đang bật');
  await as('dung', 'matkhau123');
  const resRows = (u) => usage().filter((x) => x.research && x.u === u).length;
  r = await call('/api/chat', { text: 'Phân tích doanh thu 3 tháng qua theo bảng đã gửi', ky: true });
  assert.equal(r.status, 200, JSON.stringify(r.j)); q = lastAiReq();
  assert.equal(q.model, 'claude-sonnet-5-5', 'người được dùng mô hình mạnh: luôn mô hình kỹ');
  assert.match(sysOf(q), /CHẾ ĐỘ PHÂN TÍCH KỸ/); assert.match(sysOf(q), /KHÔNG tra mạng/); assert.doesNotMatch(sysOf(q), /CHẾ ĐỘ TÌM HIỂU SÂU/);
  assert.equal(q.tools.find((t) => t.name === 'web_search').max_uses, 8);
  assert.equal(resRows('dung'), 0, 'không tra mạng thì không tính lượt');
  r = await call('/api/me/usage'); assert.equal(r.j.researchLeft, 2);
  r = await call('/api/chat', { text: 'Điện máy Bình Minh có mấy cửa hàng', ky: true });
  assert.equal(r.status, 200); assert.match(r.j.message.text, /## Nguồn/);
  row = usage().filter((x) => x.research && x.u === 'dung').at(-1);
  assert.ok(row && row.why === 'phân tích kỹ' && row.web === 3, JSON.stringify(row));
  r = await call('/api/me/usage'); assert.equal(r.j.researchLeft, 1);
  await call('/api/chat', { text: 'Điện máy Bình Minh bán tủ gì', ky: true });
  r = await call('/api/me/usage'); assert.equal(r.j.researchLeft, 0);
  r = await call('/api/chat', { text: 'Phân tích tiếp giúp anh', ky: true });
  assert.equal(r.status, 200, 'hết lượt tra mạng vẫn phân tích kỹ được'); q = lastAiReq();
  assert.equal(q.model, 'claude-sonnet-5-5'); assert.doesNotMatch(sysOf(q), /CHẾ ĐỘ PHÂN TÍCH KỸ|CHẾ ĐỘ TÌM HIỂU SÂU/);
  await as('nv1', 'banhang111');
  const n1 = bodies.length;
  r = await call('/api/chat', { text: 'phân tích đối thủ', ky: true });
  assert.equal(r.status, 429); assert.match(r.j.error, /Phân tích kỹ/); assert.equal(bodies.length, n1, 'nhân viên thường hết lượt thì chặn trước khi tốn tiền');
  console.log('✓ một ô Phân tích kỹ: không tra mạng thì không tính lượt (người được mô hình mạnh), có tra thì tính; hết lượt vẫn phân tích bằng mô hình mạnh; nhân viên thường hết lượt thì chặn');

  // quản trị chọn mô hình thường, đổi số lượt; tắt hẳn
  await as('dung', 'matkhau123');
  r = await call('/api/admin/settings', { researchModel: 'fast', researchSearches: 5, researchLinks: 3, researchPerDay: 99 }); assert.equal(r.status, 200);
  r = await call('/api/admin/settings'); assert.equal(r.j.researchModel, 'fast'); assert.equal(r.j.researchSearches, 5); assert.equal(r.j.researchPerDay, 2, 'số lần/ngày ngoài 0–50 bị bỏ qua');
  await call('/api/admin/settings', { researchPerDay: 5 }); // dung đã dùng 2 lượt ở phần Phân tích kỹ
  r = await call('/api/chat', { text: 'tìm hiểu sâu thị trường tủ mát', research: true });
  assert.equal(r.status, 200); q = lastAiReq();
  assert.equal(q.model, 'claude-haiku-5-5'); assert.equal(q.tools.find((t) => t.name === 'web_search').max_uses, 5); assert.match(sysOf(q), /tối đa 3 trang/);
  await call('/api/admin/settings', { research: 'off' });
  r = await call('/api/me/usage'); assert.equal(r.j.canResearch, false);
  r = await call('/api/chat', { text: 'Tìm hiểu sâu về Sanaky', research: true });
  assert.equal(r.status, 200); assert.doesNotMatch(sysOf(lastAiReq()), /CHẾ ĐỘ TÌM HIỂU SÂU|TÌM HIỂU SÂU:/);
  await call('/api/admin/settings', { research: 'on', webSearch: 'off' });
  assert.equal((await call('/api/me/usage')).j.canResearch, false, 'tắt tra mạng thì cũng tắt tìm hiểu sâu');
  await call('/api/admin/settings', { webSearch: 'on', researchPerDay: 0 });
  assert.equal((await call('/api/me/usage')).j.canResearch, false, '0 lần/ngày = tắt');
  console.log('✓ quản trị chọn mô hình thường/kỹ, số lượt tìm, số trang; tắt hẳn được');
  console.log('TẤT CẢ ĐẠT (tìm hiểu sâu)');
} finally {
  srv.kill(); fake.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
