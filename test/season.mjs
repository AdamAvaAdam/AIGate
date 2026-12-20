// Kiểm thử lịch mùa vụ theo tỉnh (0.37.0): bảng mặc định đủ 63 tỉnh, tính đang mùa / sắp vào mùa theo tháng
// (kể cả mùa vắt qua Tết dương), câu nhắc gộp tỉnh, quản trị thêm, sửa, xóa, đưa về mặc định, nhân viên chỉ thấy tỉnh của mình.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { PROVINCES } from '../lib/weather.mjs';
import { DEFAULT_ROWS } from '../lib/season-data.mjs';
import { defaultRows, rowStatus, remindersFor, spanMonths, monthsLabel, cleanRow, Season, DEFAULTS, viewFor } from '../lib/season.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

// ---------- 1) bảng mặc định ----------
{
  const rows = defaultRows();
  assert.ok(rows.length >= 126, 'mỗi tỉnh ít nhất 2 dòng');
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length, 'mã dòng không trùng');
  for (const p of PROVINCES) {
    const n = rows.filter((r) => r.prov === p.code).length;
    assert.ok(n >= 2 && n <= 4, `${p.name}: ${n} dòng`);
  }
  for (const r of rows) {
    assert.ok(PROVINCES.some((p) => p.code === r.prov), r.id);
    assert.ok(r.crop && r.from >= 1 && r.from <= 12 && r.to >= 1 && r.to <= 12, r.id);
    assert.ok(!r.url || /^https:\/\//.test(r.url), r.id + ' link https');
    assert.equal(typeof r.sure, 'boolean');
  }
  assert.ok(DEFAULT_ROWS.every((x) => x.length === 9));
  const cf = rows.find((r) => r.prov === 'son-la' && /cà phê/i.test(r.crop));
  assert.ok(cf && cf.from === 10 && cf.to === 1, 'Sơn La có mùa cà phê tháng 10 đến tháng 1');
}

// ---------- 2) tính mùa ----------
{
  const cf = { from: 10, to: 1 }, vai = { from: 5, to: 7 }, nam = { from: 1, to: 12 }, one = { from: 10, to: 10 };
  assert.equal(spanMonths(10, 1), 4); assert.equal(spanMonths(5, 7), 3); assert.equal(spanMonths(1, 12), 12); assert.equal(spanMonths(3, 2), 12);
  assert.equal(monthsLabel(nam), 'quanh năm'); assert.equal(monthsLabel(one), 'tháng 10'); assert.equal(monthsLabel(cf), 'tháng 10 đến 1');
  // đang mùa, vắt qua năm mới: 20/12 còn đến 31/1 năm sau
  assert.deepEqual(rowStatus(cf, '2026-12-20'), { state: 'in', daysLeft: 42, firstMonth: false });
  assert.equal(rowStatus(cf, '2027-01-31').daysLeft, 0);
  assert.equal(rowStatus(cf, '2026-10-01').firstMonth, true);
  // sắp vào mùa: báo trước 21 ngày tính đến ngày 1 của tháng đầu
  assert.deepEqual(rowStatus(cf, '2026-09-10'), { state: 'soon', days: 21 });
  assert.equal(rowStatus(cf, '2026-09-09'), null, 'quá 21 ngày thì chưa nhắc');
  assert.deepEqual(rowStatus(cf, '2026-09-30'), { state: 'soon', days: 1 });
  assert.deepEqual(rowStatus(cf, '2026-09-10', 14), null, 'báo trước 14 ngày');
  assert.deepEqual(rowStatus({ from: 1, to: 3 }, '2026-12-20'), { state: 'soon', days: 12 }, 'mùa tháng 1 năm sau');
  assert.equal(rowStatus(vai, '2026-08-01'), null, 'hết mùa thì thôi');
  assert.equal(rowStatus(nam, '2026-08-01'), null, 'quanh năm không nhắc');
  assert.equal(rowStatus({ from: 2, to: 2 }, '2027-02-28').daysLeft, 0, 'tháng 2 năm thường');
  // câu nhắc gộp tỉnh cùng cây, sắp mùa đứng trước
  const rows = [
    { id: 'a', prov: 'hung-yen', crop: 'Lúa vụ xuân', from: 5, to: 6, sure: true },
    { id: 'b', prov: 'thai-binh', crop: 'Lúa vụ xuân', from: 5, to: 6, sure: false },
    { id: 'c', prov: 'bac-giang', crop: 'Vải thiều', from: 5, to: 7, sure: true },
    { id: 'd', prov: 'dak-lak', crop: 'Hồ tiêu', from: 2, to: 4, sure: true },
    { id: 'e', prov: 'son-la', crop: 'Cà phê', from: 10, to: 1, sure: true },
  ];
  const cfg = { ...DEFAULTS };
  let r = remindersFor(['hung-yen', 'thai-binh', 'bac-giang', 'dak-lak', 'son-la'], rows, cfg, '2026-04-20');
  assert.deepEqual(r.map((x) => x.text), [
    'Hưng Yên và Thái Bình sắp vào mùa lúa vụ xuân, còn khoảng 2 tuần',
    'Bắc Giang sắp vào mùa vải thiều, còn khoảng 2 tuần',
    'Đắk Lắk đang mùa hồ tiêu, đến hết tháng 4',
  ]);
  assert.equal(r[0].tip, DEFAULTS.tipSoon); assert.equal(r[2].tip, DEFAULTS.tipIn);
  r = remindersFor(['hung-yen', 'thai-binh'], rows, { ...cfg, unsure: false }, '2026-04-20');
  assert.deepEqual(r[0].provs, ['hung-yen'], 'tắt dòng chưa chắc thì bỏ Thái Bình');
  r = remindersFor(['son-la'], rows, cfg, '2026-09-26');
  assert.equal(r[0].text, 'Sơn La sắp vào mùa cà phê, còn 5 ngày');
  assert.deepEqual(remindersFor(['ha-noi'], rows, cfg, '2026-04-20'), [], 'tỉnh không có dòng nào thì không nhắc');
  // kiểm tra dòng nhập tay
  assert.throws(() => cleanRow({ prov: 'xx', crop: 'a', from: 1, to: 2 }), /Chưa chọn tỉnh/);
  assert.throws(() => cleanRow({ prov: 'son-la', crop: ' ', from: 1, to: 2 }), /Chưa ghi/);
  assert.throws(() => cleanRow({ prov: 'son-la', crop: 'Ngô', from: 0, to: 2 }), /Tháng/);
  assert.throws(() => cleanRow({ prov: 'son-la', crop: 'Ngô', from: 1, to: 2, url: 'javascript:alert(1)' }), /Link/);
  assert.deepEqual(cleanRow({ prov: 'SON-LA', crop: ' Ngô\nnương ', from: '8', to: '9', sure: 1 }, 'x'), { id: 'x', prov: 'son-la', crop: 'Ngô nương', from: 8, to: 9, note: '', src: '', url: '', sure: true });
}

// ---------- 3) lưu trên máy chủ ----------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mv-'));
  const s = new Season(dir);
  assert.equal(s.rows().length, DEFAULT_ROWS.length, 'lần đầu nạp bảng mặc định');
  const row = s.upsert({ prov: 'son-la', crop: 'Ngô', from: 8, to: 9, sure: true }, 'Dũng');
  assert.match(row.id, /^u[0-9a-f]{10}$/); assert.equal(row.by, 'Dũng');
  s.upsert({ ...row, to: 10 });
  assert.equal(new Season(dir).rows().find((r) => r.id === row.id).to, 10, 'sửa được, đọc lại vẫn còn');
  assert.throws(() => s.upsert({ id: 'khong-co', prov: 'son-la', crop: 'Ngô', from: 1, to: 2 }), /Không thấy/);
  s.remove(row.id); assert.ok(!s.rows().some((r) => r.id === row.id));
  s.remove('m001'); assert.equal(s.rows().length, DEFAULT_ROWS.length - 1);
  assert.equal(s.saveConfig({ leadDays: 14, on: false }).leadDays, 14);
  assert.throws(() => s.saveConfig({ leadDays: 3 }), /7 đến 45/);
  s.reset(); assert.equal(s.rows().length, DEFAULT_ROWS.length, 'về mặc định'); assert.equal(s.config().leadDays, 14, 'giữ cài đặt');
  const v = viewFor(['son-la'], s, Date.UTC(2026, 11, 20, 3));
  assert.equal(v.today, '2026-12-20'); assert.ok(v.calendar[0].rows.length >= 2);
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---------- 4) qua máy chủ ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aig-mv-'));
const src = http.createServer((q, res) => { res.writeHead(404); res.end('{}'); }).listen(0);
await new Promise((r) => src.once('listening', r));
const PORT = '5703';
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT, DATA_DIR: tmp, WEATHER_TEST_BASE: `http://127.0.0.1:${src.address().port}`, WEATHER_TICK_MS: '600000', WEATHER_FIRST_MS: '600000', MARKET_TICK_MS: '600000' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, tok) {
  const r = await fetch(`http://127.0.0.1:${PORT}` + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : { cookie }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && !tok) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/org', { act: 'dept-add', name: 'Bán hàng' });
  await call('/api/admin/users/bulk', { items: [{ u: 'bh1', name: 'Lê Thị Hoa', dept: 'Bán hàng', createIfMissing: true }, { u: 'nv1', name: 'Trần Nam', createIfMissing: true }] });
  const tok = {}; for (const x of ['bh1', 'nv1']) tok[x] = (await call('/api/admin/as', { u: x })).j.token;

  let r = await call('/api/admin/season');
  assert.equal(r.status, 200); assert.equal(r.j.rows.length, DEFAULT_ROWS.length); assert.equal(r.j.provinces.length, 63);
  assert.ok(r.j.rows.every((x) => x.months), 'có nhãn tháng');
  assert.equal((await call('/api/admin/season', undefined, tok.bh1)).status, 403, 'nhân viên không vào bảng quản trị');
  assert.equal((await call('/api/admin/season/row', { prov: 'son-la', crop: 'Ngô', from: 1, to: 2 }, tok.bh1)).status, 403, 'nhân viên không sửa được');
  r = await call('/api/season', undefined, tok.bh1);
  assert.deepEqual(r.j, { on: true, lines: [], calendar: [] }, 'chưa gán tỉnh thì không có nhắc');

  await call('/api/admin/weather/assign', { kind: 'dept', key: 'Bán hàng', codes: ['son-la'] });
  r = await call('/api/season', undefined, tok.bh1);
  assert.deepEqual(r.j.calendar.map((x) => x.code), ['son-la'], 'thấy tỉnh của bộ phận');
  assert.ok(r.j.calendar[0].rows.some((x) => /cà phê/i.test(x.crop)));
  r = await call('/api/season', undefined, tok.nv1);
  assert.deepEqual(r.j.calendar, [], 'người khác không thấy');

  // thêm một dòng đang mùa quanh năm trừ tháng này để chắc chắn có nhắc
  const m = +new Date(Date.now() + 7 * 3600000).toISOString().slice(5, 7);
  r = await call('/api/admin/season/row', { prov: 'son-la', crop: 'Hàng thử', from: m, to: m, note: 'thử', sure: true });
  assert.equal(r.status, 200, JSON.stringify(r.j)); const id = r.j.row.id;
  r = await call('/api/season', undefined, tok.bh1);
  assert.ok(r.j.all.some((x) => x.text.startsWith('Sơn La đang mùa hàng thử')), JSON.stringify(r.j.all));
  assert.ok(r.j.lines.length <= 3);
  r = await call('/api/admin/season/row', { id, prov: 'son-la', crop: 'Hàng thử', from: m % 12 + 1, to: m % 12 + 1, sure: true });
  assert.equal(r.j.view.rows.find((x) => x.id === id).from, m % 12 + 1, 'sửa được');
  assert.equal((await call('/api/admin/season/row', { id: 'khong-co', prov: 'son-la', crop: 'x', from: 1, to: 1 })).status, 404);
  assert.equal((await call('/api/admin/season/row', { prov: 'son-la', crop: 'x', from: 13, to: 1 })).status, 400);
  r = await call('/api/admin/season/delete', { id });
  assert.ok(!r.j.view.rows.some((x) => x.id === id), 'xóa được');
  // tắt nhắc
  await call('/api/admin/season', { on: false });
  assert.deepEqual((await call('/api/season', undefined, tok.bh1)).j, { on: false });
  await call('/api/admin/season', { on: true, leadDays: 14 });
  assert.equal((await call('/api/admin/season')).j.config.leadDays, 14);
  // về mặc định cần xác nhận
  await call('/api/admin/season/delete', { id: 'm001' });
  assert.equal((await call('/api/admin/season/reset', {})).status, 400);
  r = await call('/api/admin/season/reset', { confirm: 'mac-dinh' });
  assert.equal(r.j.view.rows.length, DEFAULT_ROWS.length);
  assert.ok(fs.existsSync(path.join(tmp, 'season', 'season.json')), 'bảng nằm trong thư mục dữ liệu');
  console.log('season: OK');
} finally {
  srv.kill(); src.close(); fs.rmSync(tmp, { recursive: true, force: true });
}
