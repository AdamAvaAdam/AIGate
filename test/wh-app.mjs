// Chương trình mới trên máy anh (tools/aigate-warehouse/app, Node + SQLite): chép đủ Warehouse về máy, bảng điều khiển,
// chọn loại đẩy lên AIGate, xem và xóa trên máy chủ. Chạy với Warehouse giả và AIGate thật.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { whData, startMock } from './fixtures/wh-mock.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-whapp-'));
const data = whData(today);
const mock = await startMock(data);
const wait = (re, get) => new Promise((r) => { const t = setInterval(() => { if (re.test(get())) { clearInterval(t); r(); } }, 50); });
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5752', DATA_DIR: path.join(tmp, 'aigate'), WEATHER_FIRST_MS: '3600000', WEATHER_TICK_MS: '3600000', WEATHER_TEST_BASE: 'http://127.0.0.1:9' }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; srv.stdout.on('data', (d) => { out += d; }); srv.stderr.on('data', (d) => { out += d; });
await wait(/chạy tại/, () => out);
const jar = {}; let who = '';
const call = async (p, b) => { const r = await fetch('http://127.0.0.1:5752' + p, { method: b !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '', 'x-forwarded-host': 'ai.vidu.vn' }, body: b === undefined ? undefined : JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0]; const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, j }; };
const code = fs.readFileSync(path.join(tmp, 'aigate', 'setup-code.txt'), 'utf8').trim();
await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
who = 'dung'; await call('/api/login', { u: 'dung', pw: 'matkhau123' });
const k = (await call('/api/admin/sales/wh-key', {})).j;
const home = path.join(tmp, 'may-anh'), dataDir = path.join(tmp, 'Công việc', 'Warehouse');
fs.mkdirSync(home); fs.writeFileSync(path.join(home, 'aigate.txt'), 'http://127.0.0.1:5752');
const PORT = 47899;
const app = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'tools/aigate-warehouse/app/main.mjs'), 'serve'], { env: { ...process.env, AIGW_HOME: home, AIGW_DATA: dataDir, AIGW_WH_API: `http://127.0.0.1:${mock.port}/v1`, AIGW_PORT: String(PORT), AIGW_NO_SCHEDULE: '1', AIGW_KEYS_JSON: JSON.stringify({ warehouse: 'khoa-warehouse-thu-0123456789', aigate: k.token }) }, stdio: ['ignore', 'pipe', 'pipe'] });
let aout = ''; app.stdout.on('data', (d) => { aout += d; }); app.stderr.on('data', (d) => { aout += d; });
try {
  await wait(/Bảng điều khiển/, () => aout);
  const TOKEN = fs.readFileSync(path.join(home, 'phien.txt'), 'utf8').trim();
  const local = async (p, b, h = {}) => { const r = await fetch(`http://127.0.0.1:${PORT}` + p, { method: b !== undefined ? 'POST' : 'GET', headers: { 'x-phien': TOKEN, 'content-type': 'application/json', ...h }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, j, t }; };
  // an toàn: không có mã phiên thì không đọc được; tên máy khác (trang web lạ trỏ tên miền về 127.0.0.1) bị chặn
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/status`)).status, 401);
  assert.equal((await local('/api/status', undefined, { 'x-phien': 'sai'.repeat(15) })).status, 401);
  const http = await import('node:http');
  const badHost = await new Promise((r) => http.get({ host: '127.0.0.1', port: PORT, path: '/api/status', headers: { host: 'ke-xau.vn:' + PORT, 'x-phien': TOKEN } }, (res) => { res.resume(); r(res.statusCode); }));
  assert.equal(badHost, 403);
  assert.match((await local('/')).t, /AIGate Warehouse/);
  // lấy số: chép đủ về máy, rồi đẩy loại đã tick
  assert.equal((await local('/api/sync', {})).status, 202);
  for (let i = 0; i < 200; i++) { await new Promise((r) => setTimeout(r, 100)); const s = (await local('/api/status')).j; if (!s.state.running && s.state.lastOk) break; }
  let s = (await local('/api/status')).j;
  assert.equal(s.state.lastError, '', aout);
  const rows = Object.fromEntries(s.tables.map((t) => [t.name, t.rows]));
  assert.equal(rows.wh_sales_orders, 12); assert.equal(rows.wh_sales_order_details, 12); assert.equal(rows.wh_customers, 2); assert.equal(rows.wh_products, 3); assert.equal(rows.wh_customer_debt_reports, data.wh_customer_debt_reports.length);
  assert.ok(s.pushes.every((p) => p.ok), JSON.stringify(s.pushes));
  // trên máy: lưu đủ (cả số điện thoại, địa chỉ), không lưu CCCD
  const db = new DatabaseSync(path.join(dataDir, 'warehouse.db'), { readOnly: true });
  const c1 = db.prepare('SELECT * FROM wh_customers WHERE CustomerCode = ?').get('0321.001');
  assert.equal(c1.Phone, '0912345678'); assert.equal(c1.AddressFull, 'Văn Lâm, Hưng Yên'); assert.ok(!('IdCardMember' in c1), 'không lưu CCCD');
  db.close();
  // trên máy chủ: chỉ có cái đã đẩy, không có số điện thoại, CCCD
  const raw = fs.readFileSync(path.join(tmp, 'aigate', 'giaoviec.db')).toString('latin1');
  assert.ok(!/0912345678|0900000000|001234567890/.test(raw));
  let st = (await call('/api/admin/sales')).j;
  assert.equal(st.customers.find((c) => c.code === '0321.001').orders, 7);
  assert.ok(st.wh.debts && st.wh.debts.debtors > 0);
  // xem bảng trên máy, tìm được
  const r = (await local('/api/rows?t=wh_customers&q=Minh')).j;
  assert.equal(r.total, 1); assert.ok(r.cols.includes('Phone'));
  // bảng điều khiển xem máy chủ đang có gì
  let sv = (await local('/api/server')).j;
  const mon = sv.months.filter((m) => m.wh).map((m) => m.ym);
  assert.ok(mon.length >= 2); assert.equal(sv.customers.wh, 2); assert.ok(sv.debts.customers > 0);
  // gửi lệnh xóa: một tháng đơn, rồi công nợ
  const del = (await local('/api/server/delete', { what: 'orders', months: [mon[0]] })).j;
  assert.ok(del.orders > 0);
  sv = (await local('/api/server')).j;
  assert.equal(sv.months.find((m) => m.ym === mon[0])?.wh || 0, 0);
  assert.equal((await local('/api/server/delete', { what: 'debts' })).j.debts, 1);
  assert.equal((await local('/api/server')).j.debts, null);
  // bỏ tick công nợ: lần đẩy sau không gửi công nợ; đơn gửi lại đủ 6 tháng vì vừa xóa
  await local('/api/config', { push: { debts: false } });
  const pr = (await local('/api/push', {})).j;
  assert.ok(!pr.out.some((t) => /Công nợ/.test(t)), pr.out.join(' | '));
  sv = (await local('/api/server')).j;
  assert.equal(sv.debts, null); assert.ok(sv.months.find((m) => m.ym === mon[0])?.wh > 0, 'đơn tháng đã xóa được gửi lại');
  // chọn nhân viên: chỉ đẩy của LUONG; trên máy vẫn đủ; AIGate bỏ đơn của HUYEN1 (đổi người nên cho phép bỏ)
  s = (await local('/api/status')).j;
  assert.deepEqual(s.staff.map((x) => x.code).sort(), ['HUYEN1', 'LUONG']);
  await local('/api/config', { staff: ['LUONG'], push: { debts: true } });
  const pr2 = (await local('/api/push', {})).j;
  assert.ok(!pr2.out.some((t) => /GIỮ/.test(t)), pr2.out.join(' | '));
  sv = (await local('/api/server')).j;
  st = (await call('/api/admin/sales')).j;
  assert.equal(st.customers.find((c) => c.code === '0321.002').orders, 0, 'đơn của nhân viên bị bỏ tick mất trên AIGate');
  assert.equal(st.customers.find((c) => c.code === '0321.001').orders, 7);
  assert.equal(sv.debts.customers, 1, 'công nợ chỉ còn khách của người được chọn');
  const db2 = new DatabaseSync(path.join(dataDir, 'warehouse.db'), { readOnly: true });
  assert.equal(db2.prepare("SELECT count(*) n FROM wh_sales_orders WHERE SalesStaffCode = 'HUYEN1'").get().n, 5, 'trên máy vẫn đủ');
  db2.close();
  assert.ok(!fs.readFileSync(path.join(home, 'nhat-ky.txt'), 'utf8').includes('khoa-warehouse-thu'), 'nhật ký không ghi khóa');
  // đổi thư mục lưu: chép đủ sang chỗ mới, khởi động lại đọc chỗ mới, chỗ cũ giữ nguyên
  const newDir = path.join(tmp, 'Công việc', 'AI Gate');
  const mv = await local('/api/folder', { dir: newDir });
  assert.equal(mv.status, 200, mv.t);
  await new Promise((r) => app.on('exit', r));
  assert.ok(fs.existsSync(path.join(newDir, 'warehouse.db')) && fs.existsSync(path.join(dataDir, 'warehouse.db')));
  const app2 = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'tools/aigate-warehouse/app/main.mjs'), 'serve'], { env: { ...process.env, AIGW_HOME: home, AIGW_WH_API: `http://127.0.0.1:${mock.port}/v1`, AIGW_PORT: String(PORT), AIGW_NO_SCHEDULE: '1', AIGW_KEYS_JSON: '{}' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let a2 = ''; app2.stdout.on('data', (d) => { a2 += d; });
  try {
    await wait(/Bảng điều khiển/, () => a2);
    const s2 = (await local('/api/status')).j;
    const ns = await local('/api/sync', {}); assert.equal(ns.status, 400); assert.match(ns.t, /Chưa có khóa Warehouse/); assert.equal(s2.whKey, 'none');
    assert.equal(s2.data, newDir); assert.equal(s2.tables.find((t) => t.name === 'wh_sales_orders').rows, 12);
  } finally { app2.kill(); }
  console.log('✓ chương trình trên máy anh: chép đủ Warehouse vào SQLite (có số điện thoại, không CCCD), bảng điều khiển chỉ mở trên máy với mã phiên, chọn loại đẩy, xem máy chủ đang có gì, xóa từng tháng đơn hoặc công nợ, chỉ đẩy của nhân viên được chọn, đổi thư mục lưu');
} finally { app.kill(); srv.kill(); mock.srv.close(); }
