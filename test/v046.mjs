// 0.46.0: dữ liệu Giao việc chuyển sang SQLite một file (DATA_DIR/giaoviec.db).
// Kiểm: tự chép dữ liệu file JSON của 0.45.0 sang, không mất gì, giữ file cũ; 30 người ghi kết quả gọi cùng lúc;
// sao lưu chụp SQLite an toàn khi đang chạy; khôi phục từ bản chụp.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { Sales, parseSalesPaste, parseCustomerList } from '../lib/sales.mjs';
import { Calls } from '../lib/calltasks.mjs';
import { SqlStore } from '../lib/gvstore.mjs';
import { makeBackup, decryptBackup, deriveKey } from '../lib/backup.mjs';

let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { console.log('BỎ QUA (Node.js chưa có node:sqlite)'); process.exit(0); }

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v046-'));
const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const ago = (n) => { const d = new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10); return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4); };
const T = '\t', row = (...c) => c.join(T) + T + T + T, fmt = (n) => n.toLocaleString('de-DE');

// Báo cáo mẫu: 30 nhân viên, mỗi người một đại lý lấy đều 12 ngày một lần
let seq = 1; const lines = []; let tq = 0, tn = 0;
for (let i = 1; i <= 30; i++) for (const n of [66, 54, 42, 30, 18]) {
  const so = `SO12/26-${String(seq++).padStart(5, '0')}`, p = 4350000;
  tq += 1; tn += p;
  lines.push(row('', '', `Đơn hàng: ${so}`, '', '', '', '', 1, '', fmt(p), fmt(p) + '.00'));
  lines.push(row(so, ago(n), `Điện Máy Mẫu Số ${i} HY`, `Nhân Viên Số ${i}`, 'PL', 'Tủ lạnh Toshiba GR-RT234WE-PMV(52)', 'Chiếc', 1, fmt(p) + '.00', fmt(p), fmt(p) + '.00'));
}
lines.push(row('', '', 'Tổng cộng:', '', '', '', '', tq, '', fmt(tn), fmt(tn) + '.00'));
const paste = lines.join('\n');

// 1) Dữ liệu kiểu 0.45.0 (file JSON) có sẵn trong thư mục dữ liệu
{
  const s = new Sales(path.join(tmp, 'sales'));
  s.importCustomers(parseCustomerList(['Mã điểm\tTên điểm\tĐịa chỉ\tKinh độ\tVĩ độ', ...Array.from({ length: 30 }, (_, i) => `0321.${100 + i}\tĐiện Máy Mẫu Số ${i + 1} HY\t\t106.0\t20.6`)].join('\n')));
  s.ingest(parseSalesPaste(paste), { by: 'dung' });
  for (let i = 1; i <= 30; i++) s.setStaff(`nhan vien so ${i}`, `nv${i}`);
  const c = new Calls(path.join(tmp, 'calls'));
  c.saveDay('nv1', '2026-12-29', { day: '2026-12-29', items: [{ id: '0321.100', name: 'Điện Máy Mẫu Số 1 HY', done: true, note: 'ghi chú cũ của bản 0.45.0' }] });
  c.saveLog('nv1', { '0321.100': [{ day: '2026-12-29', result: 'bao_gia', note: 'ghi chú cũ của bản 0.45.0' }] });
  assert.equal(s.customers().filter((x) => x.owner).length, 30);
}

const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5746', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'pipe'] });
let errOut = ''; srv.stderr.on('data', (d) => { errOut += d; });
let out = ''; srv.stdout.on('data', (d) => { out += d; });
await new Promise((r) => { const t = setInterval(() => { if (/chạy tại/.test(out)) { clearInterval(t); r(); } }, 50); });
const jar = {}; let who = '';
const call = async (p, b, as) => { const w = as ?? who; const r = await fetch('http://127.0.0.1:5746' + p, { method: b !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[w] || '' }, body: b === undefined ? undefined : JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[w] = sc.split(';')[0]; const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, j, text: t }; };
try {
  assert.match(out + errOut, /chuyển dữ liệu file sang SQLite: 150 đơn, 30 khách, 30 người giữ, 1 ngày việc của 1 người/);
  assert.ok(!/ExperimentalWarning/.test(errOut), 'không in cảnh báo SQLite thử nghiệm');
  assert.ok(fs.existsSync(path.join(tmp, 'giaoviec.db')));
  assert.ok(fs.existsSync(path.join(tmp, 'sales', 'orders-' + today.slice(0, 7) + '.json')) || fs.readdirSync(path.join(tmp, 'sales')).some((f) => f.startsWith('orders-')), 'giữ file cũ');
  assert.ok(fs.existsSync(path.join(tmp, 'sales', 'DA_CHUYEN_SANG_SQLITE.txt')));
  console.log('✓ lần đầu chạy: tự chép dữ liệu file 0.45.0 sang SQLite, giữ file cũ làm dự phòng');

  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  who = 'dung';
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  assert.equal((await call('/api/login', { u: 'dung', pw: 'matkhau123' })).status, 200);
  const items = Array.from({ length: 30 }, (_, i) => ({ u: `nv${i + 1}`, name: `Nhân Viên Số ${i + 1}`, dept: 'Bán buôn', pw: 'nhanvien' + (i + 1) + 'x', createIfMissing: true }));
  assert.equal((await call('/api/admin/users/bulk', { items })).status, 200);
  let st = (await call('/api/admin/sales')).j;
  assert.equal(st.storage.kind, 'sqlite');
  assert.equal(st.customers.length, 30);
  assert.ok(st.customers.every((c) => c.code && c.owner && c.orders === 5), 'đủ mã, người giữ, số đơn');
  assert.equal(st.staff.length, 30);
  assert.ok(st.ownerLog.length >= 30, 'giữ lịch sử đổi người giữ');
  console.log('✓ sau khi chuyển: đủ khách, đơn, người giữ, nối tên nhân viên, lịch sử');

  // 30 người đăng nhập rồi cùng lúc ghi kết quả cuộc gọi
  await Promise.all(items.map((x) => call('/api/login', { u: x.u, pw: x.pw }, x.u)));
  const lists = await Promise.all(items.map((x) => call('/api/calls', undefined, x.u)));
  lists.forEach((r, i) => assert.equal(r.j.items.length, 1, `nv${i + 1} có 1 việc`));
  const nv1 = lists[0].j;
  assert.ok(nv1.days.includes('2026-12-29'), 'ngày việc cũ vẫn còn');
  const res = await Promise.all(items.map((x, i) => call('/api/calls/result', { id: lists[i].j.items[0].id, result: 'hen_lay', follow: '2099-01-01', product: 'RT234', note: `khách của ${x.u} hẹn lấy 2 tủ` }, x.u)));
  res.forEach((r) => assert.equal(r.status, 200, r.text));
  st = (await call('/api/admin/sales', undefined, 'dung')).j;
  assert.equal(st.board.length, 30);
  assert.ok(st.board.every((b) => b.done === 1 && b.hen_lay === 1), '30 kết quả đều được lưu');
  const back = await Promise.all(items.map((x) => call('/api/calls', undefined, x.u)));
  back.forEach((r, i) => assert.equal(r.j.items[0].note, `khách của nv${i + 1} hẹn lấy 2 tủ`));
  console.log('✓ 30 người ghi kết quả gọi cùng lúc: đủ cả 30, không mất, không lẫn');
} finally { srv.kill(); await new Promise((r) => srv.on('exit', r)); }

// 2) Chạy lại: không chép lại lần hai, dữ liệu mới vẫn còn
{
  const sql = new SqlStore(path.join(tmp, 'giaoviec.db'), DatabaseSync);
  assert.equal(sql.meta('migrated').orders, 150);
  const s = new Sales(path.join(tmp, 'sales'), sql);
  assert.equal(s.orders().length, 150);
  // 3) Sao lưu khi đang mở: chụp SQLite ra file riêng, không đóng gói file đang chạy
  const outDir = path.join(tmp, 'saoluu'), salt = crypto.randomBytes(16), key = deriveKey('matkhau-sao-luu', salt);
  const r = await makeBackup({ dataDir: tmp, outDir, key, salt, minFree: 1, prepare: () => sql.snapshot(path.join(tmp, 'giaoviec-saoluu.db')), exclude: ['giaoviec.db', 'giaoviec.db-wal', 'giaoviec.db-shm'] });
  const tgz = path.join(os.tmpdir(), 'v046-' + process.pid + '.tgz');
  await decryptBackup(path.join(outDir, r.name), 'matkhau-sao-luu', tgz);
  const list = spawnSync('tar', ['-tzf', tgz], { encoding: 'utf8' }).stdout.split('\n');
  assert.ok(list.includes('./giaoviec-saoluu.db'), 'có bản chụp');
  assert.ok(!list.includes('./giaoviec.db'), 'không đóng gói file đang chạy');
  // 4) Khôi phục: giải nén ra thư mục mới, chỉ có bản chụp → máy chủ chép thành giaoviec.db và đọc được hết
  const rest = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v046r-'));
  spawnSync('tar', ['-xzf', tgz, '-C', rest]);
  fs.rmSync(tgz, { force: true });
  sql.close();
  const srv2 = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5747', DATA_DIR: rest }, stdio: ['ignore', 'pipe', 'pipe'] });
  let o2 = ''; srv2.stdout.on('data', (d) => { o2 += d; }); srv2.stderr.on('data', (d) => { o2 += d; });
  await new Promise((ok) => { const t = setInterval(() => { if (/chạy tại/.test(o2)) { clearInterval(t); ok(); } }, 50); });
  srv2.kill(); await new Promise((ok) => srv2.on('exit', ok));
  assert.match(o2, /khôi phục giaoviec\.db từ giaoviec-saoluu\.db/);
  const sql2 = new SqlStore(path.join(rest, 'giaoviec.db'), DatabaseSync);
  assert.equal(new Sales(path.join(rest, 'sales'), sql2).orders().length, 150);
  assert.equal(Object.keys(new Sales(path.join(rest, 'sales'), sql2).config().owners).length, 30);
  assert.equal(new Calls(path.join(rest, 'calls'), sql2).getDay('nv5', today).items[0].note, 'khách của nv5 hẹn lấy 2 tủ');
  sql2.close();
  fs.rmSync(rest, { recursive: true, force: true });
  console.log('✓ chạy lại không chép trùng; sao lưu chụp SQLite an toàn; khôi phục từ bản sao lưu đọc được đủ');
}
fs.rmSync(tmp, { recursive: true, force: true });
