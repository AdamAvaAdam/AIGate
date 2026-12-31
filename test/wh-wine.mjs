// Chạy thử chương trình nền bản Windows (node.exe win-x64 đã cài bằng bộ cài) trên Wine, với Warehouse giả và AIGate thật
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
if (!process.env.WP) { console.log('BỎ QUA (cần Wine: WP=thư mục wine đã cài bộ cài)'); process.exit(0); }
const { whData, startMock } = await import(ROOT + '/test/fixtures/wh-mock.mjs');
const WP = process.env.WP;
const I = path.join(WP, 'drive_c/users/root/AppData/Local/Programs/AIGate Warehouse');
const HOMEW = path.join(WP, 'drive_c/users/root/AppData/Local/AIGateWarehouse');
const ADMIN = path.join(WP, 'drive_c/users/Admin');
fs.mkdirSync(path.join(ADMIN, 'Desktop'), { recursive: true });
const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const mock = await startMock(whData(today));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wwine-'));
const wait = (re, get, ms = 60000) => new Promise((r, j) => { const t0 = Date.now(); const t = setInterval(() => { if (re.test(get())) { clearInterval(t); r(); } else if (Date.now() - t0 > ms) { clearInterval(t); j(Error('hết giờ chờ ' + re + '\n' + get())); } }, 100); });
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5753', DATA_DIR: path.join(tmp, 'aigate'), WEATHER_FIRST_MS: '3600000', WEATHER_TICK_MS: '3600000', WEATHER_TEST_BASE: 'http://127.0.0.1:9' }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; srv.stdout.on('data', (d) => { out += d; }); srv.stderr.on('data', (d) => { out += d; });
await wait(/chạy tại/, () => out);
const jar = {};
const call = async (p, b) => { const r = await fetch('http://127.0.0.1:5753' + p, { method: b !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar.c || '', 'x-forwarded-host': 'ai.vidu.vn' }, body: b === undefined ? undefined : JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar.c = sc.split(';')[0]; const t = await r.text(); try { return JSON.parse(t); } catch { return t; } };
const code = fs.readFileSync(path.join(tmp, 'aigate', 'setup-code.txt'), 'utf8').trim();
await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' }); await call('/api/login', { u: 'dung', pw: 'matkhau123' });
const k = await call('/api/admin/sales/wh-key', {});
fs.mkdirSync(HOMEW, { recursive: true }); fs.writeFileSync(path.join(HOMEW, 'aigate.txt'), 'http://127.0.0.1:5753');
const PORT = 47811;
const env = { HOME: '/root', LANG: 'C.UTF-8', PATH: '/usr/bin:/bin', WINEPREFIX: WP, WINEDEBUG: '-all', AIGW_WH_API: `http://127.0.0.1:${mock.port}/v1`, AIGW_NO_SCHEDULE: '1', AIGW_KEYS_JSON: JSON.stringify({ warehouse: 'khoa-warehouse-thu-0123456789', aigate: k.token }) };
const outFile = path.join(HOMEW, 'chuong-trinh-nen.txt');
function startApp() {
  // giống biểu tượng: node.exe --no-warnings "...\app\main.mjs" serve, đầu ra ghi file
  const fd = fs.openSync(path.join(tmp, 'wine-node.log'), 'a');
  return spawn('wine', [path.join(I, 'node/node.exe'), '--no-warnings', 'C:\\users\\root\\AppData\\Local\\Programs\\AIGate Warehouse\\app\\main.mjs', 'serve'], { env, stdio: ['ignore', fd, fd] });
}
const up = async () => { for (let i = 0; i < 600; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return true; } catch { await new Promise((r) => setTimeout(r, 200)); } } return false; };
let app = startApp();
try {
  assert.ok(await up(), 'chương trình nền không lên: ' + fs.readFileSync(path.join(tmp, 'wine-node.log'), 'utf8'));
  const TOKEN = fs.readFileSync(path.join(HOMEW, 'phien.txt'), 'utf8').trim();
  const local = async (p, b) => { const r = await fetch(`http://127.0.0.1:${PORT}` + p, { method: b !== undefined ? 'POST' : 'GET', headers: { 'x-phien': TOKEN, 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, j, t }; };
  let s = (await local('/api/status')).j;
  console.log('thư mục:', s.data, '| khóa thư mục:', s.lock, '| cảnh báo:', s.warn || 'không', '| khóa WH:', s.whKey);
  assert.equal(s.data, 'C:\\Users\\Admin\\Desktop\\Công việc\\AI Gate');
  assert.ok(fs.existsSync(path.join(ADMIN, 'Desktop', 'Công việc', 'AI Gate', 'warehouse.db')), 'không thấy warehouse.db trong thư mục có dấu');
  const t0 = Date.now();
  assert.equal((await local('/api/sync', {})).status, 202);
  for (let i = 0; i < 600; i++) { await new Promise((r) => setTimeout(r, 200)); s = (await local('/api/status')).j; if (!s.state.running && (s.state.lastOk || s.state.lastError)) break; }
  console.log('lấy số:', s.state.lastError || 'xong', 'sau', ((Date.now() - t0) / 1000).toFixed(1) + 's');
  assert.equal(s.state.lastError, '');
  for (const t of s.tables) console.log('  ', t.label, t.rows, t.full ? 'đủ' : 'CHƯA');
  assert.ok(s.tables.find((t) => t.name === 'wh_sales_orders').rows > 0);
  console.log('đẩy:', s.pushes.map((p) => `${p.kind}: ${p.ok ? 'OK' : 'LỖI'} ${p.text}`).join(' | ') || 'chưa đẩy (tự đẩy tắt)');
  const pr = await local('/api/push', {}); console.log('đẩy tay:', pr.status, (pr.j?.out || [pr.t]).join(' | '));
  assert.equal(pr.status, 200);
  const st = await local('/api/server'); console.log('máy chủ có:', st.status, JSON.stringify(st.j).slice(0, 200));
  // tắt hẳn rồi mở lại (giống cài đè): cùng mã phiên, dữ liệu còn
  app.kill('SIGKILL'); spawn('wineserver', ['-k'], { env }); await new Promise((r) => setTimeout(r, 3000));
  app = startApp(); assert.ok(await up(), 'mở lại không lên');
  assert.equal(fs.readFileSync(path.join(HOMEW, 'phien.txt'), 'utf8').trim(), TOKEN, 'mã phiên đổi sau khi mở lại');
  s = (await local('/api/status')).j; console.log('mở lại: đơn trên máy', s.tables.find((t) => t.name === 'wh_sales_orders').rows);
  // đổi thư mục lưu (đường có dấu khác)
  const mv = await local('/api/folder', { dir: 'C:\\Users\\Admin\\Desktop\\Công việc\\Dữ liệu mới' }); console.log('đổi thư mục:', mv.status, mv.t.slice(0, 100));
  assert.equal(mv.status, 200);
  await new Promise((r) => setTimeout(r, 2500)); app = startApp(); assert.ok(await up());
  s = (await local('/api/status')).j; console.log('sau đổi:', s.data, 'đơn', s.tables.find((t) => t.name === 'wh_sales_orders').rows);
  assert.equal(s.data, 'C:\\Users\\Admin\\Desktop\\Công việc\\Dữ liệu mới');
  console.log('✓ chạy thử trên Wine đạt');
} finally { try { app.kill('SIGKILL'); } catch {} spawn('wineserver', ['-k'], { env }); srv.kill(); mock.close?.(); setTimeout(() => process.exit(0), 1500); }
