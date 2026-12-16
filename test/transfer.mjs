// Kiểm thử chuyển máy A → B (một lần bấm, hai biên bản đi cặp), đề nghị chuyển máy của nhân viên (quản trị duyệt), lời cam kết khi nhận máy.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-transfer-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5707', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {};
let who = 'dung';
async function call(p, body) {
  const r = await fetch('http://127.0.0.1:5707' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie: jar[who] || '', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, j: ct.includes('json') ? await r.json() : null, text: ct.includes('html') ? await r.text() : null };
}
const as = async (u, pw) => { who = u; const r = await call('/api/login', { u, pw }); assert.equal(r.status, 200, JSON.stringify(r.j)); };
const item = async (id) => (await call('/api/assets/item?id=' + id)).j.item;
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', name: 'Nguyễn Tiến Dũng', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  await call('/api/admin/users/bulk', { items: [
    { u: 'nv.a', name: 'Nhân viên A', dept: 'Bán hàng', pw: 'nhanvien1a', createIfMissing: true },
    { u: 'nv.b', name: 'Nhân viên B', dept: 'Kho', pw: 'nhanvien1b', createIfMissing: true },
    { u: 'nv.c', name: 'Nhân viên C', dept: 'Kho', pw: 'nhanvien1c', createIfMissing: true },
  ] });
  for (const [name, holder] of [['Laptop A1', 'nv.a'], ['Laptop A2', 'nv.a'], ['Điện thoại A3', 'nv.a'], ['Laptop kho', '']]) {
    const r = await call('/api/assets/save', { isNew: true, type: /Điện/.test(name) ? 'DT' : 'LT', name, holder });
    assert.equal(r.status, 200, JSON.stringify(r.j));
  }
  // VT-LT-0001 A1, VT-LT-0002 A2 (nv.a), VT-DT-0001 A3 (nv.a), VT-LT-0003 trong kho

  // ---- Lời cam kết: mặc định, quản trị sửa được, có phiên bản
  let r = await call('/api/assets');
  assert.equal(r.j.pledge.v, 1); assert.match(r.j.pledge.text, /^CAM KẾT TRÁCH NHIỆM KHI NHẬN THIẾT BỊ/); assert.match(r.j.pledge.text, /6\. Nếu thiết bị hỏng hoặc mất do lỗi của tôi/);
  assert.equal((await call('/api/assets/pledge', { text: 'ngắn' })).status, 400);
  console.log('✓ lời cam kết mặc định đã có, quản trị không lưu được bản quá ngắn');

  // ---- Quản trị chuyển máy A1 từ A sang B một lần bấm
  assert.equal((await call('/api/assets/transfer', { ids: ['VT-LT-0003'], user: 'nv.b' })).status, 400, 'máy chưa giao ai thì dùng Cấp phát');
  assert.equal((await call('/api/assets/transfer', { ids: ['VT-LT-0001'], user: 'nv.a' })).status, 400, 'không chuyển cho chính người đang giữ');
  assert.equal((await call('/api/assets/transfer', { ids: ['VT-LT-0001', 'VT-LT-0003'], user: 'nv.b' })).status, 400);
  r = await call('/api/assets/transfer', { ids: ['VT-LT-0001'], user: 'nv.b', condition: 'Bình thường, có sạc', day: '2026-12-16' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.th.id, 'TH-2026-0001'); assert.equal(r.j.bg.id, 'BG-2026-0002'); assert.equal(r.j.th.link, 'BG-2026-0002'); assert.equal(r.j.th.user.u, 'nv.a'); assert.equal(r.j.bg.user.u, 'nv.b');
  let x = await item('VT-LT-0001');
  assert.equal(x.holder, 'nv.a', 'chưa đủ hai bên xác nhận thì máy vẫn ở chỗ A'); assert.equal(x.status, 'dang_dung'); assert.equal(x.pending, 'TH-2026-0001'); assert.equal(x.pendingTo.u, 'nv.b');
  assert.match(x.history.at(-1).text, /Lập chuyển máy từ Nhân viên A sang Nhân viên B: TH-2026-0001 .* \+ BG-2026-0002/);
  assert.equal((await call('/api/assets/handover', { kind: 'thu', ids: ['VT-LT-0001'] })).status, 400, 'đang chuyển thì không lập biên bản khác');
  let bb = (await call('/api/assets/bb?id=BG-2026-0002')).text;
  assert.match(bb, /Chuyển máy:<\/b> từ Ông\/Bà Nhân viên A sang Ông\/Bà Nhân viên B/); assert.match(bb, /TH-2026-0001/); assert.match(bb, /CAM KẾT TRÁCH NHIỆM KHI NHẬN THIẾT BỊ/); assert.match(bb, /chưa xác nhận đồng ý lời cam kết/);
  assert.match((await call('/api/assets/bb?id=TH-2026-0001')).text, /về kho và giao tiếp cho Ông\/Bà <b>Nhân viên B/);
  console.log('✓ quản trị bấm chuyển máy: lập cặp thu hồi + bàn giao, máy vẫn ở chỗ A tới khi đủ xác nhận');

  // B xác nhận trước: phải tích cam kết
  await as('nv.b', 'nhanvien1b');
  r = await call('/api/assets');
  assert.deepEqual(r.j.mine.map((h) => h.id), ['BG-2026-0002']); assert.equal(r.j.mine[0].transfer.from.name, 'Nhân viên A');
  assert.ok(r.j.people.some((p) => p.u === 'nv.a') && !r.j.people.some((p) => p.u === 'nv.b'), 'nhân viên thấy danh sách người nhận (trừ mình)');
  assert.equal(r.j.users, undefined);
  assert.match((await call('/api/assets/answer', { id: 'BG-2026-0002', ok: true })).j.error, /cam kết/);
  r = await call('/api/assets/answer', { id: 'BG-2026-0002', ok: true, pledge: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.record.state, 'cho_ben_kia'); assert.equal(r.j.record.pledge.v, 1);
  assert.equal((await call('/api/assets/answer', { id: 'BG-2026-0002', ok: true, pledge: 1 })).status, 400, 'không xác nhận 2 lần');
  await as('dung', 'matkhau123');
  x = await item('VT-LT-0001');
  assert.equal(x.holder, 'nv.a', 'B đã xác nhận nhưng A chưa → máy vẫn tính ở A');
  // A xác nhận đã trả → đủ hai bên → máy sang B
  await as('nv.a', 'nhanvien1a');
  r = await call('/api/assets'); assert.deepEqual(r.j.mine.map((h) => h.id), ['TH-2026-0001']);
  r = await call('/api/assets/answer', { id: 'TH-2026-0001', ok: true });
  assert.equal(r.j.record.state, 'da_xac_nhan');
  await as('dung', 'matkhau123');
  x = await item('VT-LT-0001');
  assert.equal(x.holder, 'nv.b'); assert.equal(x.status, 'dang_dung'); assert.equal(x.dept, 'Kho'); assert.equal(x.pending, null); assert.equal(x.pendingTo, null); assert.ok(x.holderSince > 0);
  const h = x.history.map((y) => y.text);
  assert.match(h.at(-2), /Nhân viên A xác nhận đã trả \(TH-2026-0001\) → về kho/); assert.match(h.at(-1), /Nhân viên B xác nhận đã nhận \(BG-2026-0002\), đồng ý cam kết bản 1/);
  bb = (await call('/api/assets/bb?id=BG-2026-0002')).text;
  assert.match(bb, /Nhân viên B đã đọc và đồng ý lời cam kết này \(bản số 1\)/); assert.doesNotMatch(bb, /chưa có hiệu lực/);
  r = await call('/api/assets'); assert.equal(r.j.handovers.find((y) => y.id === 'TH-2026-0001').state, 'da_xac_nhan');
  console.log('✓ hai bên xác nhận (thứ tự nào cũng được) → máy về kho từ A rồi sang B, lịch sử ghi hai lượt, biên bản in lời cam kết đã đồng ý');

  // ---- Chuyển tiếp B → C; C báo không đúng → cả cặp mất hiệu lực, máy ở nguyên chỗ B
  r = await call('/api/assets/transfer', { ids: ['VT-LT-0001'], user: 'nv.c', condition: 'Bình thường' });
  const [th2, bg2] = [r.j.th.id, r.j.bg.id];
  await as('nv.b', 'nhanvien1b'); await call('/api/assets/answer', { id: th2, ok: true });
  await as('nv.c', 'nhanvien1c');
  r = await call('/api/assets/answer', { id: bg2, ok: false, reason: 'Màn hình bị nứt góc' });
  assert.equal(r.j.record.state, 'tu_choi');
  await as('dung', 'matkhau123');
  x = await item('VT-LT-0001');
  assert.equal(x.holder, 'nv.b'); assert.equal(x.status, 'dang_dung'); assert.equal(x.pending, null); assert.equal(x.pendingTo, null);
  assert.match(x.history.at(-1).text, /Màn hình bị nứt góc .* máy vẫn ở chỗ Nhân viên B/);
  r = await call('/api/assets');
  assert.equal(r.j.handovers.find((y) => y.id === th2).state, 'huy'); assert.deepEqual(r.j.alerts.map((y) => y.id), [bg2]);
  assert.match((await call('/api/assets/bb?id=' + th2)).text, /BIÊN BẢN ĐÃ HỦY/);
  await call('/api/assets/seen', { id: bg2 });
  console.log('✓ một bên báo không đúng → cả cặp mất hiệu lực, máy ở nguyên chỗ người đang giữ, quản trị được báo');

  // ---- Quản trị hủy chuyển đang chờ (lập nhầm)
  r = await call('/api/assets/transfer', { ids: ['VT-LT-0001'], user: 'nv.c' });
  assert.equal((await call('/api/assets/cancel', { id: r.j.bg.id })).j.record.state, 'huy');
  r = await call('/api/assets'); assert.equal(r.j.handovers.find((y) => y.id === r.j.handovers[0].link)?.state, 'huy');
  x = await item('VT-LT-0001'); assert.equal(x.holder, 'nv.b'); assert.equal(x.pending, null);
  console.log('✓ hủy một biên bản của cặp thì hủy cả cặp');

  // ---- Nhân viên đề nghị chuyển máy → quản trị duyệt
  await as('nv.a', 'nhanvien1a');
  assert.equal((await call('/api/assets/request', { ids: ['VT-LT-0001'], user: 'nv.c', note: 'đổi máy' })).status, 400, 'không đề nghị chuyển máy người khác giữ');
  assert.equal((await call('/api/assets/request', { ids: ['VT-LT-0002'], user: 'nv.c', note: '' })).status, 400, 'phải ghi lý do');
  r = await call('/api/assets/request', { ids: ['VT-LT-0002', 'VT-DT-0001'], user: 'nv.c', note: 'Chuyển sang kho làm, để máy cho bạn C' });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.request.id, 'YC-2026-0001'); assert.equal(r.j.request.state, 'cho_duyet');
  assert.equal((await call('/api/assets/request', { ids: ['VT-LT-0002'], user: 'nv.b', note: 'thử lại' })).status, 400, 'đang có đề nghị chờ duyệt');
  x = await item('VT-LT-0002'); assert.equal(x.holder, 'nv.a'); assert.equal(x.pending ?? null, null, 'đề nghị chưa phải biên bản');
  assert.equal((await call('/api/assets/request/decide', { id: 'YC-2026-0001', ok: true })).status, 403, 'nhân viên không tự duyệt');
  assert.equal((await call('/api/assets/transfer', { ids: ['VT-LT-0002'], user: 'nv.c' })).status, 403, 'nhân viên không chuyển thẳng');
  await as('dung', 'matkhau123');
  assert.equal((await call('/api/me/usage')).j.assetTodo.admin, 1, 'quản trị thấy có đề nghị chờ duyệt');
  r = await call('/api/assets'); assert.deepEqual(r.j.requests.map((y) => y.id), ['YC-2026-0001']);
  r = await call('/api/assets/request/decide', { id: 'YC-2026-0001', ok: true, condition: 'Bình thường' });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.request.state, 'da_duyet');
  const { th: th3, bg: bg3 } = r.j.request.decided;
  x = await item('VT-DT-0001'); assert.equal(x.pending, th3); assert.equal(x.pendingTo.u, 'nv.c');
  assert.match((await call('/api/assets/bb?id=' + bg3)).text, /theo đề nghị YC-2026-0001/);
  await as('nv.a', 'nhanvien1a'); assert.equal((await call('/api/assets/answer', { id: th3, ok: true })).j.record.state, 'cho_ben_kia');
  await as('nv.c', 'nhanvien1c'); assert.equal((await call('/api/assets/answer', { id: bg3, ok: true, pledge: 1 })).j.record.state, 'da_xac_nhan');
  await as('dung', 'matkhau123');
  x = await item('VT-DT-0001'); assert.equal(x.holder, 'nv.c'); assert.equal(x.dept, 'Kho');
  console.log('✓ nhân viên đề nghị chuyển → quản trị duyệt mới thành cặp biên bản; nhân viên không tự chuyển, không tự duyệt');

  // Từ chối / rút đề nghị
  await as('nv.c', 'nhanvien1c');
  r = await call('/api/assets/request', { ids: ['VT-DT-0001'], user: 'nv.b', note: 'Trả lại cho B' });
  const yc2 = r.j.request.id;
  assert.equal((await call('/api/assets/request/cancel', { id: yc2 })).j.request.state, 'huy');
  r = await call('/api/assets/request', { ids: ['VT-DT-0001'], user: 'nv.b', note: 'Trả lại cho B' });
  const yc3 = r.j.request.id;
  await as('dung', 'matkhau123');
  assert.equal((await call('/api/assets/request/decide', { id: yc3, ok: false })).status, 400, 'không duyệt phải ghi lý do');
  assert.equal((await call('/api/assets/request/decide', { id: yc3, ok: false, reason: 'C vẫn cần máy tới cuối tháng' })).j.request.state, 'tu_choi');
  await as('nv.c', 'nhanvien1c');
  r = await call('/api/assets'); assert.equal(r.j.requests.find((y) => y.id === yc3).decided.reason, 'C vẫn cần máy tới cuối tháng');
  assert.ok(!r.j.requests.some((y) => y.from.u !== 'nv.c'), 'nhân viên chỉ thấy đề nghị của mình');
  console.log('✓ rút đề nghị, quản trị không duyệt kèm lý do để nhân viên biết');

  // ---- Người đang giữ đã nghỉ (TK khóa): phần trả có hiệu lực ngay, chỉ chờ người nhận
  await as('dung', 'matkhau123');
  await call('/api/admin/users', { u: 'nv.c', active: false });
  r = await call('/api/assets/transfer', { ids: ['VT-LT-0002'], user: 'nv.b' });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.th.state, 'cho_ben_kia');
  await as('nv.b', 'nhanvien1b'); assert.equal((await call('/api/assets/answer', { id: r.j.bg.id, ok: true, pledge: 1 })).j.record.state, 'da_xac_nhan');
  await as('dung', 'matkhau123');
  x = await item('VT-LT-0002'); assert.equal(x.holder, 'nv.b');
  assert.match((await call('/api/assets/bb?id=' + r.j.th.id)).text, /Không xác nhận được: người trả đã nghỉ việc/);
  assert.deepEqual((await call('/api/assets')).j.orphans.map((o) => o.id), ['VT-DT-0001']);
  console.log('✓ chuyển máy từ người đã nghỉ: chỉ cần người nhận xác nhận');

  // ---- Sửa lời cam kết: bản mới có số mới; ai đang mở bản cũ phải tải lại; biên bản cũ giữ nguyên lời đã đồng ý
  r = await call('/api/assets/pledge', { text: 'CAM KẾT KHI NHẬN MÁY\n1. Giữ gìn máy cẩn thận.\n2. Hỏng, mất báo ngay cho anh Dũng.' });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.pledge.v, 2);
  r = await call('/api/assets/handover', { kind: 'giao', ids: ['VT-LT-0003'], user: 'nv.b' });
  await as('nv.b', 'nhanvien1b');
  assert.match((await call('/api/assets/answer', { id: r.j.record.id, ok: true, pledge: 1 })).j.error, /vừa được cập nhật/);
  assert.equal((await call('/api/assets/answer', { id: r.j.record.id, ok: true, pledge: 2 })).j.record.state, 'da_xac_nhan');
  assert.match((await call('/api/assets/bb?id=' + r.j.record.id)).text, /báo ngay cho anh Dũng[\s\S]*bản số 2/);
  assert.match((await call('/api/assets/bb?id=BG-2026-0002')).text, /6\. Nếu thiết bị hỏng hoặc mất[\s\S]*bản số 1/, 'biên bản cũ giữ đúng lời đã đồng ý');
  console.log('✓ sửa lời cam kết: bản mới có số mới, biên bản cũ giữ nguyên lời đã đồng ý');
} finally { srv.kill(); }
console.log('TẤT CẢ ĐẠT (chuyển máy, đề nghị, cam kết)');
