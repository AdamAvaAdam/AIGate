// Kiểm thử kiểm kê tài sản: quản trị mở đợt, nhân viên tự khai (máy có trong sổ + tài sản khai thêm, ảnh, cam kết),
// quản trị duyệt / sửa / trả lại, ghi sổ, biên bản in, ai chưa nộp, xuất Excel, quyền xem.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-kk-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5708', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {};
let who = 'dung';
async function call(p, body) {
  const r = await fetch('http://127.0.0.1:5708' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie: jar[who] || '', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, ct, j: ct.includes('json') ? await r.json() : null, text: ct.includes('html') ? await r.text() : null, buf: ct.includes('json') || ct.includes('html') ? null : Buffer.from(await r.arrayBuffer()) };
}
const as = async (u, pw) => { who = u; const r = await call('/api/login', { u, pw }); assert.equal(r.status, 200, JSON.stringify(r.j)); };
const item = async (id) => (await call('/api/assets/item?id=' + id)).j.item;
const ok = (r) => assert.equal(r.status, 200, JSON.stringify(r.j));
// Ảnh JPEG nhỏ nhất hợp lệ về dạng (server chỉ kiểm tra loại + cỡ)
const JPG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]).toString('base64');
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', name: 'Nguyễn Tiến Dũng', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  ok(await call('/api/admin/users/bulk', { items: [
    { u: 'nv.a', name: 'Nhân viên A', dept: 'Bán hàng', pw: 'nhanvien1a', createIfMissing: true },
    { u: 'nv.b', name: 'Nhân viên B', dept: 'Kho', pw: 'nhanvien1b', createIfMissing: true },
    { u: 'nv.c', name: 'Nhân viên C', dept: 'Kho', pw: 'nhanvien1c', createIfMissing: true },
  ] }));
  ok(await call('/api/assets/save', { isNew: true, type: 'LT', name: 'Laptop Dell A', serial: 'SN-AAA-111', holder: 'nv.a' })); // VT-LT-0001
  ok(await call('/api/assets/save', { isNew: true, type: 'DT', name: 'Điện thoại A', holder: 'nv.a' })); // VT-DT-0001
  ok(await call('/api/assets/save', { isNew: true, type: 'MI', name: 'Máy in kho', serial: 'PRN-998877' })); // VT-MI-0001 trong kho

  // ---- Mở đợt
  assert.equal((await call('/api/assets/count/start', { name: 'x', all: true })).status, 400, 'tên đợt quá ngắn');
  assert.equal((await call('/api/assets/count/start', { name: 'Kiểm kê cuối năm', users: [] })).status, 400, 'phải có người');
  let r = await call('/api/assets/count/start', { name: 'Kiểm kê cuối năm 2026', deadline: '24/12/2026', users: ['nv.a', 'nv.b'] });
  ok(r); assert.equal(r.j.n, 2); assert.equal(r.j.round.deadline, '2026-12-24');
  assert.equal((await call('/api/assets/count/start', { name: 'Đợt thứ hai', all: true })).status, 400, 'một lúc chỉ một đợt');
  r = await call('/api/assets');
  assert.equal(r.j.kk.round.state, 'mo'); assert.equal(r.j.kk.list.length, 2);
  assert.deepEqual(r.j.kk.list.map((c) => c.state), ['chua_khai', 'chua_khai']);
  const idA = r.j.kk.list.find((c) => c.user.u === 'nv.a').id, idB = r.j.kk.list.find((c) => c.user.u === 'nv.b').id;
  assert.equal(idA, 'KK-2026-0001');
  ok(await call('/api/assets/count/add', { users: ['nv.c', 'nv.a'] }));
  assert.equal((await call('/api/assets/count/add', { users: ['nv.a'] })).status, 400, 'đã có trong đợt');
  console.log('✓ quản trị mở đợt cho người được chọn, thêm người sau, một lúc một đợt');

  // ---- Nhân viên A thấy việc cần làm, khai
  await as('nv.a', 'nhanvien1a');
  r = await call('/api/me'); if (r.j?.assetTodo) assert.ok(r.j.assetTodo.kk >= 1);
  r = await call('/api/assets');
  assert.equal(r.j.kk.mine.length, 1);
  let mine = r.j.kk.mine[0];
  assert.equal(mine.id, idA); assert.deepEqual(mine.held.map((h) => h.id).sort(), ['VT-DT-0001', 'VT-LT-0001']);
  assert.equal(r.j.kk.list, undefined, 'nhân viên không thấy danh sách cả đợt');
  const pv = r.j.pledge.v;
  assert.equal((await call('/api/assets/count/get?id=' + idB)).status, 404, 'không xem biên bản người khác');
  // ảnh
  const ph = await call('/api/assets/count/photo', { id: idA, data: JPG }); ok(ph);
  assert.match(ph.j.photo, /^KK-2026-0001-[a-f0-9]{8}\.jpg$/);
  assert.equal((await call('/api/assets/count/photo', { id: idB, data: JPG })).status, 400, 'không đăng ảnh vào biên bản người khác');
  // nháp
  const lines = [
    { type: 'MB', name: 'iPad bán hàng', brand: 'Apple', model: 'iPad 10', serial: 'IPAD-12345', cond: 'tot', acc: 'Sạc, ốp', photo: ph.j.photo },
    { type: 'KH', name: 'Máy khoan', brand: 'Bosch', cond: 'loi', note: 'Pin yếu' },
    { type: 'MI', name: 'Máy in nhỏ', serial: 'prn 998877', cond: 'tot' },
  ];
  r = await call('/api/assets/count/save', { id: idA, held: [{ id: 'VT-LT-0001', ok: true }], lines });
  ok(r); assert.equal(r.j.record.state, 'nhap'); assert.deepEqual(r.j.record.lines.map((l) => l.n), [1, 2, 3]);
  // nộp: thiếu trả lời máy trong sổ
  r = await call('/api/assets/count/save', { id: idA, held: [{ id: 'VT-LT-0001', ok: true }], lines, submit: true, pledge: pv });
  assert.equal(r.status, 400); assert.match(r.j.error, /VT-DT-0001/);
  // không còn giữ phải có lý do
  const held = [{ id: 'VT-LT-0001', ok: true, cond: 'tot' }, { id: 'VT-DT-0001', ok: false, note: '' }];
  r = await call('/api/assets/count/save', { id: idA, held, lines, submit: true, pledge: pv });
  assert.equal(r.status, 400); assert.match(r.j.error, /lý do/);
  held[1].note = 'Đã trả anh Hùng tháng 10';
  r = await call('/api/assets/count/save', { id: idA, held, lines, submit: true });
  assert.equal(r.status, 400); assert.match(r.j.error, /cam kết/);
  r = await call('/api/assets/count/save', { id: idA, held, lines: [...lines, { type: 'KH', name: '' , serial: 'X1' }], submit: true, pledge: pv });
  assert.equal(r.status, 400, 'dòng thiếu tên'); assert.match(r.j.error, /tên/);
  r = await call('/api/assets/count/save', { id: idA, held, lines: r.status && (await call('/api/assets/count/get?id=' + idA)).j.record.lines, submit: true, pledge: pv });
  ok(r); assert.equal(r.j.record.state, 'cho_duyet'); assert.equal(r.j.record.lines.length, 3); assert.equal(r.j.record.lines[0].photo, ph.j.photo);
  assert.ok(r.j.record.submitAt);
  let html = (await call('/api/assets/kk?id=' + idA)).text;
  assert.match(html, /BIÊN BẢN KIỂM KÊ TÀI SẢN/); assert.match(html, /chờ quản trị duyệt/); assert.match(html, /iPad bán hàng/); assert.match(html, /Không còn giữ/); assert.match(html, /đã đọc và đồng ý lời cam kết này \(bản số 1\)/);
  assert.equal((await call('/api/assets/count/photo?f=' + ph.j.photo)).status, 200);
  console.log('✓ nhân viên khai: máy trong sổ còn/không còn giữ (bắt lý do), tài sản khai thêm có ảnh, phải tích cam kết mới nộp');

  // ---- B: không giữ gì → phải tích "không giữ tài sản nào"
  await as('nv.b', 'nhanvien1b');
  r = await call('/api/assets/count/save', { id: idB, held: [], lines: [], submit: true, pledge: pv });
  assert.equal(r.status, 400); assert.match(r.j.error, /không giữ tài sản nào/);
  ok(await call('/api/assets/count/save', { id: idB, held: [], lines: [], none: true, submit: true, pledge: pv }));
  assert.equal((await call('/api/assets/count/photo?f=' + ph.j.photo)).status, 404, 'B không xem ảnh của A');
  console.log('✓ người không giữ gì nộp được khi tích "không giữ tài sản nào"');

  // ---- Quản trị duyệt A: gợi ý trùng serial với máy in trong kho, gộp; sửa tên → chờ A xác nhận lại
  await as('dung', 'matkhau123');
  r = await call('/api/assets/count/get?id=' + idA); ok(r);
  let rec = r.j.record;
  const prn = rec.lines.find((l) => l.n === 3);
  assert.equal(prn.match.id, 'VT-MI-0001', 'gợi ý trùng serial (bỏ dấu cách, hoa thường)');
  assert.equal((await call('/api/assets/count/review', { id: idA, ok: false, reason: '' })).status, 400, 'trả lại phải có lý do');
  // Gộp vào máy đang của người khác → lỗi
  assert.equal((await call('/api/assets/count/review', { id: idA, ok: true, lines: rec.lines.map((l) => (l.n === 3 ? { ...l, link: 'VT-LT-0001X' } : l)) })).status, 400);
  // Chỉ gộp mã (không sửa chữ) → ghi sổ ngay
  r = await call('/api/assets/count/review', { id: idA, ok: true, lines: rec.lines.map((l) => (l.n === 3 ? { ...l, link: 'VT-MI-0001' } : l.n === 2 ? { ...l, name: 'Máy khoan pin Bosch' } : l)) });
  ok(r); assert.equal(r.j.record.state, 'cho_xac_nhan', 'sửa tên → chờ nhân viên xác nhận lại');
  assert.match(r.j.record.review.changes.join(' '), /Máy khoan: sửa tên: Máy khoan → Máy khoan pin Bosch/);
  assert.equal((await item('VT-MI-0001')).holder, null, 'chưa ghi sổ khi nhân viên chưa xác nhận');
  // B: duyệt luôn (không sửa)
  r = await call('/api/assets/count/review', { id: idB, ok: true }); ok(r); assert.equal(r.j.record.state, 'da_duyet');
  console.log('✓ quản trị thấy gợi ý trùng serial, gộp mã có sẵn; sửa nội dung thì chờ nhân viên xác nhận lại; không sửa thì ghi sổ ngay');

  // ---- A xác nhận bản sửa → ghi sổ
  await as('nv.a', 'nhanvien1a');
  r = await call('/api/assets');
  mine = r.j.kk.mine[0]; assert.equal(mine.state, 'cho_xac_nhan'); assert.ok(mine.review.changes.length);
  assert.equal((await call('/api/assets/count/confirm', { id: idA })).status, 400, 'phải tích cam kết');
  r = await call('/api/assets/count/confirm', { id: idA, pledge: pv }); ok(r);
  assert.equal(r.j.record.state, 'da_duyet');
  const recA = r.j.record;
  const ipad = recA.lines.find((l) => l.n === 1).assetId, khoan = recA.lines.find((l) => l.n === 2).assetId;
  assert.equal(ipad, 'VT-MB-0001'); assert.equal(khoan, 'VT-KH-0001'); assert.equal(recA.lines.find((l) => l.n === 3).assetId, 'VT-MI-0001');
  let x = await item('VT-MB-0001');
  assert.equal(x.holder, 'nv.a'); assert.equal(x.status, 'dang_dung'); assert.equal(x.serial, 'IPAD-12345'); assert.match(x.note, /Phụ kiện: Sạc, ốp/); assert.equal(x.photo, ph.j.photo); assert.equal(x.dept, 'Bán hàng');
  assert.match(x.history[0].text, /Ghi nhận qua kiểm kê KK-2026-0001/);
  x = await item('VT-KH-0001'); assert.equal(x.name, 'Máy khoan pin Bosch'); assert.match(x.note, /Pin yếu/);
  x = await item('VT-MI-0001'); assert.equal(x.holder, 'nv.a'); assert.equal(x.status, 'dang_dung'); assert.match(x.history.at(-1).text, /Kiểm kê KK-2026-0001: Nhân viên A khai đang giữ/);
  x = await item('VT-LT-0001'); assert.equal(x.lastCount.kk, idA); assert.match(x.history.at(-1).text, /xác nhận còn giữ/);
  x = await item('VT-DT-0001'); assert.equal(x.countMissing.kk, idA); assert.equal(x.holder, 'nv.a', 'báo không còn giữ: chưa tự đổi sổ, để quản trị xử lý');
  assert.equal((await call('/api/assets/count/save', { id: idA, held, lines, submit: false })).status, 400, 'đã duyệt thì không sửa');
  html = (await call('/api/assets/kk?id=' + idA)).text;
  assert.doesNotMatch(html, /chờ quản trị duyệt/); assert.match(html, /VT-MB-0001/); assert.match(html, /Duyệt và ghi sổ trên AI nội bộ lúc/); assert.match(html, /xác nhận lại bản đã sửa/); assert.match(html, /Quản trị đã sửa so với bản khai/);
  console.log('✓ nhân viên xác nhận bản sửa → ghi sổ: tài sản mới mang mã VT-…, gộp máy kho, máy cũ ghi lịch sử kiểm kê, máy báo thiếu được đánh dấu');

  // ---- Quản trị: cảnh báo máy báo thiếu, tắt nhắc; ai chưa nộp; trả lại C
  await as('dung', 'matkhau123');
  r = await call('/api/assets');
  assert.deepEqual(r.j.kk.missing.map((m) => m.id), ['VT-DT-0001']);
  assert.deepEqual(r.j.kk.list.map((c) => [c.user.u, c.state]).sort(), [['nv.a', 'da_duyet'], ['nv.b', 'da_duyet'], ['nv.c', 'chua_khai']]);
  ok(await call('/api/assets/count/missing-done', { id: 'VT-DT-0001' }));
  assert.equal((await call('/api/assets')).j.kk.missing.length, 0);
  r = await call('/api/assets/count/remind', {}); ok(r); assert.equal(r.j.people, 1);
  await as('nv.c', 'nhanvien1c');
  const idC = (await call('/api/assets')).j.kk.mine[0].id;
  ok(await call('/api/assets/count/save', { id: idC, lines: [{ type: 'Điện thoại', name: 'Samsung A15', cond: 'hong' }], submit: true, pledge: pv }));
  await as('dung', 'matkhau123');
  r = await call('/api/assets/count/review', { id: idC, ok: false, reason: 'Ghi thêm số IMEI' }); ok(r); assert.equal(r.j.record.state, 'tra_lai');
  await as('nv.c', 'nhanvien1c');
  mine = (await call('/api/assets')).j.kk.mine[0]; assert.equal(mine.state, 'tra_lai'); assert.equal(mine.returned.reason, 'Ghi thêm số IMEI');
  assert.equal(mine.lines[0].type, 'DT');
  ok(await call('/api/assets/count/save', { id: idC, lines: [{ ...mine.lines[0], serial: '350000111222333' }], submit: true, pledge: pv }));
  await as('dung', 'matkhau123');
  ok(await call('/api/assets/count/review', { id: idC, ok: true }));
  x = (await call('/api/assets')).j.items.find((y) => y.name === 'Samsung A15');
  assert.equal(x.status, 'hong'); assert.equal(x.holder, 'nv.c');
  console.log('✓ quản trị thấy ai chưa nộp, nhắc, trả lại kèm lý do; nhân viên sửa nộp lại; máy khai "hỏng" vào sổ là Hỏng');

  // ---- Xuất Excel đợt, đóng đợt
  const rid = (await call('/api/assets')).j.kk.round.id;
  r = await call('/api/assets/count/export?round=' + rid); assert.equal(r.status, 200); assert.ok(r.buf.length > 500);
  ok(await call('/api/assets/count/start', { name: 'Chưa được', all: true }).then((q) => ({ status: q.status === 400 ? 200 : 500, j: q.j })));
  ok(await call('/api/assets/count/add', { users: ['nv.b'] }).then((q) => ({ status: q.status === 400 ? 200 : 500, j: q.j })));
  ok(await call('/api/assets/count/close', {}));
  r = await call('/api/assets'); assert.equal(r.j.kk.open, null); assert.equal(r.j.kk.round.state, 'dong');
  // đợt 2: B chưa nộp rồi đóng → không nộp
  r = await call('/api/assets/count/start', { name: 'Kiểm kê đợt 2', users: ['nv.b'] }); ok(r); assert.equal(r.j.round.id, 'DK-2026-02');
  const idB2 = (await call('/api/assets')).j.kk.list[0].id;
  ok(await call('/api/assets/count/close', {}));
  assert.equal((await call('/api/assets/count/get?id=' + idB2)).j.record.state, 'khong_nop');
  await as('nv.b', 'nhanvien1b');
  assert.equal((await call('/api/assets/count/save', { id: idB2, none: true, submit: true, pledge: pv })).status, 400, 'đợt đóng thì không nộp');
  assert.equal((await call('/api/assets/count/export?round=' + rid)).status, 403);
  assert.equal((await call('/api/assets/count/start', { name: 'Nhân viên mở đợt', all: true })).status, 403);
  console.log('✓ xuất Excel cả đợt, đóng đợt (chưa nộp → Không nộp), nhân viên không mở đợt / xuất được');
  console.log('Tất cả kiểm thử kiểm kê đạt');
} finally {
  srv.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
