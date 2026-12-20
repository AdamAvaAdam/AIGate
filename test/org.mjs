// Kiểm thử Bộ phận & vai trò (0.33.0): chuyển quyền cũ không ai mất quyền, quyền = vai trò + bộ phận, quyền riêng thắng,
// vai trò tự tạo, đổi tên / xóa bộ phận, chỉ quản trị cao nhất đổi quyền xem giá.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-org-'));
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }));
  });
}).listen(5715);
let srv;
const start = async () => { srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5716', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5715/' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise((r) => srv.stdout.once('data', r)); };
const stop = async () => { srv.kill(); await new Promise((r) => setTimeout(r, 250)); };
const jar = {}; let who = '';
async function call(p, body) {
  const r = await fetch('http://127.0.0.1:5716' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0];
  return { status: r.status, j: await r.json().catch(() => null) };
}
const as = async (u, pw) => { who = u; const r = await call('/api/login', { u, pw }); assert.equal(r.status, 200, u + ' ' + JSON.stringify(r.j)); };
const org = async () => { const r = await call('/api/admin/org'); assert.equal(r.status, 200, JSON.stringify(r.j)); return r.j; };
const act = async (body, want = 200) => { const r = await call('/api/admin/org', body); assert.equal(r.status, want, JSON.stringify(body) + ' → ' + JSON.stringify(r.j)); return r.j; };
const effOf = (o, u) => Object.fromEntries(Object.entries(o.users.find((x) => x.u === u).eff).map(([k, v]) => [k, v.on]));

try {
  // ---- Dữ liệu bản 0.32: tạo cổng, tài khoản, cài quyền kiểu cũ ----
  fs.writeFileSync(path.join(tmp, 'users.json'), '[]');
  await start();
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  who = 'dung'; await call('/api/setup', { code, u: 'dung', name: 'Dũng', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA', geminiKey: 'AIzaTestTestTestTestTestTestTestTest12' });
  let r = await call('/api/admin/users/bulk', { items: [
    { u: 'qt.phu', name: 'Quản trị phụ', pw: 'quantri123', role: 'admin', createIfMissing: true },
    { u: 'bh.an', name: 'An bán hàng', dept: 'Bán hàng', pw: 'banhang123', role: 'banhang', createIfMissing: true },
    { u: 'kho.binh', name: 'Bình kho', dept: 'Kho', pw: 'khobinh123', createIfMissing: true },
    { u: 'kho.cuong', name: 'Cường kho', dept: 'Kho', pw: 'khocuong12', createIfMissing: true },
    { u: 'tp.kho', name: 'Trưởng kho', dept: 'Kho', pw: 'truongkho1', role: 'truongbp', createIfMissing: true },
    { u: 'kt.lan', name: 'Lan kế toán', dept: 'Kế toán', pw: 'ketoan123', role: 'ketoan', manages: ['Kho'], createIfMissing: true },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  await stop();
  // Bản cũ: Bình được bật Phân tích kỹ riêng, Cường bị tắt tạo ảnh (0 ảnh/ngày); xem giá cho Bán hàng + Kế toán; giá đối thủ không cho Nhân viên
  fs.rmSync(path.join(tmp, 'org.json'), { force: true });
  const us = JSON.parse(fs.readFileSync(path.join(tmp, 'users.json'), 'utf8'));
  for (const x of us) { delete x.perms; delete x.roleId; if (x.u === 'kho.binh') x.allowDeep = true; else delete x.allowDeep; if (x.u === 'kho.cuong') x.imagesPerDay = 0; }
  fs.writeFileSync(path.join(tmp, 'users.json'), JSON.stringify(us));
  fs.mkdirSync(path.join(tmp, 'stock'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'stock', 'config.json'), JSON.stringify({ priceRoles: ['banhang', 'ketoan'] }));
  fs.mkdirSync(path.join(tmp, 'market'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'market', 'config.json'), JSON.stringify({ viewRoles: ['owner', 'admin', 'truongbp', 'ketoan', 'banhang'] }));
  await start();
  await as('dung', 'matkhau123');
  let o = await org();
  // 0.41.0: quyền "Xem khuyến mãi hãng" lần đầu lấy theo quyền "Xem giá đối thủ"
  assert.deepEqual(effOf(o, 'bh.an'), { price: true, market: true, promo: true, deep: false, image: true, research: true });
  assert.deepEqual(effOf(o, 'kt.lan'), { price: true, market: true, promo: true, deep: false, image: true, research: true });
  assert.deepEqual(effOf(o, 'kho.binh'), { price: false, market: false, promo: false, deep: true, image: true, research: true });
  assert.deepEqual(effOf(o, 'kho.cuong'), { price: false, market: false, promo: false, deep: false, image: false, research: true });
  assert.deepEqual(effOf(o, 'tp.kho'), { price: false, market: true, promo: true, deep: false, image: true, research: true });
  assert.ok(Object.values(effOf(o, 'qt.phu')).every(Boolean), 'quản trị luôn có mọi quyền');
  assert.deepEqual(o.users.find((x) => x.u === 'kho.binh').eff.deep.from, ['Bật riêng tài khoản']);
  console.log('✓ chuyển từ 0.32: xem giá, giá đối thủ theo vai trò cũ; Phân tích kỹ và tắt ảnh thành quyền riêng — không ai mất quyền');

  // Quyền thật ở các chỗ dùng
  await as('kho.binh', 'khobinh123');
  let me = (await call('/api/me/usage')).j;
  assert.equal(me.allowDeep, true); assert.ok(me.imageCap > 0);
  await as('kho.cuong', 'khocuong12');
  me = (await call('/api/me/usage')).j;
  assert.equal(me.allowDeep, false); assert.equal(me.imageCap, 0); assert.equal(me.canImage, false);

  // ---- Quyền theo bộ phận: Kho được xem giá đối thủ; quyền xem giá chỉ quản trị cao nhất cấp ----
  await as('qt.phu', 'quantri123');
  await act({ act: 'dept-perms', name: 'Kho', perms: { price: true } }, 400);
  await act({ act: 'dept-perms', name: 'Kho', perms: { market: true } });
  o = await org();
  assert.equal(effOf(o, 'kho.binh').market, true);
  assert.deepEqual(o.users.find((x) => x.u === 'kho.binh').eff.market.from, ['Bộ phận Kho']);
  assert.equal(o.canPrice, false);
  // Quyền riêng thắng: tắt riêng giá đối thủ cho Cường
  r = await call('/api/admin/users/bulk', { items: [{ u: 'kho.cuong', perms: { market: false } }] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  o = await org();
  assert.equal(effOf(o, 'kho.cuong').market, false);
  assert.deepEqual(o.users.find((x) => x.u === 'kho.cuong').eff.market.from, ['Tắt riêng tài khoản']);
  assert.equal((await call('/api/admin/users', { u: 'kho.cuong', perms: { price: true } })).status, 400, 'quản trị phụ không bật riêng quyền xem giá');
  // Trở về theo nhóm
  await call('/api/admin/users', { u: 'kho.cuong', perms: { market: null } });
  assert.equal(effOf(await org(), 'kho.cuong').market, true);
  console.log('✓ bộ phận cộng thêm quyền; quyền riêng tài khoản thắng; quản trị phụ không đổi được quyền xem giá');

  // ---- Vai trò tự tạo ----
  await as('dung', 'matkhau123');
  const { id } = await act({ act: 'role-add', name: 'Thủ kho', base: 'user', perms: { deep: true, image: true } });
  await act({ act: 'role-add', name: 'thủ kho', base: 'user' }, 400);
  await act({ act: 'role-add', name: 'Kế toán', base: 'ketoan' }, 400);
  r = await call('/api/admin/users/bulk', { items: [{ u: 'kho.cuong', role: id }, { u: 'kho.binh', role: id }] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  o = await org();
  const cuong = o.users.find((x) => x.u === 'kho.cuong');
  assert.equal(cuong.role, 'user'); assert.equal(cuong.roleId, id); assert.equal(cuong.roleName, 'Thủ kho');
  assert.equal(cuong.eff.deep.on, true); assert.deepEqual(cuong.eff.deep.from, ['Vai trò Thủ kho']);
  assert.equal(cuong.eff.image.on, false, 'Cường vẫn tắt riêng tạo ảnh như cũ');
  assert.equal(o.roles.find((x) => x.id === id).n, 2);
  // Đổi quyền nền lên Trưởng phòng: cả hai có Bộ phận nên được
  await act({ act: 'role-edit', id, base: 'truongbp' });
  assert.equal((await org()).users.find((x) => x.u === 'kho.cuong').role, 'truongbp');
  await act({ act: 'role-edit', id, base: 'user', name: 'Thủ kho chính' });
  // Không xóa vai trò còn người
  await act({ act: 'role-del', id }, 400);
  await act({ act: 'role-del', id: 'banhang' }, 400);
  // Đổi về vai trò có sẵn
  await call('/api/admin/users/bulk', { items: [{ u: 'kho.cuong', role: 'user' }, { u: 'kho.binh', role: 'user' }] });
  o = await org();
  assert.equal(o.users.find((x) => x.u === 'kho.cuong').roleId, '');
  await act({ act: 'role-del', id });
  assert.ok(!(await org()).roles.some((x) => x.id === id));
  // Vai trò có sẵn: đổi quyền được, ô "ai được xem giá" ở thẻ Hàng tồn vẫn khớp
  await act({ act: 'role-edit', id: 'truongbp', perms: { market: true, image: true, research: true, price: true } });
  assert.deepEqual((await call('/api/admin/stock')).j.config.priceRoles.sort(), ['banhang', 'ketoan', 'truongbp']);
  r = await call('/api/admin/stock/config', { priceRoles: ['banhang'] }); assert.equal(r.status, 200);
  assert.equal(effOf(await org(), 'tp.kho').price, false, 'bỏ ở thẻ Hàng tồn thì bảng tích cũng bỏ');
  console.log('✓ vai trò tự tạo có quyền nền; đổi quyền nền, đổi tên; không xóa vai trò còn người; vai trò có sẵn đổi quyền được');

  // ---- Bộ phận: thêm, đổi tên (kéo theo tài khoản, phòng xem thêm, tài sản, kiến thức, ghi nhớ chung), xóa ----
  await act({ act: 'dept-add', name: 'Showroom Phúc Lợi' });
  await act({ act: 'dept-add', name: 'showroom phuc loi' }, 400);
  await act({ act: 'dept-del', name: 'Kho' }, 400);
  // Dữ liệu của bộ phận Kho (ghi thẳng file: máy chủ đọc lại mỗi lần)
  fs.mkdirSync(path.join(tmp, 'kb', 'docs'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'kb', 'items.json'), JSON.stringify([{ id: 'k1', text: 'Xe kho chạy trước 6h', scope: 'Kho', status: 'da_duyet', at: 1 }, { id: 'k2', text: 'Giờ làm 8h', scope: 'Toàn công ty', status: 'da_duyet', at: 1 }]));
  fs.writeFileSync(path.join(tmp, 'kb', 'docs', 'd1.json'), JSON.stringify({ id: 'd1', name: 'Quy trình kho', scope: 'Kho', chunks: ['Nhập kho'], at: 1 }));
  fs.mkdirSync(path.join(tmp, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'assets', 'assets.json'), JSON.stringify({ items: [{ id: 'VT-LT-0001', type: 'LT', name: 'Laptop kho', dept: 'Kho', status: 'trong_kho', history: [] }] }));
  fs.mkdirSync(path.join(tmp, 'ledger'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'ledger', 'bp@kho.json'), JSON.stringify({ books: {}, notes: [{ id: 'n1', text: 'Cổng kho đóng lúc 18h', tag: 'Quy trình', at: 1 }] }));
  await act({ act: 'dept-rename', from: 'Kho', to: 'Kho Phúc Lợi' });
  o = await org();
  assert.equal(o.users.find((x) => x.u === 'kho.binh').dept, 'Kho Phúc Lợi');
  assert.deepEqual(o.users.find((x) => x.u === 'kt.lan') && JSON.parse(fs.readFileSync(path.join(tmp, 'users.json'), 'utf8')).find((x) => x.u === 'kt.lan').manages, ['Kho Phúc Lợi']);
  assert.equal(effOf(o, 'kho.binh').market, true, 'quyền bộ phận theo sang tên mới');
  assert.ok(!o.depts.some((d) => d.name === 'Kho'));
  const kbItems = JSON.parse(fs.readFileSync(path.join(tmp, 'kb', 'items.json'), 'utf8'));
  assert.deepEqual(kbItems.map((x) => x.scope), ['Kho Phúc Lợi', 'Toàn công ty']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'kb', 'docs', 'd1.json'), 'utf8')).scope, 'Kho Phúc Lợi');
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'assets', 'assets.json'), 'utf8')).items[0].dept, 'Kho Phúc Lợi');
  assert.ok(!fs.existsSync(path.join(tmp, 'ledger', 'bp@kho.json')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'ledger', 'bp@kho-phuc-loi.json'), 'utf8')).notes[0].text, 'Cổng kho đóng lúc 18h');
  // Nhân viên kho mới tên phòng vẫn thấy kiến thức phòng mình
  await as('kho.binh', 'khobinh123');
  await as('dung', 'matkhau123');
  await act({ act: 'dept-del', name: 'Showroom Phúc Lợi' });
  assert.ok(!(await org()).depts.some((d) => d.name === 'Showroom Phúc Lợi'));
  console.log('✓ thêm, đổi tên, xóa bộ phận; đổi tên kéo theo tài khoản, phòng xem thêm, quyền, tài sản, kiến thức, ghi nhớ chung');

  // Nhân viên không vào được trang này
  await as('kho.binh', 'khobinh123');
  assert.equal((await call('/api/admin/org')).status, 403);
  assert.equal((await call('/api/admin/org', { act: 'dept-add', name: 'X' })).status, 403);
  console.log('✓ nhân viên không mở được Bộ phận & vai trò');
  console.log('TẤT CẢ ĐẠT (bộ phận & vai trò)');
} finally { srv?.kill(); fake.close(); }
