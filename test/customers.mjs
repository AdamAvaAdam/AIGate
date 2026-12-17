// Sổ tay khách hàng: AI ghi/tra sổ của chính người hỏi, thẻ khách được nhắc tự đưa vào lời dặn,
// người khác không xem/sửa được, quản trị xem chỉ đọc và chuyển sổ (kể cả của tài khoản đã xóa), khách trùng tên thì gộp.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { Customers } from '../lib/customers.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-cust-'));

// --- thư viện ---
{
  const c = new Customers(path.join(tmp, 'lib'));
  const a = c.upsert('x', { name: 'Điện máy Bình Minh', fields: { khu_vuc: 'Diễn Châu' }, log: 'báo giá tủ đông' });
  assert.equal(a.created, true);
  const b = c.upsert('x', { name: 'Bình Minh', fields: { thanh_toan: 'cuối tháng' } });
  assert.equal(b.created, false, '"Bình Minh" khớp "Điện máy Bình Minh"');
  assert.equal(c.count('x'), 1);
  assert.equal(c.search('x', 'binh minh')[0].thanh_toan, 'cuối tháng');
  assert.equal(c.search('x', 'Diễn Châu')[0].name, 'Điện máy Bình Minh');
  assert.equal(c.search('x', 'Hòa Phát').length, 0);
  assert.equal(c.mentioned('x', 'khách bình minh lần trước lấy gì vậy').length, 1);
  assert.equal(c.mentioned('x', 'hôm nay trời đẹp').length, 0);
  c.upsert('x', { id: a.customer.id, fields: { khu_vuc: '' } });
  assert.equal(c.load('x').list[0].khu_vuc, undefined, 'chuỗi rỗng xóa mục');
  assert.throws(() => c.upsert('x', { name: '' }), /Thiếu tên/);
  assert.throws(() => c.file('../etc'), /không hợp lệ/);
  console.log('✓ thư viện: thêm, gộp theo tên, tìm, nhận khách trong câu');
}

const bodies = [];
const script = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (x) => (b += x)); req.on('end', () => {
    const body = JSON.parse(b); bodies.push(body);
    const last = body.messages.at(-1);
    const isResult = Array.isArray(last.content) && last.content[0]?.type === 'tool_result';
    const calls = isResult ? [] : script.shift() || [];
    const out = calls.length ? { content: calls.map((c, i) => ({ type: 'tool_use', id: 't' + i, name: c[0], input: c[1] })), stop_reason: 'tool_use' }
      : { content: [{ type: 'text', text: isResult ? 'KQ: ' + last.content.map((x) => x.content).join(' || ') : 'Dạ' }], stop_reason: 'end_turn' };
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ...out, usage: { input_tokens: 10, output_tokens: 5 } }));
  });
}).listen(5721);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5722', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5721/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {}; let who = '';
const call = async (p, b) => { const r = await fetch('http://127.0.0.1:5722' + p, { method: b ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '' }, body: b && JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0]; const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, j, text: t }; };
const as = async (u, pw) => { who = u; assert.equal((await call('/api/login', { u, pw })).status, 200); };
const sys = (body) => (Array.isArray(body.system) ? body.system.map((x) => x.text).join('\n') : String(body.system));
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA', autoRoute: 'off' });
  await call('/api/admin/users/bulk', { items: [
    { u: 'qt.phu', name: 'QT phụ', pw: 'matkhau123', createIfMissing: true },
    { u: 'nv.a', name: 'Nguyễn Văn A', dept: 'Bán hàng', pw: 'nhanvien1a', createIfMissing: true },
    { u: 'nv.b', name: 'Trần Văn B', dept: 'Bán hàng', pw: 'nhanvien1b', createIfMissing: true },
    { u: 'nv.c', name: 'Lê Văn C', dept: 'Bán hàng', pw: 'nhanvien1c', createIfMissing: true },
  ] });
  await call('/api/admin/users', { u: 'qt.phu', role: 'admin' });

  // A kể với AI → AI ghi vào sổ của A
  await as('nv.a', 'nhanvien1a');
  script.push([['ghi_khach', { ten_khach: 'Điện máy Bình Minh', khu_vuc: 'Diễn Châu, Nghệ An', hay_lay: 'tủ đông 2 cánh', gia_cu: 'RF608WI 7.950.000 (báo 12/12)', ghi_chu_moi: 'hẹn thứ Sáu chốt 5 tủ' }]]);
  let r = await call('/api/chat', { text: 'Khách Điện máy Bình Minh ở Diễn Châu hay lấy tủ đông 2 cánh, em báo RF608WI 7.950.000, hẹn thứ Sáu chốt 5 tủ' });
  assert.equal(r.status, 200, r.text);
  assert.match(r.j.message.text, /da_ghi/);
  const toolNames = bodies.at(-1).tools.map((t) => t.name);
  assert.ok(toolNames.includes('tra_khach') && toolNames.includes('ghi_khach'));
  assert.ok(!/khách Bình Minh hay lấy/.test(JSON.stringify(bodies.at(-1).tools.find((t) => t.name === 'ghi_nho'))), 'ghi_nho không còn ví dụ về khách');
  assert.match(sys(bodies.at(-1)), /SỔ TAY KHÁCH HÀNG/);
  let mine = (await call('/api/customers')).j;
  assert.equal(mine.list.length, 1); assert.equal(mine.readOnly, false); assert.equal(mine.list[0].by, 'ai');
  assert.equal(mine.list[0].log[0].text, 'hẹn thứ Sáu chốt 5 tủ');
  console.log('✓ AI ghi khách vào sổ của người hỏi (kèm nhật ký có ngày)');

  // Hỏi lại về khách: thẻ khách gửi kèm câu hỏi (0.28.0: không nằm trong lời dặn chung); tra_khach trả thẻ
  script.push([['tra_khach', { tu_khoa: 'Bình Minh' }]]);
  r = await call('/api/chat', { text: 'khách bình minh lần trước em báo giá bao nhiêu' });
  const firstReq = bodies.at(-2);
  const ref = firstReq.messages.at(-1).content.filter((x) => /^\[AIGate gửi kèm/.test(x.text || '')).map((x) => x.text).join('\n');
  assert.match(ref, /Khách được nhắc trong câu hỏi[\s\S]*Điện máy Bình Minh[\s\S]*7\.950\.000/);
  assert.match(r.j.message.text, /RF608WI 7\.950\.000/);
  // AI sửa cùng khách bằng tên ngắn → không tạo khách mới
  script.push([['ghi_khach', { ten_khach: 'Bình Minh', thanh_toan: 'trả cuối tháng' }]]);
  await call('/api/chat', { text: 'Bình Minh trả tiền cuối tháng nhé' });
  mine = (await call('/api/customers')).j;
  assert.equal(mine.list.length, 1); assert.equal(mine.list[0].thanh_toan, 'trả cuối tháng'); assert.equal(mine.list[0].hay_lay, 'tủ đông 2 cánh');
  // Tự thêm, sửa, xóa dòng nhật ký, xóa khách bằng tay
  r = await call('/api/customers', { name: 'Đại lý Hòa Phát', hay_lay: 'máy giặt', log: 'gọi lại tuần sau' });
  assert.equal(r.status, 200); assert.equal(r.j.created, true);
  const hp = r.j.customer;
  r = await call('/api/customers', { id: hp.id, name: 'Đại lý Hòa Phát Vinh', hay_lay: 'máy giặt 10kg' });
  assert.equal(r.j.customer.name, 'Đại lý Hòa Phát Vinh');
  assert.equal((await call('/api/customers', { id: hp.id, name: 'Điện máy Bình Minh' })).status, 400, 'không đổi tên trùng khách khác');
  assert.equal((await call('/api/customers', { id: hp.id, delLog: hp.log[0].at })).status, 200);
  assert.equal((await call('/api/customers', { del: hp.id })).status, 200);
  assert.equal((await call('/api/customers')).j.list.length, 1);
  assert.equal((await call('/api/customers', { name: '' })).status, 400);
  console.log('✓ thẻ khách được nhắc tự vào lời dặn; sửa theo tên ngắn; thêm/sửa/xóa bằng tay');

  // B không thấy, không sửa được sổ của A, kể cả nhờ AI
  await as('nv.b', 'nhanvien1b');
  assert.equal((await call('/api/customers?u=nv.a')).status, 403);
  assert.equal((await call('/api/customers', { u: 'nv.a', name: 'B ghi trộm' })).status, 403);
  assert.equal((await call('/api/customers/transfer', { from: 'nv.a', to: 'nv.b' })).status, 403);
  script.push([['tra_khach', { tu_khoa: 'Bình Minh' }], ['tra_khach', { tu_khoa: '' }]]);
  r = await call('/api/chat', { text: 'khách bình minh của anh A lấy gì' });
  assert.ok(!/Diễn Châu|7\.950\.000/.test(r.text), 'AI của B không đọc được sổ của A');
  assert.ok(!/Diễn Châu/.test(sys(bodies.at(-2))));
  assert.equal((await call('/api/customers')).j.list.length, 0);
  console.log('✓ nhân viên khác không xem/sửa/chuyển được sổ, AI cũng không lấy được');

  // Quản trị: xem chỉ đọc, chuyển sổ người nghỉ sang người thay
  await as('qt.phu', 'matkhau123');
  r = await call('/api/customers?u=nv.a');
  assert.equal(r.status, 200); assert.equal(r.j.readOnly, true); assert.equal(r.j.list.length, 1);
  assert.equal(r.j.people.find((x) => x.u === 'nv.a').count, 1);
  assert.equal((await call('/api/customers', { u: 'nv.a', name: 'QT sửa' })).status, 403, 'quản trị chỉ xem');
  assert.equal((await call('/api/customers/transfer', { from: 'nv.a', to: 'nv.a' })).status, 400);
  r = await call('/api/customers/transfer', { from: 'nv.a', to: 'nv.b' });
  assert.equal(r.status, 200, r.text); assert.equal(r.j.moved, 1);
  assert.equal((await call('/api/customers?u=nv.a')).j.list.length, 0, 'sổ cũ trống');
  const bBook = (await call('/api/customers?u=nv.b')).j.list;
  assert.equal(bBook[0].from, 'Nguyễn Văn A'); assert.equal(bBook[0].thanh_toan, 'trả cuối tháng');
  assert.match(bBook[0].log.at(-1).text, /Chuyển từ sổ của Nguyễn Văn A/);

  // C cũng có "Bình Minh" (ghi khác) → chuyển B sang C thì gộp, giữ cả hai
  await as('nv.c', 'nhanvien1c');
  await call('/api/customers', { name: 'Bình Minh', hay_lay: 'điều hòa', khu_vuc: 'Diễn Châu, Nghệ An' });
  await as('qt.phu', 'matkhau123');
  r = await call('/api/customers/transfer', { from: 'nv.b', to: 'nv.c' });
  assert.equal(r.j.merged, 1); assert.equal(r.j.moved, 0);
  const cBook = (await call('/api/customers?u=nv.c')).j.list;
  assert.equal(cBook.length, 1);
  assert.match(cBook[0].hay_lay, /điều hòa \| sổ Trần Văn B: tủ đông 2 cánh/);
  assert.equal(cBook[0].khu_vuc, 'Diễn Châu, Nghệ An', 'mục giống nhau không lặp');
  assert.equal(cBook[0].thanh_toan, 'trả cuối tháng', 'mục trống lấy từ sổ cũ');
  assert.ok(cBook[0].log.some((l) => l.text === 'hẹn thứ Sáu chốt 5 tủ'), 'nhật ký giữ nguyên');
  console.log('✓ quản trị xem chỉ đọc; chuyển sổ; khách trùng tên gộp không mất dòng');

  // Xóa tài khoản C → sổ vào lưu trữ, quản trị chuyển từ lưu trữ sang A
  await as('dung', 'matkhau123');
  r = await call('/api/admin/users/delete', { u: 'nv.c' });
  assert.equal(r.status, 200, r.text);
  await as('qt.phu', 'matkhau123');
  r = await call('/api/customers');
  const arch = r.j.archived.find((a) => a.u === 'nv.c');
  assert.ok(arch && arch.count === 1, 'sổ của người đã xóa nằm trong lưu trữ');
  assert.equal((await call('/api/customers/transfer', { from: 'archive:khong.co1234', to: 'nv.a' })).status, 404);
  r = await call('/api/customers/transfer', { from: 'archive:' + arch.key, to: 'nv.a' });
  assert.equal(r.status, 200, r.text); assert.equal(r.j.moved, 1);
  assert.equal((await call('/api/customers')).j.archived.length, 0);
  assert.equal((await call('/api/customers?u=nv.a')).j.list[0].from, 'Lê Văn C (đã xóa)');
  console.log('✓ sổ của tài khoản đã xóa chuyển được sang người thay');
  console.log('TẤT CẢ ĐẠT');
} finally { srv.kill(); fake.close(); }
