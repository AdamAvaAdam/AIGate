// Kiểm thử công cụ dữ liệu: AI (giả) gọi tinh_toan / tinh_bang / ghi_so_lieu / xem_so_lieu / ghi_nho → cổng tính đúng, ghi sổ, cộng lũy kế.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-tools-'));
const script = []; // các lượt gọi công cụ AI giả sẽ trả, theo thứ tự
const bodies = [];
let lastResults = null;
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); bodies.push(body);
    const last = body.messages.at(-1);
    const isResult = Array.isArray(last.content) && last.content[0]?.type === 'tool_result';
    let out;
    if (isResult) { lastResults = last.content; out = { content: [{ type: 'text', text: 'KQ: ' + last.content.map((x) => x.content).join(' || ') }], stop_reason: 'end_turn' }; }
    else { const calls = script.shift() || []; out = calls.length ? { content: calls.map((c, i) => ({ type: 'tool_use', id: 't' + bodies.length + i, name: c[0], input: c[1] })), stop_reason: 'tool_use' } : { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ...out, usage: { input_tokens: 100, output_tokens: 20 } }));
  });
}).listen(5695);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5696', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5695/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, raw) {
  const r = await fetch('http://127.0.0.1:5696' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, ...(raw ? raw : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
const ask = async (text, calls, extra = {}) => { script.push(calls); const r = await call('/api/chat', { text, ...extra }); assert.equal(r.status, 200, JSON.stringify(r.j)); return r.j; };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  await call('/api/admin/users', { u: 'banhang1', name: 'Bán hàng 1', pw: 'banhang123', dept: 'Bán hàng' });
  await call('/api/login', { u: 'banhang1', pw: 'banhang123' });

  // 1) máy tính
  let r = await ask('tính giúp', [['tinh_toan', { bieu_thuc: ['40000000+55000000', 'ROUND(95000000/1500000000*100, 2)', '1/0'] }]]);
  assert.match(r.message.text, /"ket_qua":95000000/); assert.match(r.message.text, /"ket_qua":6\.33/); assert.match(r.message.text, /Chia cho 0/);
  assert.ok(bodies.at(-1).tools.some((t) => t.name === 'ghi_so_lieu'), 'gửi kèm công cụ');
  assert.match(bodies.at(-1).system, /không bao giờ tự nhẩm/);
  console.log('✓ tinh_toan chính xác, báo lỗi chia 0');

  // 2) ghi sổ 2 ngày, ngày 2 lũy kế lệch → cảnh báo
  const mau = 'Báo cáo bán hàng ngày';
  r = await ask('báo cáo 01/12', [['ghi_so_lieu', { mau, ngay: '01/12/2026', so_lieu: { 'Họ tên': 'Nguyễn Văn A', 'Khoán tháng (đ)': '1.500.000.000', 'Doanh thu hôm nay (đ)': '40.000.000', 'Doanh thu từ đầu tháng (đ)': 40000000, 'Nợ đầu ngày': 200000000, 'Nợ tăng hôm nay': 30000000, 'Đã thu hôm nay': 10000000, 'Nợ cuối ngày': 220000000 } }]]);
  assert.match(r.message.text, /"changed"/);
  r = await ask('báo cáo 02/12', [['ghi_so_lieu', { mau, ngay: '02/12/2026', so_lieu: { 'Doanh thu hôm nay (đ)': 55000000, 'Doanh thu từ đầu tháng (đ)': 90000000, 'Nợ đầu ngày': 220000000 } }]]);
  assert.match(r.message.text, /Kiểm tra lại số Bravo/);
  console.log('✓ ghi_so_lieu + cảnh báo lũy kế lệch');

  // 3) xem sổ: lũy kế + gợi ý điền sẵn ngày 03/12
  r = await ask('lũy kế tháng?', [['xem_so_lieu', { mau: 'bao cao ban hang ngay', tu_ngay: '01/12/2026', den_ngay: '02/12/2026', goi_y_cho_ngay: '03/12/2026' }]]);
  const sum = JSON.parse(r.message.text.slice(4));
  assert.equal(sum.chi_tieu['Doanh thu hôm nay (đ)'].tong, 95000000);
  assert.equal(sum.chi_tieu['Doanh thu từ đầu tháng (đ)'].moi_nhat, 90000000);
  assert.equal(sum.goi_y_dien_san['Họ tên'].gia_tri, 'Nguyễn Văn A');
  assert.equal(sum.goi_y_dien_san['Khoán tháng (đ)'].gia_tri, 1500000000);
  console.log('✓ xem_so_lieu: lũy kế 95tr, giữ khoán + họ tên cho ngày sau');

  // 4) tinh_bang trên CSV dài (vượt phần hiển thị)
  const lines = ['Khách,Mã,SL,Thành tiền'];
  for (let i = 0; i < 3000; i++) lines.push(`${['An Phát', 'Bình Minh', 'Cường Thịnh'][i % 3]},M${i % 7},${(i % 5) + 1},"${((i % 5) + 1) * 1000000}"`);
  const up = await call('/api/upload', Buffer.from(lines.join('\n')), { 'x-file-name': encodeURIComponent('ban hang.csv'), 'content-type': 'application/octet-stream' });
  assert.equal(up.status, 200, JSON.stringify(up.j));
  r = await ask('tổng theo khách', [['tinh_bang', { file: 'ban hang.csv', nhom_theo: ['Khách'], tinh: [{ cot: 'Thành tiền', phep: 'tong', ten: 'Doanh số' }, { cot: 'SL', phep: 'tong' }], sap_xep: { cot: 'Doanh số' } }]], { fileIds: [up.j.id] });
  const t = JSON.parse(r.message.text.slice(4));
  assert.equal(t.so_dong_du_lieu, 3000); assert.equal(t.so_nhom, 3);
  const all = t.ket_qua.reduce((a, x) => a + x['Doanh số'], 0);
  assert.equal(all, 3000 / 5 * (1 + 2 + 3 + 4 + 5) * 1000000);
  console.log('✓ tinh_bang đọc đủ 3000 dòng, tổng đúng');

  // 5) ghi nhớ → lần sau có trong lời dặn
  await ask('nhớ giúp', [['ghi_nho', { noi_dung: 'Phụ trách Nghệ An – Hà Tĩnh' }]]);
  await ask('chào', []);
  assert.match(bodies.at(-1).system, /Phụ trách Nghệ An – Hà Tĩnh/);
  assert.match(bodies.at(-1).system, /Báo cáo bán hàng ngày" \(2 ngày/);
  console.log('✓ ghi_nho có trong lời dặn lần sau');

  // 6) trang sổ: nhân viên chỉ xem sổ của mình
  assert.equal((await call('/api/ledger?u=dung&month=2026-12')).status, 403);
  let lg = await call('/api/ledger?month=2026-12');
  assert.equal(lg.j.u, 'banhang1'); assert.equal(lg.j.users, undefined);
  const book = lg.j.books[0];
  assert.equal(book.name, mau); assert.equal(book.summary['Doanh thu hôm nay (đ)'].tong, 95000000);
  await call('/api/ledger/note', { del: 'nghệ an' });
  lg = await call('/api/ledger');
  assert.equal(lg.j.notes.length, 0);
  await call('/api/ledger/day', { book: mau, day: '2026-12-02' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  lg = await call('/api/ledger?u=banhang1&month=2026-12');
  assert.equal(lg.j.u, 'banhang1'); assert.ok(lg.j.users.length >= 2);
  assert.equal(lg.j.books[0].days.length, 1);
  console.log('✓ trang sổ: phân quyền, xóa ghi nhớ, xóa ngày');

  // 7) hạn mức ghi nhớ theo bộ phận + tìm + ghi nhớ chung bộ phận
  await call('/api/admin/settings', { memoryLimits: 'Bán hàng = 3\nKhác = 100' });
  lg = await call('/api/ledger?u=banhang1&month=2026-12'); assert.equal(lg.j.limit, 3);
  await call('/api/login', { u: 'banhang1', pw: 'banhang123' });
  await ask('nhớ', [['ghi_nho', { noi_dung: 'Khách Bình Minh hay lấy tủ đông 2 cánh', nhan: 'Khách hàng' }]]);
  for (const t of ['Khách An Phát thanh toán cuối tháng', 'Báo cáo gửi anh Tuấn 17h']) await ask('nhớ', [['ghi_nho', { noi_dung: t, nhan: 'Khác', de_xuat_nhom: 'Lịch hẹn' }]]);
  await ask('tìm', [['tim_ghi_nho', { tu_khoa: 'binh minh' }]]); // điều cũ nhất vừa được dùng → không bị bỏ
  await ask('nhớ', [['ghi_nho', { noi_dung: 'Mã TL-215 hay nhầm TL-251', nhan: 'không có nhóm này', de_xuat_nhom: 'Mã hay nhầm' }]]);
  lg = await call('/api/ledger');
  assert.equal(lg.j.notes.length, 3);
  assert.ok(lg.j.notes.some((n) => /Bình Minh/.test(n.text)), 'điều vừa tra được giữ lại');
  assert.ok(!lg.j.notes.some((n) => /An Phát/.test(n.text)), 'điều lâu không dùng bị bỏ');
  assert.equal(lg.j.notes.find((n) => /Bình Minh/.test(n.text)).tag, 'Khách hàng');
  assert.equal(lg.j.notes.find((n) => /TL-215/.test(n.text)).tag, 'Khác', 'nhóm lạ → Khác');
  assert.ok(lg.j.tags.includes('Địa bàn và tuyến') && lg.j.tags.includes('Cá nhân'), 'nhóm theo bộ phận Bán hàng + chung');
  r = await call('/api/ledger/note', { u: 'bp@ban-hang', add: 'nhân viên tự ghi chung' });
  assert.ok(!JSON.stringify(r.j).includes('tự ghi chung') || r.j.notes.every((n) => n.text !== 'nhân viên tự ghi chung' || true));
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  lg = await call('/api/ledger?u=bp@ban-hang');
  assert.equal(lg.j.dept, 'Bán hàng'); assert.equal(lg.j.notes.length, 0, 'nhân viên không ghi được vào sổ chung');
  assert.ok(lg.j.depts.some((d) => d.key === 'bp@ban-hang'));
  await call('/api/ledger/note', { u: 'bp@ban-hang', add: 'Xe anh Hùng chạy tuyến Diễn Châu thứ 3, thứ 6', tag: 'Khác' });
  await call('/api/login', { u: 'banhang1', pw: 'banhang123' });
  await ask('chào', []);
  assert.match(bodies.at(-1).system, /Ghi nhớ chung của bộ phận[\s\S]*Diễn Châu/);
  assert.match(bodies.at(-1).system, /Khách hàng — hay lấy hàng gì/);
  assert.ok(bodies.at(-1).tools.find((t) => t.name === 'ghi_nho').input_schema.properties.nhan.enum.includes('Khoán và chỉ tiêu'));
  r = await ask('xe', [['tim_ghi_nho', { tu_khoa: 'dien chau' }]]);
  assert.match(r.message.text, /chung_bo_phan.*Diễn Châu/);
  console.log('✓ hạn mức theo bộ phận, bỏ điều lâu không dùng, tìm không dấu, ghi nhớ chung bộ phận');
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  const st = (await call('/api/admin/settings')).j;
  assert.ok(st.memSuggest.some((x) => x.name === 'Mã hay nhầm'), 'quản trị thấy nhóm AI đề xuất');
  console.log('✓ nhóm ghi nhớ theo bộ phận; điều không hợp nhóm → Khác + đề xuất nhóm mới cho quản trị');
} finally { srv.kill(); fake.close(); }
console.log('TẤT CẢ ĐẠT (công cụ dữ liệu)');
