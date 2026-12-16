// Đọc đơn khách ra mã (0.27.0): khớp dòng đơn với danh mục, chỉ "chắc" khi đúng mã/model, còn lại gợi ý; cổng chỉ dùng tài liệu trong phạm vi người hỏi; sổ chi phí ghi lượt đọc đơn.
// Kèm kiểm lời dặn: xưng hô "em", không gọi "bạn"; chưa có bảng giá/tồn thì không nói "bảng giá hiện hành".
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { OrderIndex, matchOrder, matchLine } from '../lib/order.mjs';
import { quickRoute } from '../lib/route.mjs';

const CATALOG = `# Danh mục sản phẩm

## Điều hòa Aufit 1 chiều inverter 12000BTU (mã AFW12FHA4DI-3VN)

Điều hòa Aufit, mã hàng AFW12FHA4DI-3VN; thông số: Công suất: 12000 BTU; Loại: 1 chiều inverter

## Điều hòa Aufit 1 chiều inverter 9000BTU (mã AFW09FHA4DI-3VN)

Điều hòa Aufit, mã hàng AFW09FHA4DI-3VN; thông số: Công suất: 9000 BTU; Loại: 1 chiều inverter

## Dàn lạnh Daikin FTKF35XVMV (mã FTKF35XVMV)

Dàn lạnh điều hòa Daikin, mã hàng FTKF35XVMV; thông số: 12000 BTU

## Dàn nóng Daikin RKF35XVMV (mã RKF35XVMV)

Dàn nóng điều hòa Daikin cho FTKF35XVMV, mã hàng RKF35XVMV; thông số: 12000 BTU

## Tủ đông Sanaky VH-4099A1 (mã VH-4099A1)

Tủ đông Sanaky 1 ngăn, mã hàng VH-4099A1; thông số: Dung tích: 400 lít; Số cánh: 1

## Tủ đông Sanaky VH-4099W1 (mã VH-4099W1)

Tủ đông Sanaky 2 ngăn, mã hàng VH-4099W1; thông số: Dung tích: 400 lít; Số cánh: 2
`;

// 1) khớp trong thư viện
const idx = new OrderIndex(); idx.addText(CATALOG, 'danh_muc'); idx.build();
assert.equal(idx.size, 6);
let m = matchLine(idx, 'AFW12FHA4DI-3VN'); assert.equal(m.ket_qua, 'chac'); assert.equal(m.ma, 'AFW12FHA4DI-3VN');
m = matchLine(idx, 'afw12fha4di 3vn'); assert.equal(m.ket_qua, 'chac', 'viết thường, thiếu gạch vẫn đúng mã');
m = matchLine(idx, 'Điều hòa Aufit 12000 btu'); assert.equal(m.ket_qua, 'can_xem'); assert.equal(m.goi_y[0].ma, 'AFW12FHA4DI-3VN');
m = matchLine(idx, 'dh aufit 1.5hp'); assert.equal(m.ket_qua, 'can_xem'); assert.equal(m.goi_y[0].ma, 'AFW12FHA4DI-3VN', '1.5HP = 12000BTU');
m = matchLine(idx, 'FTKF35'); assert.equal(m.ket_qua, 'can_xem', 'model chưa đủ dài không tự chốt');
assert.ok(m.goi_y.some((g) => g.ma === 'FTKF35XVMV'));
m = matchLine(idx, 'tủ đông sanaky 400l 2 cánh'); assert.equal(m.ket_qua, 'can_xem'); assert.equal(m.goi_y[0].ma, 'VH-4099W1');
m = matchLine(idx, 'xe máy honda'); assert.equal(m.ket_qua, 'khong_thay'); assert.ok(!m.ma);
m = matchLine(idx, ''); assert.equal(m.ket_qua, 'khong_thay');
let r = matchOrder(idx, [{ chu: 'AFW09FHA4DI-3VN', so_luong: '10', dvt: 'bộ' }, { chu: 'tủ đông sanaky 400l' }, { chu: 'nồi cơm ?' }]);
assert.equal(r.so_dong, 3); assert.equal(r.chac, 1); assert.equal(r.danh_muc, 6);
assert.equal(r.dong[0].ma, 'AFW09FHA4DI-3VN'); assert.equal(r.dong[0].so_luong, '10'); assert.equal(r.dong[1].so_luong, '?', 'thiếu số lượng thì để ?');
assert.equal(r.dong[2].ket_qua, 'khong_thay');
assert.equal(matchOrder(new OrderIndex().build(), [{ chu: 'AFW09FHA4DI-3VN' }]).dong[0].ket_qua, 'khong_thay');
console.log('✓ khớp đơn: mã đúng → chắc; tên/BTU/HP/số cánh → gợi ý cần xem; không có → không thấy');

// 2) phân loại: ảnh + "ra mã đơn" → mô hình thường
assert.equal(quickRoute('ra mã đơn này giúp em', { files: [{ name: 'a.jpg', kind: 'image' }] }).tier, 2);
assert.equal(quickRoute('ra mã đơn này giúp em', { files: [{ name: 'a.jpg', kind: 'image' }], guard: 'gần hết hạn mức' }).tier, 1, 'hạn mức vẫn chặn trước');
assert.notEqual(quickRoute('ảnh này đẹp không', { files: [{ name: 'a.jpg', kind: 'image' }] })?.why, 'đọc ảnh đơn khách');
console.log('✓ ảnh đơn khách đi mô hình thường (hạn mức vẫn ưu tiên)');

// 3) qua cổng thật với AI giả
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-order-'));
const script = [], bodies = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); bodies.push(body);
    const last = body.messages.at(-1);
    const isResult = Array.isArray(last.content) && last.content[0]?.type === 'tool_result';
    let out;
    if (isResult) out = { content: [{ type: 'text', text: 'KQ: ' + last.content.map((x) => x.content).join(' || ') }], stop_reason: 'end_turn' };
    else { const calls = script.shift() || []; out = calls.length ? { content: calls.map((c, i) => ({ type: 'tool_use', id: 't' + bodies.length + i, name: c[0], input: c[1] })), stop_reason: 'tool_use' } : { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ...out, usage: { input_tokens: 100, output_tokens: 20 } }));
  });
}).listen(5715);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5716', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5715/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => srv.stdout.once('data', ok));
let cookie = '';
async function call(p, body, raw) {
  const x = await fetch('http://127.0.0.1:5716' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, ...(raw ? raw : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = x.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: x.status, j: await x.json() };
}
const ask = async (text, calls) => { script.push(calls); const x = await call('/api/chat', { text }); assert.equal(x.status, 200, JSON.stringify(x.j)); return x.j; };
const upload = (name, text, scope) => call('/api/admin/kb/doc', Buffer.from(text), { 'x-file-name': encodeURIComponent(name), 'x-scope': encodeURIComponent(scope), 'content-type': 'application/octet-stream' });
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  await upload('Danh mục.md', CATALOG, 'Toàn công ty');
  await upload('Hàng riêng kho.md', '# Riêng kho\n\n## Máy hàn bí mật (mã KHORIENG99X)\n\nMáy hàn, mã hàng KHORIENG99X; thông số: 200A', 'Kho');
  await call('/api/admin/users', { u: 'phuong', name: 'Nguyễn Thị Hoa', pw: 'banhang123', dept: 'Bán hàng' });
  await call('/api/login', { u: 'phuong', pw: 'banhang123' });

  bodies.length = 0;
  let a = await ask('ra mã đơn khách này giúp em', [['khop_ma_hang', { dong: [{ chu: 'AFW12FHA4DI-3VN', so_luong: '5', dvt: 'bộ' }, { chu: 'tủ đông sanaky 400l 2 cánh', so_luong: '2' }, { chu: 'KHORIENG99X', so_luong: '1' }] }]]);
  const out = JSON.parse(a.message.text.slice(4));
  assert.equal(out.so_dong, 3); assert.equal(out.chac, 1);
  assert.equal(out.dong[0].ma, 'AFW12FHA4DI-3VN');
  assert.equal(out.dong[1].ket_qua, 'can_xem'); assert.equal(out.dong[1].goi_y[0].ma, 'VH-4099W1');
  assert.equal(out.dong[2].ket_qua, 'khong_thay', 'tài liệu riêng bộ phận Kho không lộ sang Bán hàng');
  assert.ok(bodies[0].tools.some((t) => t.name === 'khop_ma_hang'));
  const sys = bodies[0].system;
  const sysText = Array.isArray(sys) ? sys.map((x) => x.text).join('\n') : sys;
  assert.match(sysText, /ĐƠN KHÁCH → MÃ HÀNG/);
  assert.match(sysText, /Em là "AI nội bộ/); assert.doesNotMatch(sysText, /^Bạn là/m);
  assert.match(sysText, /XƯNG HÔ[\s\S]*gọi là "chị"|gọi người hỏi là "chị"/, 'tên có "Thị" → gọi chị');
  assert.match(sysText, /không bao giờ gọi là "bạn"/);
  assert.match(sysText, /CHƯA CÓ BẢNG GIÁ/); assert.match(sysText, /CHƯA CÓ BẢNG TỒN/);
  assert.match(sysText, /KHÔNG viết "bảng giá hiện hành"/);
  console.log('✓ công cụ khop_ma_hang qua cổng, đúng phạm vi tài liệu; lời dặn xưng "em", gọi "chị", chưa có bảng giá/tồn thì nói thẳng');

  // lịch sử trò chuyện ghi tóm tắt lượt khớp; sổ chi phí đánh dấu đọc đơn
  const usage = fs.readFileSync(path.join(tmp, 'usage.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(usage.filter((x) => x.order).at(-1).order, 3);
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  const us = (await call('/api/admin/usage')).j;
  assert.equal(us.orders.n, 1); assert.equal(us.orders.lines, 3); assert.ok(us.recent.some((x) => x.order === 3));
  console.log('✓ quản trị thấy số lượt và chi phí đọc đơn khách');

  // người bộ phận Kho thì thấy mã riêng kho
  await call('/api/admin/users', { u: 'kho1', name: 'Lê Văn Kho', pw: 'khokho123', dept: 'Kho' });
  await call('/api/login', { u: 'kho1', pw: 'khokho123' });
  a = await ask('ra mã', [['khop_ma_hang', { dong: [{ chu: 'KHORIENG99X' }] }]]);
  assert.equal(JSON.parse(a.message.text.slice(4)).dong[0].ma, 'KHORIENG99X');
  console.log('✓ bộ phận Kho thấy danh mục riêng của Kho');
} finally { srv.kill(); fake.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
