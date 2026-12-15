// Kiểm thử chọn mô hình theo độ khó (0.17.0): Haiku mặc định, câu khó tự lên Sonnet, câu rất khó lên Opus khi bật.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { quickRoute, parseTier, hardHits, isPleasantry, modelForTier, tierOfModel } from '../lib/route.mjs';

// 1. Dấu hiệu nhanh (không gọi AI)
assert.equal(quickRoute('chào em').tier, 1);
assert.ok(isPleasantry('Cảm ơn em nhé'));
assert.ok(isPleasantry('ok'));
assert.equal(quickRoute('Tồn RT38 còn bao nhiêu?', { files: [{ name: 'ton.xlsx' }] }).tier, 1);
assert.equal(quickRoute('Phân tích doanh thu quý này, so sánh với quý trước và đề xuất kế hoạch quý tới').tier, 2);
assert.deepEqual(hardHits('Phân tích doanh thu').sort(), ['doanh thu', 'phan tich']);
assert.equal(quickRoute('xem giúp', { files: [{ name: 'a' }, { name: 'b' }, { name: 'c' }] }).tier, 2);
assert.equal(quickRoute('x'.repeat(3000)).tier, 2);
assert.equal(quickRoute('Phân tích doanh thu, so sánh, đề xuất kế hoạch', { auto: false }).tier, 1);
assert.equal(quickRoute('Phân tích doanh thu, so sánh, đề xuất kế hoạch', { guard: 'hết ngân sách' }).tier, 1);
assert.equal(quickRoute('chào', { manualDeep: true }).tier, 2);
assert.equal(quickRoute('vẽ poster tủ đông', { wantImage: true }).tier, 1);
assert.equal(quickRoute('thêm một đoạn chúc Tết nữa', { prevTier: 2 }).tier, 2);
assert.equal(quickRoute('cảm ơn em', { prevTier: 2 }).tier, 1);
assert.equal(quickRoute('Soạn giúp anh thông báo lịch giao hàng cuối năm gửi khách, giọng lịch sự'), null); // chưa rõ → hỏi nhanh
assert.equal(quickRoute('Mã RT38 với RT35 khác nhau ở điểm gì?').tier, 1);
assert.equal(parseTier('2'), 2);
assert.equal(parseTier(' 3.'), 3);
assert.equal(parseTier('không biết'), 1);
const S = { modelFast: 'h', modelDeep: 's', modelMax: '' };
assert.equal(modelForTier(3, S), 's');
assert.equal(modelForTier(3, { ...S, modelMax: 'o' }), 'o');
assert.equal(tierOfModel('s', S), 2);
console.log('✓ dấu hiệu nhanh');

// 2. Chạy cổng với AI giả
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-route-'));
const reqs = [];
let classifyReply = '2';
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b);
    const isRoute = typeof body.system === 'string' && body.system.startsWith('Bạn phân loại độ khó');
    reqs.push({ body, isRoute });
    res.writeHead(200, { 'content-type': 'application/json' });
    if (isRoute) return res.end(JSON.stringify({ content: [{ type: 'text', text: classifyReply }], stop_reason: 'end_turn', usage: { input_tokens: 400, output_tokens: 1 } }));
    res.end(JSON.stringify({ content: [{ type: 'text', text: 'Dạ, em trả lời.' }], stop_reason: 'end_turn', usage: { input_tokens: 15000, output_tokens: 1500 } }));
  });
}).listen(5319);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), env: { ...process.env, PORT: '5318', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5319/v1/messages' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const B = 'http://127.0.0.1:5318';
let cookie = '';
async function call(p, body) {
  const r = await fetch(B + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, 'content-type': 'application/json' }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json().catch(() => ({})) };
}
const ask = async (text, extra = {}) => {
  const n = reqs.length;
  const r = await call('/api/chat', { text, ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const mine = reqs.slice(n);
  return { r, routed: mine.some((x) => x.isRoute), model: mine.filter((x) => !x.isRoute).at(-1)?.body.model, mine };
};
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  assert.equal((await call('/api/setup', { code, u: 'dung', name: 'Dũng', pw: 'matkhau123' })).status, 200);
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA', monthlyVnd: 0 });
  let s = (await call('/api/admin/settings')).j;
  assert.equal(s.autoRoute, 'on');
  assert.equal(s.modelMax, '');
  assert.ok(s.prices['claude-opus-5-5']);

  let x = await ask('chào em');
  assert.equal(x.model, 'claude-haiku-5-5'); assert.equal(x.routed, false);
  x = await ask('Phân tích doanh thu quý này, so sánh với quý trước và đề xuất kế hoạch quý tới');
  assert.equal(x.model, 'claude-sonnet-5-5'); assert.equal(x.routed, false);
  assert.equal(x.mine.at(-1).body.max_tokens, 64000);
  assert.equal(x.r.j.message.route.tier, 2);
  assert.equal(x.r.j.message.route.auto, true);
  console.log('✓ câu dễ dùng Haiku, câu khó rõ ràng lên Sonnet ngay');

  classifyReply = '2';
  x = await ask('Soạn giúp anh thông báo lịch giao hàng cuối năm gửi khách, giọng lịch sự');
  assert.equal(x.routed, true); assert.equal(x.model, 'claude-sonnet-5-5');
  const rq = x.mine.find((y) => y.isRoute).body;
  assert.equal(rq.model, 'claude-haiku-5-5');
  assert.deepEqual(rq.thinking, { type: 'disabled' });
  const conv = x.r.j.convId;
  x = await ask('thêm một câu chúc Tết ở cuối', { convId: conv });
  assert.equal(x.routed, false); assert.equal(x.model, 'claude-sonnet-5-5');
  x = await ask('cảm ơn em', { convId: conv });
  assert.equal(x.model, 'claude-haiku-5-5');
  classifyReply = '1';
  x = await ask('Em tóm tắt giúp anh thông báo này thành 5 ý chính để gửi nhóm bán hàng sáng mai nhé');
  assert.equal(x.routed, true); assert.equal(x.model, 'claude-haiku-5-5');
  console.log('✓ câu chưa rõ: Haiku chấm nhanh rồi chọn; hỏi tiếp giữ mô hình');

  classifyReply = '3';
  x = await ask('Soạn giúp anh thông báo lịch giao hàng cuối năm gửi khách, giọng lịch sự');
  assert.equal(x.model, 'claude-sonnet-5-5'); // chưa bật Opus → dùng mô hình kỹ
  await call('/api/admin/settings', { modelMax: 'claude-opus-5-5' });
  x = await ask('Soạn giúp anh thông báo lịch giao hàng cuối năm gửi khách, giọng lịch sự');
  assert.equal(x.model, 'claude-opus-5-5');
  assert.equal(x.r.j.message.route.tier, 3);
  await call('/api/admin/settings', { modelMax: '' });
  assert.equal((await call('/api/admin/settings')).j.modelMax, '');
  console.log('✓ câu rất khó lên Opus chỉ khi quản trị bật');

  await call('/api/admin/settings', { autoRoute: 'off' });
  x = await ask('Phân tích doanh thu quý này, so sánh với quý trước và đề xuất kế hoạch quý tới');
  assert.equal(x.model, 'claude-haiku-5-5');
  x = await ask('chào', { deep: true }); // quản trị vẫn bấm tay được
  assert.equal(x.model, 'claude-sonnet-5-5'); assert.equal(x.r.j.message.route.auto, false);
  await call('/api/admin/settings', { autoRoute: 'on' });
  console.log('✓ tắt tự chọn; nút Phân tích kỹ vẫn chạy');

  // Nhân viên thường: không bấm tay được nhưng vẫn được tự lên mô hình kỹ
  assert.equal((await call('/api/admin/users', { u: 'lan', name: 'Lan', pw: 'matkhau123', role: 'user' })).status, 200);
  const ownerCookie = cookie; cookie = '';
  await call('/api/login', { u: 'lan', pw: 'matkhau123' });
  x = await ask('chào', { deep: true });
  assert.equal(x.model, 'claude-haiku-5-5');
  assert.equal(x.r.j.message.vnd, undefined);
  x = await ask('Phân tích doanh thu quý này, so sánh với quý trước và đề xuất kế hoạch quý tới');
  assert.equal(x.model, 'claude-sonnet-5-5');
  cookie = ownerCookie;
  console.log('✓ nhân viên thường cũng được tự lên mô hình kỹ');

  // Ngân sách tháng trên 90%: giữ mô hình thường
  let u = (await call('/api/admin/usage')).j;
  assert.ok(u.byModel.some((m) => m.model === 'claude-sonnet-5-5'));
  assert.ok(u.byModel.some((m) => m.model === 'Chấm độ khó'));
  const lan = u.byUser.find((r) => r.u === 'lan');
  assert.equal(lan.monthAsks, 2); assert.equal(lan.monthDeep, 1);
  await call('/api/admin/settings', { monthlyVnd: Math.ceil(u.monthTotal / 0.95) });
  x = await ask('Phân tích doanh thu quý này, so sánh với quý trước và đề xuất kế hoạch quý tới');
  assert.equal(x.model, 'claude-haiku-5-5');
  const lines = fs.readFileSync(path.join(tmp, 'usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.match(lines.at(-1).why, /ngân sách/);
  assert.equal(lines.at(-1).tier, 1);
  assert.ok(lines.some((l) => l.kind === 'route' && l.vnd >= 0));
  console.log('✓ ngân sách gần hết thì giữ mô hình thường; sổ chi phí ghi mô hình và lý do');
  console.log('route: tất cả đạt');
} finally {
  srv.kill(); fake.close();
}
