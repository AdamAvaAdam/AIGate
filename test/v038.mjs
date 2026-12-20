// Kiểm thử 0.38.0: loại Sim số (số thuê bao, nhà mạng, gói cước) và bàn giao nhiều tài sản cho một người trong một biên bản
// (chọn máy chưa giao + máy người đó đang giữ mà chưa có biên bản + tài sản mới thêm ngay lúc lập).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { typeCode, phoneNumber, carrierName, TYPES, FIELDS } from '../lib/assets.mjs';

assert.equal(TYPES.SI, 'Sim số');
for (const t of ['Sim số', 'sim', 'SIM card', 'Số điện thoại', 'thuê bao', 'SI']) assert.equal(typeCode(t), 'SI', t);
for (const [t, c] of [['Điện thoại', 'DT'], ['Điện thoại kèm sim', 'DT'], ['Laptop', 'LT'], ['Khác', 'KH']]) assert.equal(typeCode(t), c, t);
assert.equal(phoneNumber('0869 587 793'), '0869587793'); assert.equal(phoneNumber('+84 869.587.793'), '0869587793'); assert.equal(phoneNumber('84869587793'), '0869587793');
assert.equal(phoneNumber('869587793'), '0869587793'); assert.equal(phoneNumber(''), ''); assert.equal(phoneNumber('12345'), null); assert.equal(phoneNumber('abc'), null);
assert.equal(carrierName('viettel'), 'Viettel'); assert.equal(carrierName('VINA'), 'Vinaphone'); assert.equal(carrierName('mobifone'), 'MobiFone'); assert.equal(carrierName('Hãng lạ'), null);
for (const k of ['phoneNo', 'carrier', 'plan', 'simOwner']) assert.ok(FIELDS.some(([f]) => f === k), k);
console.log('✓ nhận ra loại Sim số, chuẩn hóa số thuê bao và tên nhà mạng');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v038-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5741', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {};
let who = 'dung';
async function call(p, body) {
  const r = await fetch('http://127.0.0.1:5741' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie: jar[who] || '', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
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
    { u: 'cong', name: 'Phạm Chí Công', dept: 'Bán hàng', pw: 'nhanvien1c', createIfMissing: true },
    { u: 'nv.b', name: 'Nhân viên B', dept: 'Kho', pw: 'nhanvien1b', createIfMissing: true },
  ] });

  // ---- Sim nhập trước đây ở loại Khác, đổi sang Sim số
  let r = await call('/api/assets/save', { isNew: true, type: 'KH', name: 'Sim số', brand: 'Viettel', model: '0869587793', holder: 'cong', id: 'VT-KH-0001' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  r = await call('/api/assets/save', { id: 'VT-KH-0001', type: 'SI', carrier: 'viettel', phoneNo: '0869 587 793', plan: 'ST90', simOwner: 'Công ty' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  let x = await item('VT-KH-0001');
  assert.equal(x.type, 'SI'); assert.equal(x.phoneNo, '0869587793'); assert.equal(x.carrier, 'Viettel'); assert.equal(x.plan, 'ST90'); assert.equal(x.simOwner, 'Công ty');
  assert.match(x.history.at(-1).text, /Loại: Khác → Sim số/); assert.match(x.history.at(-1).text, /Số thuê bao: \(trống\) → 0869 587 793/);
  console.log('✓ sim nhập ở loại Khác đổi sang Sim số được, ghi số thuê bao, nhà mạng, gói cước, đứng tên');

  // Số thuê bao sai dạng hoặc trùng thì không lưu
  r = await call('/api/assets/save', { isNew: true, type: 'Sim số', name: 'Sim dự phòng', phoneNo: '12345' });
  assert.equal(r.status, 400); assert.match(r.j.error, /Số thuê bao không đúng/);
  r = await call('/api/assets/save', { isNew: true, type: 'Sim số', name: 'Sim trùng', phoneNo: '+84869587793' });
  assert.equal(r.status, 400); assert.match(r.j.error, /đã ghi ở VT-KH-0001/);
  r = await call('/api/assets/save', { isNew: true, type: 'Sim số', name: 'Sim Vina kho', carrier: 'vina', phoneNo: '0912000111' });
  assert.equal(r.status, 200); assert.equal(r.j.item.id, 'VT-SI-0001'); assert.equal(r.j.item.carrier, 'Vinaphone');
  console.log('✓ số thuê bao sai dạng hoặc đã có ở tài sản khác thì báo lỗi; sim mới mã VT-SI-…');

  // Máy chưa giao và máy Công đang giữ mà chưa có biên bản
  for (const b of [{ type: 'LT', name: 'Laptop Dell 5420', serial: 'SN-1' }, { type: 'DT', name: 'Samsung A15', imei: '350000000000001' }, { type: 'LT', name: 'MSI 15', holder: 'cong' }]) {
    r = await call('/api/assets/save', { isNew: true, ...b }); assert.equal(r.status, 200, JSON.stringify(r.j));
  }
  // VT-LT-0001 kho, VT-DT-0001 kho, VT-LT-0002 Công giữ (chưa có biên bản)
  r = await call('/api/assets');
  const byId = Object.fromEntries(r.j.items.map((y) => [y.id, y]));
  assert.equal(byId['VT-KH-0001'].noBb, true); assert.equal(byId['VT-LT-0002'].noBb, true); assert.ok(!byId['VT-LT-0001'].noBb);
  assert.equal(r.j.types.SI, 'Sim số');
  console.log('✓ danh sách đánh dấu máy có người giữ mà chưa có biên bản');

  // ---- Bàn giao một lần cho Công: 2 máy chưa giao + 1 sim kho + 2 máy Công đang giữ + 2 tài sản mới
  const base = { kind: 'giao', user: 'cong', day: '2026-12-20', condition: 'Hoạt động bình thường', note: 'Giao đồ nghề bán hàng' };
  r = await call('/api/assets/handover', { ...base, ids: ['VT-LT-0001'], newItems: [{ type: 'SI', name: 'Sim Mobi', phoneNo: '0912000111' }] });
  assert.equal(r.status, 400); assert.match(r.j.error, /Tài sản mới thứ 1: số thuê bao 0912000111 đã ghi ở VT-SI-0001/);
  r = await call('/api/assets/handover', { ...base, ids: ['VT-LT-0001'], newItems: [{ type: 'DT' }, { type: 'LT', serial: 'không tên' }] });
  assert.equal(r.status, 400); assert.match(r.j.error, /Tài sản mới thứ 1: Thiếu tên/, 'dòng chỉ có loại bị bỏ qua, dòng thiếu tên báo lỗi');
  assert.equal((await call('/api/assets')).j.items.length, 5, 'lỗi thì không thêm tài sản mới nào');
  r = await call('/api/assets/handover', { ...base, ids: ['VT-LT-0001'], user: 'nv.b', newItems: [] });
  assert.equal(r.status, 200, 'giao bình thường cho người khác vẫn được'); const bgB = r.j.record.id;
  r = await call('/api/assets/handover', { ...base, ids: ['VT-LT-0001'] });
  assert.equal(r.status, 400); assert.match(r.j.error, /đang chờ xác nhận biên bản/);
  assert.equal((await call('/api/assets/cancel', { id: bgB })).status, 200);

  r = await call('/api/assets/handover', { ...base, ids: ['VT-LT-0001', 'VT-DT-0001', 'VT-SI-0001', 'VT-LT-0002', 'VT-KH-0001'],
    notes: { 'vt-lt-0001': 'kèm sạc, túi', 'VT-DT-0001': 'kèm ốp lưng' },
    newItems: [{ type: 'SI', carrier: 'MobiFone', phoneNo: '0901 234 567', kem: 'sim gắn trong máy Samsung' }, { type: 'MH', name: 'Màn hình LG 24"', serial: 'LG-24-9', brand: 'LG' }] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const bb = r.j.record.id;
  assert.equal(r.j.record.n, 7); assert.equal(r.j.record.state, 'cho_xac_nhan');
  r = await call('/api/assets');
  const rec = r.j.handovers.find((h) => h.id === bb);
  assert.deepEqual(rec.ids.slice(0, 5), ['VT-LT-0001', 'VT-DT-0001', 'VT-SI-0001', 'VT-LT-0002', 'VT-KH-0001']);
  assert.ok(rec.ids.includes('VT-SI-0002') && rec.ids.includes('VT-MH-0001'), 'tài sản mới được cấp mã và vào biên bản');
  x = await item('VT-SI-0002');
  assert.equal(x.name, 'Sim MobiFone 0901 234 567'); assert.equal(x.phoneNo, '0901234567'); assert.equal(x.status, 'cho_xac_nhan'); assert.equal(x.pending, bb);
  assert.match(x.history[0].text, /Thêm vào danh mục lúc lập biên bản bàn giao/);
  x = await item('VT-LT-0002');
  assert.equal(x.holder, 'cong'); assert.equal(x.status, 'cho_xac_nhan'); assert.match(x.history.at(-1).text, /trước đây chưa có biên bản/);
  r = await call('/api/assets/handover', { ...base, ids: ['VT-LT-0002'] });
  assert.equal(r.status, 400, 'máy đang chờ biên bản thì không lập thêm');
  console.log('✓ một biên bản gồm máy chưa giao, máy Công đang giữ chưa có biên bản và 2 tài sản mới (cấp mã ngay)');

  // Bản in: một biên bản, đủ 7 dòng, sim có số thuê bao, ghi riêng từng máy
  r = await call('/api/assets/bb?id=' + bb);
  assert.equal(r.status, 200);
  assert.equal((r.text.match(/<tr><td class="c">/g) || []).length, 7);
  assert.match(r.text, /Số TB 0869 587 793 · Viettel/); assert.match(r.text, /Gói ST90/); assert.match(r.text, /Số TB 0901 234 567 · MobiFone/);
  assert.match(r.text, /kèm sạc, túi/); assert.match(r.text, /kèm ốp lưng/); assert.match(r.text, /sim gắn trong máy Samsung/);
  assert.match(r.text, /IMEI 350000000000001/);
  console.log('✓ bản in một biên bản chung: số thuê bao, nhà mạng, gói cước, IMEI, ghi riêng từng tài sản');

  // ---- Công thấy một biên bản, đồng ý cam kết một lần cho cả 7 tài sản
  await as('cong', 'nhanvien1c');
  r = await call('/api/assets');
  assert.equal(r.j.mine.length, 1); assert.equal(r.j.mine[0].items.length, 7);
  const sim = r.j.mine[0].items.find((y) => y.id === 'VT-KH-0001');
  assert.equal(sim.phoneNo, '0869587793'); assert.equal(r.j.mine[0].items.find((y) => y.id === 'VT-LT-0001').kem, 'kèm sạc, túi');
  assert.ok(!r.j.items.some((y) => 'noBb' in y), 'nhân viên không thấy dấu chưa có biên bản');
  r = await call('/api/assets/answer', { id: bb, ok: true });
  assert.equal(r.status, 400); assert.match(r.j.error, /cam kết/);
  r = await call('/api/assets/answer', { id: bb, ok: true, pledge: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  await as('dung', 'matkhau123');
  r = await call('/api/assets');
  const mineC = r.j.items.filter((y) => y.holder === 'cong');
  assert.equal(mineC.length, 7); assert.ok(mineC.every((y) => y.status === 'dang_dung' && !y.pending && !y.noBb));
  x = await item('VT-LT-0002');
  assert.ok(x.holderSince <= x.history.at(-1).at - 0, 'máy vốn đã ở chỗ Công giữ nguyên ngày giữ từ trước');
  r = await call('/api/assets/bb?id=' + bb);
  assert.match(r.text, /đã đọc và đồng ý lời cam kết này \(bản số 1\)/);
  assert.equal((await call('/api/assets/handover', { ...base, ids: ['VT-LT-0002'] })).j.error, 'VT-LT-0002 đã giao cho Phạm Chí Công theo biên bản ' + bb);
  console.log('✓ Công xác nhận một lần (phải tích cam kết) → cả 7 tài sản có hiệu lực; máy đã có biên bản không lập lại');

  // ---- Báo không đúng: máy chưa giao về kho, máy vốn ở chỗ người nhận thì vẫn ở chỗ họ như cũ
  r = await call('/api/assets/save', { isNew: true, type: 'LT', name: 'Laptop cũ của B', holder: 'nv.b' }); const old = r.j.item.id;
  r = await call('/api/assets/save', { isNew: true, type: 'MI', name: 'Máy in kho' }); const pr = r.j.item.id;
  r = await call('/api/assets/handover', { ...base, user: 'nv.b', ids: [old, pr], newItems: [{ type: 'SI', name: 'Sim B', phoneNo: '0988777666', carrier: 'Viettel' }] });
  assert.equal(r.status, 200, JSON.stringify(r.j)); const bb2 = r.j.record.id;
  await as('nv.b', 'nhanvien1b');
  r = await call('/api/assets/answer', { id: bb2, ok: false, reason: 'thiếu sim' });
  assert.equal(r.status, 200);
  await as('dung', 'matkhau123');
  x = await item(old); assert.equal(x.holder, 'nv.b'); assert.equal(x.status, 'dang_dung'); assert.ok(!x.pending);
  x = await item(pr); assert.equal(x.holder, null); assert.equal(x.status, 'trong_kho');
  x = await item('VT-SI-0003'); assert.equal(x.holder, null); assert.equal(x.status, 'trong_kho', 'tài sản mới vẫn nằm trong sổ, chưa giao');
  assert.equal((await call('/api/assets')).j.items.find((y) => y.id === old).noBb, true, 'vẫn còn nhắc chưa có biên bản');
  // Quản trị hủy cũng vậy
  r = await call('/api/assets/handover', { ...base, user: 'nv.b', ids: [old] }); assert.equal(r.status, 200);
  assert.equal((await call('/api/assets/cancel', { id: r.j.record.id })).status, 200);
  x = await item(old); assert.equal(x.holder, 'nv.b'); assert.equal(x.status, 'dang_dung');
  console.log('✓ báo không đúng / hủy: máy kho về kho, máy vốn ở chỗ người nhận vẫn ở chỗ họ, tài sản mới nằm lại trong sổ');

  // ---- Thu hồi / chuyển máy vẫn như cũ với sim
  r = await call('/api/assets/transfer', { ids: ['VT-KH-0001'], user: 'nv.b' }); assert.equal(r.status, 200, JSON.stringify(r.j));
  r = await call('/api/assets/bb?id=' + r.j.bg.id); assert.match(r.text, /Số TB 0869 587 793/);
  console.log('✓ chuyển sim sang người khác vẫn đi đúng luồng hai biên bản');

  // ---- Nhập Excel có cột sim (đọc theo tên cột), số trùng trong file hoặc trong sổ báo lỗi
  const { Assets } = await import('../lib/assets.mjs');
  const A = new Assets(fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v038x-')));
  const head = ['Loại', 'Tên thiết bị', 'Số thuê bao', 'Nhà mạng', 'Gói cước', 'Đứng tên thuê bao'];
  let im = A.importRows([head, ['Sim số', 'Sim 1', '0869587793', 'viettel', 'ST90', 'Công ty'], ['sim', 'Sim 2', '0869 587 793', 'Vina', '', '']], { by: 'dung', dry: true });
  assert.equal(im.ok, false); assert.match(im.errors[0], /Dòng 3: Số thuê bao 0869587793 đã ghi ở dòng 2/);
  im = A.importRows([head, ['Sim số', 'Sim 1', '0869587793', 'viettel', 'ST90', 'Công ty']], { by: 'dung', dry: false });
  assert.equal(im.added, 1); const s1 = A.all()[0];
  assert.equal(s1.id, 'VT-SI-0001'); assert.equal(s1.carrier, 'Viettel'); assert.equal(s1.plan, 'ST90'); assert.equal(s1.simOwner, 'Công ty');
  im = A.importRows([head, ['Sim số', 'Sim 3', '+84869587793', '', '', '']], { by: 'dung', dry: true });
  assert.match(im.errors[0], /đã ghi ở VT-SI-0001/);
  console.log('✓ nhập Excel có cột Số thuê bao, Nhà mạng, Gói cước, Đứng tên; số trùng báo lỗi');
  console.log('TẤT CẢ ĐẠT (0.38.0: Sim số, bàn giao nhiều tài sản)');
} finally { srv.kill(); }
