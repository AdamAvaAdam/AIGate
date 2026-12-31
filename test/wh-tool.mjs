// Thử chương trình trên máy anh (tools/aigate-warehouse/AIGateWarehouse.ps1) với Warehouse giả và AIGate chạy thật.
// Cần PowerShell (pwsh) — biến PWSH chỉ đường dẫn; không có thì bỏ qua.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { whData, startMock } from './fixtures/wh-mock.mjs';

const PWSH = process.env.PWSH || 'pwsh';
if (spawnSync(PWSH, ['-NoProfile', '-Command', '1'], { stdio: 'ignore' }).status !== 0) { console.log('- bỏ qua: không có pwsh'); process.exit(0); }
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SCRIPT = path.join(ROOT, 'tools/aigate-warehouse/AIGateWarehouse.ps1');
const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-whtool-'));
const home = path.join(tmp, 'may-anh'); fs.mkdirSync(home); fs.mkdirSync(path.join(tmp, 'Desktop'));
const data = whData(today);
const mock = await startMock(data);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5751', DATA_DIR: path.join(tmp, 'aigate'), WEATHER_FIRST_MS: '3600000', WEATHER_TICK_MS: '3600000', WEATHER_TEST_BASE: 'http://127.0.0.1:9' }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; srv.stdout.on('data', (d) => { out += d; }); srv.stderr.on('data', (d) => { out += d; });
await new Promise((r) => { const t = setInterval(() => { if (/chạy tại/.test(out)) { clearInterval(t); r(); } }, 50); });
const jar = {}; let who = '';
const call = async (p, b) => { const r = await fetch('http://127.0.0.1:5751' + p, { method: b !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '', 'x-forwarded-host': 'ai.vidu.vn' }, body: b === undefined ? undefined : JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0]; const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, j }; };
// chạy bất đồng bộ: Warehouse giả nằm trong cùng tiến trình này nên không được chặn vòng sự kiện
const ps = (mode) => new Promise((resolve) => {
  const env = { ...process.env, HOME: tmp, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost', POWERSHELL_TELEMETRY_OPTOUT: '1' };
  const c = spawn(PWSH, ['-NoProfile', '-File', SCRIPT, '-Mode', mode, '-Home2', home, '-WarehouseApi', `http://127.0.0.1:${mock.port}/v1`], { env });
  let o = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d));
  const t = setTimeout(() => c.kill(), 240000);
  c.on('close', () => { clearTimeout(t); resolve(o); });
});
const secret = (name, val) => { const r = spawnSync(PWSH, ['-NoProfile', '-Command', `ConvertTo-SecureString '${val}' -AsPlainText -Force | ConvertFrom-SecureString`], { encoding: 'utf8' }); fs.writeFileSync(path.join(home, name + '.khoa'), r.stdout.trim()); };
try {
  const code = fs.readFileSync(path.join(tmp, 'aigate', 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  who = 'dung'; assert.equal((await call('/api/login', { u: 'dung', pw: 'matkhau123' })).status, 200);
  const k = (await call('/api/admin/sales/wh-key', {})).j;
  fs.writeFileSync(path.join(home, 'aigate.txt'), 'http://127.0.0.1:5751');
  secret('aigate', k.token); secret('warehouse', 'sai-khoa-0123456789');
  // khóa Warehouse sai: báo rõ, không gửi gì
  let o = await ps('Run');
  assert.match(o, /Warehouse tu choi khoa \(ma loi 401\)/, o);
  secret('warehouse', 'khoa-warehouse-thu-0123456789');
  // chạy thử: đọc đủ, không gửi, báo cáo ra Desktop
  o = await ps('Dry');
  assert.match(o, /CHAY THU/); assert.match(o, /Khach: doc 2 khach/); assert.match(o, /Don hang tu .*: 12 don/);
  assert.match(o, /Co dong hang: 12 don, chua thay dong hang: 0 don/);
  assert.match(o, /cot OrderRefNo 12, DocNoApp 0, AppOrderId 0/);
  assert.match(o, /DocStatus=4: 11; DocStatus=9: 1; OrderStatus=2: 12/);
  assert.match(o, /Cong no: 321 chung tu con no, 321 khach/, 'KPT-002 đã trả ở lượt sau, lượt cũ hơn lượt đầy đủ không dùng');
  assert.match(o, /Doi chieu thu: khach 0321\.001 no 12,500,000d/);
  const rep = fs.readFileSync(path.join(tmp, 'Desktop', 'ket-qua-warehouse-chay-thu.txt'), 'utf8');
  assert.ok(!/0912345678|0900000000|001234567890|Văn Lâm|số 1 đường/.test(rep), 'báo cáo không có số điện thoại, CCCD, địa chỉ');
  let st = (await call('/api/admin/sales')).j;
  assert.equal(st.wh.last, null, 'chạy thử không gửi gì');
  // chạy thật lần đầu: khách, 6 tháng đơn theo tháng, công nợ
  o = await ps('Run');
  assert.match(o, /AIGate nhan: them 2/, o); assert.match(o, /AIGate nhan cong no 321 khach/);
  st = (await call('/api/admin/sales')).j;
  assert.deepEqual(st.wh.counts, { 4: 11, 9: 1 });
  assert.equal(st.customers.find((c) => c.code === '0321.002').orders, 5);
  const raw = fs.readFileSync(path.join(tmp, 'aigate', 'giaoviec.db')).toString('latin1');
  assert.ok(!/0912345678|0900000000|001234567890/.test(raw), 'máy chủ không nhận số điện thoại, CCCD');
  // anh chọn 9 là đơn hủy; lần chạy sau (7 ngày) bỏ đơn đó; khách vừa sửa mới đọc lại
  await call('/api/admin/sales/wh-cancel', { values: ['9'] });
  o = await ps('Run');
  assert.match(o, /Khach: doc 0 khach vua sua/, o);
  assert.match(o, /Don hang tu .*: 1 don/); assert.match(o, /AIGate nhan 0 don, bo 1 don da huy/);
  st = (await call('/api/admin/sales')).j;
  assert.equal(st.customers.find((c) => c.code === '0321.002').orders, 4);
  assert.ok(fs.readFileSync(path.join(home, 'nhat-ky.txt'), 'utf8').includes('AIGate nhan'));
  assert.ok(!fs.readFileSync(path.join(home, 'nhat-ky.txt'), 'utf8').includes('khoa-warehouse-thu'), 'nhật ký không ghi khóa');
  console.log('✓ chương trình trên máy anh: khóa sai báo rõ; chạy thử không gửi, báo cáo không có số điện thoại; chạy thật gửi khách, đơn 6 tháng, công nợ lượt mới nhất; lần sau chỉ 7 ngày và khách vừa sửa; bỏ đơn hủy');
} finally { srv.kill(); mock.srv.close(); }
