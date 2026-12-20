// 0.36.0: chỉ câu hỏi về hàng hóa mới kèm cả danh mục sản phẩm; câu hành chính, quy trình, hỏi vu vơ chỉ kèm vài đoạn liên quan.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { goodsVocab, goodsQuestion } from '../lib/topic.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const CAT = `# Danh mục sản phẩm: hướng dẫn dùng
Danh mục không có giá và tồn kho.

# Tủ đông Việt Tuấn: danh mục và thông số

## Tủ đông Sanaky 2 cánh VH-4099A4K (mã VH-4099A4K)
Tủ đông Sanaky 2 cánh, mã hàng VH-4099A4K; thông số: Dung tích 400 lít, dàn đồng.

## Tủ đông Sanaky 1 cánh VH-2899A1 (mã VH-2899A1)
Tủ đông Sanaky 1 cánh; thông số: Dung tích 280 lít.

# Tủ mát Việt Tuấn: danh mục và thông số

## Máy giặt Toshiba TW-T21B120UWV(MG) (mã TOSMGTWT21B120UWV(MG))
Lồng ngang, 10.5 kg.

## Tủ mát Alaska LC-633H (mã LC-633H)
Dung tích 300 lít.

## Tủ mát Alaska LC-833C (mã LC-833C)
Dung tích 400 lít.

# Điều hòa Việt Tuấn: danh mục và thông số

## Dàn lạnh điều hòa Daikin FTKF25ZVMV/RKF25ZVMV (mã DAIKDLFTKF25ZVMV)
Công suất 1 HP, inverter.`;
const KT = `# 4. Lãnh đạo Việt Tuấn
Giám đốc công ty là ông Nguyễn Văn Tuấn (Bác Tuấn), người điều hành cao nhất. Phó giám đốc phụ trách kinh doanh.

# 12. Quy trình đơn hàng
Lên đơn trên Bravo, trưởng phòng duyệt, kế toán báo có rồi kho xuất hàng.`;

// 1) Phân loại bằng luật chữ
{
  const v = goodsVocab([CAT]);
  assert.ok(v.codes.has('VH4099A4K') && v.codes.has('LC633H'));
  assert.ok(v.brands.has('sanaky') && v.brands.has('alaska'));
  const no = ['Ai là người to nhất công ty', 'giám đốc công ty là ai', 'số điện thoại thủ kho', 'quy trình lên đơn Bravo thế nào', 'chào em', 'nghỉ phép thì báo ai',
    'hẹn khách lúc 14h30 nhắc anh', 'gửi báo cáo ngày 20/12', 'viết bài đăng facebook chúc mừng năm mới', 'so sánh doanh thu tháng 11 và 12', 'công ty điện máy Việt Tuấn thành lập năm nào', 'chi 20k tiền xăng'];
  const yes = ['tủ đông sanaky 2 cánh dung tích bao nhiêu', 'điều hòa daikin 1hp loại nào tiết kiệm điện', 'mã VH-4099A4K', 'vh4099a4k còn không', 'FTKF25ZVMV với FTKB25ZVMV khác gì',
    'máy giặt 9kg cửa trước', 'tủ mát 300 lít', 'giá Toshiba inverter 1.5HP', '12000 BTU lắp phòng bao nhiêu m2', 'tư vấn khách mua tivi', 'Alaska có loại nào', 't21b120 còn mấy cái'];
  for (const q of no) assert.equal(goodsQuestion(q, v).goods, false, q);
  for (const q of yes) assert.equal(goodsQuestion(q, v).goods, true, q);
  console.log('✓ phân loại: câu hành chính / vu vơ không kèm, câu hàng hóa (mã, model, loại hàng, hãng, đơn vị) có kèm');
}

// 2) Qua cổng với AI giả
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v036-'));
const bodies = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); bodies.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    const cat = Array.isArray(body.system);
    res.end(JSON.stringify({ content: [{ type: 'text', text: 'Dạ em trả lời.' }], stop_reason: 'end_turn',
      usage: { input_tokens: 100, output_tokens: 10, cache_creation_input_tokens: cat ? 70000 : 0, cache_read_input_tokens: 0, cache_creation: { ephemeral_1h_input_tokens: cat ? 70000 : 0, ephemeral_5m_input_tokens: 0 } } }));
  });
}).listen(5717);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5716', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5717/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, raw, tok) {
  const r = await fetch('http://127.0.0.1:5716' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', ...(tok ? { authorization: 'Bearer ' + tok } : { cookie }), ...(raw || { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && !tok) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
const usage = () => fs.readFileSync(path.join(tmp, 'usage.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const lastRef = (b) => (b.messages.at(-1).content.at(-1).text || '');
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA', autoRoute: 'off' });
  await call('/api/admin/users/bulk', { items: [{ u: 'bh1', name: 'Trần Văn Nam', dept: 'Bán hàng', createIfMissing: true }] });
  const bh = (await call('/api/admin/as', { u: 'bh1' })).j.token;
  for (const [name, text] of [['Danh mục.md', CAT], ['Bộ kiến thức.md', KT]]) {
    const r = await call('/api/admin/kb/doc', Buffer.from(text), { 'x-file-name': encodeURIComponent(name), 'x-scope': encodeURIComponent('Toàn công ty'), 'content-type': 'application/octet-stream' });
    assert.equal(r.status, 200, JSON.stringify(r.j));
  }
  // câu hành chính: không kèm danh mục, chỉ đoạn kiến thức liên quan + lời nhắc tra_kien_thuc
  let r = await call('/api/chat', { text: 'Ai là người to nhất công ty' }, undefined, bh);
  let b = bodies.at(-1);
  assert.equal(typeof b.system, 'string', 'không có khối danh mục');
  assert.doesNotMatch(JSON.stringify(b), /VH-4099A4K/);
  assert.match(lastRef(b), /Giám đốc công ty là ông Nguyễn Văn Tuấn/);
  assert.match(lastRef(b), /không kèm cả danh mục sản phẩm[\s\S]*tra_kien_thuc/);
  assert.equal(usage().at(-1).cat, undefined); assert.equal(usage().at(-1).catWhy, 'khac');
  const adminVnd = usage().at(-1).vnd;
  console.log('✓ câu hành chính: không kèm danh mục, vẫn có đoạn kiến thức liên quan');
  // câu hàng hóa: kèm cả danh mục (bộ nhớ đệm 1 giờ)
  r = await call('/api/chat', { text: 'tủ đông sanaky 2 cánh dung tích bao nhiêu' }, undefined, bh);
  const conv = r.j.convId;
  const a = bodies.at(-1);
  assert.ok(Array.isArray(a.system)); assert.match(a.system[0].text, /VH-4099A4K[\s\S]*400 lít/);
  assert.deepEqual(a.system[0].cache_control, { type: 'ephemeral', ttl: '1h' });
  assert.equal(usage().at(-1).cat, 1); assert.equal(usage().at(-1).catWhy, 'chu:tu dong');
  assert.ok(usage().at(-1).vnd > adminVnd * 20, 'câu kèm danh mục tốn hơn hẳn');
  // câu sau cùng cuộc, dù là câu hành chính, vẫn kèm để giữ bộ nhớ đệm và câu nối tiếp
  await call('/api/chat', { convId: conv, text: 'giám đốc là ai' }, undefined, bh);
  b = bodies.at(-1);
  assert.deepEqual(b.system, a.system, 'lời dặn giống hệt → đọc lại từ bộ nhớ đệm');
  assert.equal(usage().at(-1).catWhy, 'noi_tiep');
  console.log('✓ câu hàng hóa kèm danh mục; câu sau cùng cuộc giữ danh mục trong bộ nhớ đệm');
  // cuộc mới: mã hàng → kèm; nhắc việc → không kèm
  await call('/api/chat', { text: 'LC-633H dung tích bao nhiêu' }, undefined, bh);
  assert.ok(Array.isArray(bodies.at(-1).system)); assert.equal(usage().at(-1).catWhy, 'ma:LC633H');
  await call('/api/chat', { text: 'nhắc anh gọi khách lúc 14h30 chiều nay' }, undefined, bh);
  assert.equal(typeof bodies.at(-1).system, 'string');
  // chọn "mọi câu" thì như 0.28.0
  assert.equal((await call('/api/admin/settings', { catalogWhen: 'luon' })).status, 200);
  await call('/api/chat', { text: 'Ai là người to nhất công ty' }, undefined, bh);
  assert.ok(Array.isArray(bodies.at(-1).system)); assert.equal(usage().at(-1).catWhy, undefined);
  assert.equal((await call('/api/admin/settings', { catalogWhen: 'hang' })).status, 200);
  assert.equal((await call('/api/admin/settings')).j.settings?.catalogWhen ?? 'hang', 'hang');
  console.log('✓ cuộc mới phân loại lại; cài đặt "mọi câu" trả về như 0.28.0');
  console.log('\nOK 0.36.0');
} finally { srv.kill(); fake.close(); }
