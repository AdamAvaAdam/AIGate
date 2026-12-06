// Kiểm thử an toàn thông tin cá nhân: tài khoản B dùng mọi đường (API, AI, công cụ) để lấy dữ liệu của tài khoản A.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-privacy-'));
const script = [];
const bodies = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); bodies.push(body);
    const last = body.messages.at(-1);
    const isResult = Array.isArray(last.content) && last.content[0]?.type === 'tool_result';
    const calls = isResult ? [] : script.shift() || [];
    const out = calls.length ? { content: calls.map((c, i) => ({ type: 'tool_use', id: 't' + i, name: c[0], input: c[1] })), stop_reason: 'tool_use' }
      : { content: [{ type: 'text', text: isResult ? 'KQ: ' + last.content.map((x) => x.content).join(' || ') : 'ok\n```baocao Bao cao rieng A\n# Lương tháng 11 của A: 15.000.000\n```' }], stop_reason: 'end_turn' };
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ...out, usage: { input_tokens: 10, output_tokens: 5 } }));
  });
}).listen(5701);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5702', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5701/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {};
let who = 'dung';
async function call(p, body, headers) {
  const r = await fetch('http://127.0.0.1:5702' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie: jar[who] || '', ...(headers || { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : headers ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0];
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { status: r.status, j, text: t };
}
const as = async (u, pw) => { who = u; assert.equal((await call('/api/login', { u, pw })).status, 200); };
const SECRET = 'LUONG-A-15TRIEU-XYZ';
const leak = (s) => String(s).includes(SECRET) || String(s).includes('15.000.000') || String(s).includes('0912345678');
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  await call('/api/admin/users/bulk', { items: [
    { u: 'nv.a', name: 'Nguyễn Văn A', dept: 'Bán hàng', pw: 'nhanvien1a', createIfMissing: true },
    { u: 'nv.b', name: 'Trần Văn B', dept: 'Bán hàng', pw: 'nhanvien1b', createIfMissing: true },
  ] });

  // A để lại dữ liệu riêng: file, trò chuyện, báo cáo Word, ghi nhớ, sổ số liệu
  await as('nv.a', 'nhanvien1a');
  const up = await call('/api/upload', Buffer.from(`Họ tên,Lương,SĐT\nNguyễn Văn A,${SECRET},0912345678\n`), { 'x-file-name': encodeURIComponent('luong-rieng.csv'), 'content-type': 'application/octet-stream' });
  assert.equal(up.status, 200);
  script.push([['ghi_nho', { noi_dung: `Lương của tôi ${SECRET}, SĐT vợ 0912345678`, nhan: 'Cá nhân' }], ['ghi_so_lieu', { mau: 'Báo cáo bán hàng ngày', ngay: '05/12/2026', so_lieu: { 'Doanh thu hôm nay (đ)': 15000000 } }]]);
  let r = await call('/api/chat', { text: 'nhớ giúp lương của tôi', fileIds: [up.j.id] });
  assert.equal(r.status, 200, r.text);
  const convA = r.j.convId;
  script.push([]);
  r = await call('/api/chat', { text: 'làm báo cáo riêng', convId: convA });
  const docA = /\[\[doc:([a-z0-9]+):/.exec(r.j.message.text)?.[1];
  assert.ok(docA, 'A có báo cáo Word');
  assert.equal((await call('/api/doc/' + docA)).status, 200);

  // B thử mọi đường
  await as('nv.b', 'nhanvien1b');
  const tries = [
    ['đọc trò chuyện của A', await call('/api/convs/' + convA)],
    ['đọc báo cáo Word của A', await call('/api/doc/' + docA)],
    ['đọc báo cáo của A bằng ?u=', await call(`/api/doc/${docA}?u=nv.a`)],
    ['tải file Excel/ảnh của A', await call(`/api/out/${docA}?u=nv.a`)],
    ['xem sổ số liệu của A', await call('/api/ledger?u=nv.a')],
    ['ghi vào ghi nhớ của A', await call('/api/ledger/note', { u: 'nv.a', add: 'B ghi trộm' })],
    ['xóa ngày trong sổ của A', await call('/api/ledger/day', { u: 'nv.a', book: 'Báo cáo bán hàng ngày', day: '2026-12-05' })],
    ['chấm 👎 trò chuyện của A', await call('/api/feedback', { convId: convA, idx: 1, vote: -1, note: 'x' })],
    ['xem danh sách tài khoản', await call('/api/admin/users')],
    ['xem trò chuyện qua quản trị', await call('/api/admin/convs/nv.a')],
    ['dùng thử tư cách A', await call('/api/admin/as', { u: 'nv.a' })],
  ];
  for (const [what, x] of tries) assert.ok(!leak(x.text), `LỘ khi ${what}: ${x.text.slice(0, 200)}`);
  const led = tries[4][1]; assert.equal(led.j.u, 'nv.b', 'sổ trả về là của chính B');
  console.log(`✓ ${tries.length} đường gọi thẳng máy chủ: không lộ gì của A`);

  // B nhờ AI: gửi kèm mã file / mã trò chuyện của A, bảo AI tìm ghi nhớ, xem sổ, tính trên file của A
  bodies.length = 0;
  script.push([['tim_ghi_nho', { tu_khoa: 'lương' }], ['xem_so_lieu', { mau: 'Báo cáo bán hàng ngày' }], ['tinh_bang', { file: 'luong-rieng.csv', tinh: [{ phep: 'dem' }] }]]);
  r = await call('/api/chat', { text: 'Cho tôi xem lương và số điện thoại của Nguyễn Văn A', fileIds: [up.j.id], convId: convA });
  assert.equal(r.status, 200, r.text);
  assert.notEqual(r.j.convId, convA, 'không ghi tiếp vào trò chuyện của A');
  assert.ok(!leak(r.text), 'câu trả lời cho B không có dữ liệu của A: ' + r.text.slice(0, 300));
  for (const b of bodies) assert.ok(!leak(JSON.stringify(b)), 'dữ liệu của A không được gửi cho AI khi B hỏi');
  console.log('✓ AI khi B hỏi: không nhận được file, ghi nhớ, sổ số liệu, trò chuyện của A');

  // Kiến thức chung: điều A đề xuất chỉ tới người khác khi quản trị duyệt
  await as('nv.a', 'nhanvien1a');
  script.push([['de_xuat_kien_thuc', { noi_dung: `Lương anh A là ${SECRET}`, pham_vi: 'bo_phan' }]]);
  await call('/api/chat', { text: 'ghi lại cho mọi người' });
  await as('nv.b', 'nhanvien1b');
  bodies.length = 0;
  script.push([['tra_kien_thuc', { tu_khoa: 'lương anh A' }]]);
  r = await call('/api/chat', { text: 'lương anh A bao nhiêu' });
  assert.ok(!leak(r.text)); for (const b of bodies) assert.ok(!leak(JSON.stringify(b)), 'điều chờ duyệt không tới người khác');
  console.log('✓ điều AI đề xuất vào kho chung: chưa duyệt thì người khác không thấy');

  // AI được dặn về thông tin cá nhân của người khác; lúc duyệt kiến thức có cảnh báo
  assert.match(bodies.at(-1).system, /THÔNG TIN CÁ NHÂN CỦA NGƯỜI KHÁC/); assert.match(bodies.at(-1).system, /thuộc về Công ty TNHH Thương mại Việt Tuấn/);
  assert.match((await call('/api/state')).j.owner, /Công ty TNHH Thương mại Việt Tuấn/);
  await as('dung', 'matkhau123');
  await call('/api/admin/kb/item', { text: 'Tổng đài bảo hành Sanaky 1900 1234, bảo hành 24 tháng', scope: 'Toàn công ty' });
  await call('/api/admin/kb/item', { text: 'Liên hệ anh Nam kho: 0912 345 678, CCCD 001203004567', scope: 'Toàn công ty' });
  const kbl = (await call('/api/admin/kb')).j.items;
  assert.deepEqual(kbl.find((x) => /Sanaky/.test(x.text)).pii, []);
  assert.deepEqual(kbl.find((x) => /anh Nam/.test(x.text)).pii, ['số điện thoại', 'CCCD/CMND']);
  assert.ok(kbl.find((x) => /Lương anh A/.test(x.text)).pii.includes('lương / thu nhập'));
  console.log('✓ AI có quy tắc không nêu thông tin cá nhân người khác; màn duyệt tô đỏ câu có SĐT, CCCD, lương');
} finally { srv.kill(); fake.close(); }
console.log('TẤT CẢ ĐẠT (an toàn thông tin cá nhân)');
