// AIGate Warehouse trên máy anh Dũng (0.48.0): chép đủ dữ liệu Warehouse về máy (SQLite, một file), bảng điều khiển trên trình duyệt,
// anh chọn loại dữ liệu nào đẩy lên AIGate. Chỉ ĐỌC Warehouse. Số điện thoại, địa chỉ, ghi chú chỉ nằm trên máy, không bao giờ đẩy lên;
// số CCCD không lưu cả trên máy. Bảng điều khiển chỉ mở được trên chính máy này (127.0.0.1, có mã phiên).
//   node main.mjs serve      chạy nền: lịch lấy số mỗi giờ 8h–21h + bảng điều khiển
//   node main.mjs sync       lấy số một lần rồi thoát (thử)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import tls from 'node:tls';
import https from 'node:https';

const VERSION = '2.2.0';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WIN = process.platform === 'win32';
const HOME = process.env.AIGW_HOME || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local'), 'AIGateWarehouse');
const WH = (process.env.AIGW_WH_API || 'https://warehouseapi.huonganhgroup.vn/v1').replace(/\/+$/, '');
const PORT = +process.env.AIGW_PORT || 47811;
const HIST_DAYS = 183, WINDOW_DAYS = 7, FROM_HOUR = 8, TO_HOUR = 21, EVERY_MIN = 60;
fs.mkdirSync(HOME, { recursive: true });
// Lỗi bất ngờ: ghi ra file và màn hình lỗi (biểu tượng chữ A đọc file này để báo anh), không tắt im lặng
let serverUp = false;
for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, (e) => {
  const line = `${new Date().toISOString()} ${ev}: ${e?.stack || e}`;
  try { fs.appendFileSync(path.join(HOME, 'loi-chuong-trinh.txt'), line + '\r\n'); } catch {}
  console.error(line);
  if (!serverUp) process.exit(1);
});
// Tin cả chứng chỉ của Windows: mạng công ty soi HTTPS (tường lửa) thì Node mặc định từ chối, PowerShell và Chrome vẫn chạy
try { tls.setDefaultCACertificates([...new Set([...tls.getCACertificates('default'), ...tls.getCACertificates('system')])]); } catch {}

// ---------- thư mục dữ liệu (31/12 anh chọn C:\Users\Admin\Desktop\Công việc\AI Gate; đổi được trên bảng điều khiển) ----------
const WIN_USER = WIN && fs.existsSync('C:\\Users\\Admin');
const OLD_DEFAULT = WIN_USER ? 'C:\\Users\\Admin\\Desktop\\Công việc\\Warehouse' : path.join(os.homedir(), 'Desktop', 'Công việc', 'Warehouse');
function dataDir() {
  if (process.env.AIGW_DATA) return process.env.AIGW_DATA;
  const f = path.join(HOME, 'thu-muc.txt');
  if (fs.existsSync(f)) { const d = fs.readFileSync(f, 'utf8').trim(); if (d) return d; }
  return WIN_USER ? 'C:\\Users\\Admin\\Desktop\\Công việc\\AI Gate' : path.join(os.homedir(), 'Desktop', 'Công việc', 'AI Gate');
}
let DATA = dataDir();
// Thư mục mới chưa có dữ liệu mà chỗ cũ có (bản 2.0 lưu ở Công việc\Warehouse, hoặc chỗ lưu tạm): chép sang, chỗ cũ giữ nguyên
function carryOver(dir) {
  const dst = path.join(dir, 'warehouse.db');
  if (fs.existsSync(dst)) return '';
  for (const src of [path.join(OLD_DEFAULT, 'warehouse.db'), path.join(HOME, 'du-lieu', 'warehouse.db')]) {
    if (src === dst || !fs.existsSync(src)) continue;
    try { fs.copyFileSync(src, dst); for (const x of ['-wal', '-shm']) if (fs.existsSync(src + x)) fs.copyFileSync(src + x, dst + x); return src; } catch { /* chỗ cũ bị khóa thì chép lại từ Warehouse */ }
  }
  return '';
}
let dataWarn = '';
try { fs.mkdirSync(DATA, { recursive: true }); } catch (e) { dataWarn = `Không tạo được thư mục ${DATA} (${e.code || e.message})`; }
let carried = ''; try { carried = carryOver(DATA); } catch {}
// Khóa thư mục: chỉ tài khoản Windows đang dùng (và hệ thống) mở được, bỏ quyền thừa hưởng
// Mã định danh (SID) tài khoản Windows đang dùng: dùng SID thay tên để không sai với tài khoản Microsoft hay tên có dấu
function mySid() {
  const r = spawnSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
  return /"(S-1-[\d-]+)"/.exec(r.stdout || '')?.[1] || '';
}
const icacls = (args) => spawnSync('icacls', args, { encoding: 'utf8', windowsHide: true });
// Thử ghi thật một file nhỏ: biết chắc chương trình ghi được vào thư mục
function canWrite(dir) { const f = path.join(dir, '.thu-ghi'); try { fs.writeFileSync(f, String(Date.now())); fs.unlinkSync(f); return ''; } catch (e) { return e.code || e.message; } }
// Trả quyền đầy đủ cho chính tài khoản này (chủ thư mục luôn được đổi quyền), dùng khi bản 2.0 lỡ khóa sai
function repairFolder(dir) {
  if (!WIN) return false;
  const sid = mySid(); if (!sid) return false;
  return icacls([dir, '/grant:r', `*${sid}:(OI)(CI)F`, '/T', '/C', '/Q']).status === 0;
}
// Khóa thư mục: cấp quyền cho tài khoản này và SYSTEM trước, ghi thử được rồi mới bỏ quyền thừa hưởng
function lockFolder() {
  if (!WIN) return 'không phải Windows';
  const flag = path.join(HOME, 'da-khoa-thu-muc-2.txt');
  if (fs.existsSync(flag) && fs.readFileSync(flag, 'utf8').trim() === DATA && !canWrite(DATA)) return 'đã khóa, chỉ tài khoản Windows của anh mở được';
  const sid = mySid();
  if (!sid) return 'chưa khóa được: không đọc được tài khoản Windows';
  const g = icacls([DATA, '/grant:r', `*${sid}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F', '/T', '/C', '/Q']);
  if (g.status !== 0 || canWrite(DATA)) return 'chưa khóa được: ' + (g.stderr || g.stdout || '').trim().slice(0, 160);
  const r = icacls([DATA, '/inheritance:r', '/T', '/C', '/Q']);
  if (r.status !== 0 || canWrite(DATA)) { icacls([DATA, '/inheritance:e', '/T', '/C', '/Q']); return 'chưa khóa được: ' + (r.stderr || r.stdout || '').trim().slice(0, 160); }
  fs.writeFileSync(flag, DATA);
  return 'đã khóa, chỉ tài khoản Windows của anh mở được';
}

// ---------- nhật ký (không bao giờ ghi khóa) ----------
const LOG = path.join(HOME, 'nhat-ky.txt');
const recent = [];
function say(t) {
  const line = new Date().toLocaleString('vi-VN', { hour12: false }) + '  ' + t;
  recent.unshift(line); recent.length = Math.min(recent.length, 300);
  try { fs.appendFileSync(LOG, line + '\r\n'); } catch {}
  if (!process.env.AIGW_QUIET) console.log(t);
}

// ---------- khóa: lưu mã hóa DPAPI bởi biểu tượng cạnh đồng hồ; ở đây chỉ giải mã khi cần, không giữ lâu ----------
// Khóa lưu mã hóa Windows (DPAPI), chỉ tài khoản Windows của anh giải được. Đọc/ghi qua PowerShell, khóa đi qua stdin/stdout, không nằm trên dòng lệnh.
const PS_EXE = WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell.exe';
const keyErr = {};
// lỗi PowerShell trả về dạng CLIXML khi chạy ẩn: lấy dòng chữ lỗi đầu tiên
function psErr(stderr) {
  const t = String(stderr || '');
  const m = [...t.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)].map((x) => x[1]).join('');
  const txt = (m || t).replace(/_x([0-9A-F]{4})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\x1b\[[0-9;]*m/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return (txt.split(/\r?\n/).find((l) => l.trim() && !/^#< CLIXML/.test(l)) || '').trim().slice(0, 160);
}
// biến môi trường chỉ sống trong tiến trình PowerShell con chạy vài trăm mili giây, không nằm trên dòng lệnh
function runPs(script, vars) {
  const enc = Buffer.from(script, 'utf16le').toString('base64');
  return spawnSync(PS_EXE, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { encoding: 'utf8', env: { ...process.env, ...vars }, windowsHide: true, timeout: 20000 });
}
function readKey(name) {
  if (process.env.AIGW_KEYS_JSON) return JSON.parse(process.env.AIGW_KEYS_JSON)[name] || '';
  const f = path.join(HOME, name + '.khoa');
  keyErr[name] = '';
  if (!fs.existsSync(f) || !WIN) return '';
  // Trim: file khóa có dấu xuống dòng ở cuối; bản 2.0–2.1.2 không bỏ nên giải mã hỏng (lỗi "chưa có khóa" dù đã cài)
  const r = runPs("$ErrorActionPreference='Stop'; $t=[IO.File]::ReadAllText($env:AIGW_K).Trim(); $s=ConvertTo-SecureString $t; $p=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try { [Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($p)) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }", { AIGW_K: f });
  const k = r.status === 0 ? String(r.stdout || '').trim() : '';
  if (!k) keyErr[name] = 'Có file khóa nhưng Windows không giải mã được' + (r.error ? ` (${r.error.code || r.error.message})` : r.stderr ? ` (${psErr(r.stderr)})` : '') + '. Dán lại khóa ở ô Khóa trên bảng điều khiển.';
  return k;
}
function saveKey(name, value) {
  const f = path.join(HOME, name + '.khoa');
  if (!WIN) return '';
  const r = runPs("$ErrorActionPreference='Stop'; $s=ConvertTo-SecureString $env:AIGW_V.Trim() -AsPlainText -Force; [IO.File]::WriteAllText($env:AIGW_K, (ConvertFrom-SecureString $s))", { AIGW_K: f, AIGW_V: value });
  return r.status === 0 ? '' : 'Không lưu được khóa' + (r.stderr ? ': ' + psErr(r.stderr) : '');
}
// trạng thái khóa (giải mã thử một lần, nhớ lại; đọc lại khi file khóa đổi)
const keyCache = {};
function keyState(name) {
  if (process.env.AIGW_KEYS_JSON) return readKey(name) ? 'ok' : 'none';
  const f = path.join(HOME, name + '.khoa');
  let m = 0; try { m = fs.statSync(f).mtimeMs; } catch { return 'none'; }
  if (keyCache[name]?.m !== m) keyCache[name] = { m, st: readKey(name) ? 'ok' : 'bad', err: keyErr[name] };
  return keyCache[name].st;
}
const aigateUrl = () => { const f = path.join(HOME, 'aigate.txt'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().replace(/\/+$/, '') : ''; };

// ---------- cấu hình anh chọn trên bảng điều khiển ----------
const CFG = path.join(HOME, 'cau-hinh.json');
const cfgDefault = { push: { orders: true, customers: true, debts: true }, auto: true, staff: null }; // staff: null = mọi nhân viên, mảng = chỉ những mã này
const loadCfg = () => { try { return { ...cfgDefault, ...JSON.parse(fs.readFileSync(CFG, 'utf8')), push: { ...cfgDefault.push, ...(JSON.parse(fs.readFileSync(CFG, 'utf8')).push || {}) } }; } catch { return structuredClone(cfgDefault); } };
const saveCfg = (c) => fs.writeFileSync(CFG, JSON.stringify(c, null, 1));

// ---------- cơ sở dữ liệu trên máy ----------
export const TABLES = [
  { name: 'wh_sales_orders', label: 'Đơn hàng' },
  { name: 'wh_sales_order_details', label: 'Dòng hàng' },
  { name: 'wh_customers', label: 'Khách hàng' },
  { name: 'wh_products', label: 'Hàng hóa' },
  { name: 'wh_customer_debt_reports', label: 'Công nợ' },
  { name: 'wh_invoices', label: 'Hóa đơn' },
  { name: 'wh_invoice_details', label: 'Dòng hóa đơn' },
  { name: 'wh_deliveries', label: 'Phiếu giao hàng' },
  { name: 'wh_delivery_details', label: 'Dòng phiếu giao hàng' },
];
const DROP = /^idcard/i; // số CCCD, ngày cấp, nơi cấp: không lưu cả trên máy
const q = (n) => '"' + String(n).replace(/"/g, '""') + '"';
// Mở cơ sở dữ liệu: không mở được thì sửa quyền thư mục rồi thử lại; vẫn không được thì lưu tạm trong thư mục chương trình và báo lên bảng điều khiển
function openDb() {
  const tryOpen = (dir) => { try { return new DatabaseSync(path.join(dir, 'warehouse.db')); } catch (e) { return e; } };
  let r = tryOpen(DATA);
  if (!(r instanceof Error)) return r;
  if (repairFolder(DATA)) { r = tryOpen(DATA); if (!(r instanceof Error)) { say('Đã sửa quyền thư mục dữ liệu'); return r; } }
  const why = canWrite(DATA);
  const reason = why === 'EPERM' || why === 'EACCES' ? 'Windows chặn ghi (quyền thư mục, hoặc Bảo vệ thư mục của Windows Security chặn chương trình lạ ghi vào Desktop)' : why || r.message;
  const fallback = path.join(HOME, 'du-lieu');
  fs.mkdirSync(fallback, { recursive: true });
  dataWarn = (dataWarn ? dataWarn + '. ' : '') + `Không mở được ${path.join(DATA, 'warehouse.db')}: ${reason}. Đang lưu tạm ở ${fallback}.`;
  say(dataWarn);
  DATA = fallback;
  try { return new DatabaseSync(path.join(fallback, 'warehouse.db')); }
  catch (e) { dataWarn += ` Chỗ lưu tạm cũng lỗi (${e.message}), đang giữ trong bộ nhớ: tắt máy là mất.`; return new DatabaseSync(':memory:'); }
}
const db = openDb();
const DB_FILE = path.join(DATA, 'warehouse.db');
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS _sync(name TEXT PRIMARY KEY, lastUpd TEXT, full INTEGER DEFAULT 0, resume INTEGER DEFAULT 0, lastRun INTEGER, added INTEGER DEFAULT 0, changed INTEGER DEFAULT 0, orderBy TEXT);
  CREATE TABLE IF NOT EXISTS _push(kind TEXT PRIMARY KEY, at INTEGER, ok INTEGER, text TEXT, upto INTEGER DEFAULT 0, first INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS _log(n INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, kind TEXT, text TEXT);`);
const cols = new Map();
function tableCols(t) {
  if (cols.has(t)) return cols.get(t);
  db.exec(`CREATE TABLE IF NOT EXISTS ${q(t)}(id TEXT PRIMARY KEY, _upd TEXT, _at INTEGER)`);
  const set = new Set(db.prepare(`PRAGMA table_info(${q(t)})`).all().map((r) => r.name));
  cols.set(t, set); return set;
}
const val = (v) => (v === null || v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'object' ? JSON.stringify(v) : typeof v === 'number' || typeof v === 'bigint' ? v : String(v));
const stmts = new Map();
// Ghi một dòng: thêm cột mới khi Warehouse có trường mới; trả về 1 nếu dòng mới hoặc đổi
function upsert(t, row, orderBy) {
  const set = tableCols(t);
  const keys = Object.keys(row).filter((k) => !DROP.test(k) && k !== 'id' && /^[\w]{1,60}$/.test(k));
  for (const k of keys) if (!set.has(k)) { db.exec(`ALTER TABLE ${q(t)} ADD COLUMN ${q(k)}`); set.add(k); }
  const id = String(row.id ?? '');
  if (!id) return 0;
  const upd = String(row[orderBy] ?? '');
  const old = db.prepare(`SELECT _upd FROM ${q(t)} WHERE id = ?`).get(id);
  if (old && old._upd === upd && upd) return 0;
  const sig = t + '|' + keys.join(',');
  let st = stmts.get(sig);
  if (!st) {
    const all = ['id', '_upd', '_at', ...keys];
    st = db.prepare(`INSERT INTO ${q(t)}(${all.map(q).join(',')}) VALUES(${all.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${all.slice(1).map((k) => `${q(k)}=excluded.${q(k)}`).join(',')}`);
    stmts.set(sig, st);
  }
  st.run(id, upd, Date.now(), ...keys.map((k) => val(row[k])));
  return old ? 2 : 1;
}
const tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; } };
const count = (t) => { try { return db.prepare(`SELECT count(*) n FROM ${q(t)}`).get().n; } catch { return 0; } };
const logDb = (kind, text) => db.prepare('INSERT INTO _log(at, kind, text) VALUES (?,?,?)').run(Date.now(), kind, text);

// ---------- gọi mạng bằng http/https của Node (ít lớp hơn fetch; lỗi có mã rõ ràng) ----------
function httpFetch(url, { method = 'GET', headers = {}, body, timeout = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    const data = body === undefined ? undefined : Buffer.from(body);
    const req = lib.request(u, { method, headers: { ...headers, ...(data ? { 'content-length': data.length } : {}) } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const t = Buffer.concat(chunks).toString('utf8'); resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, text: async () => t, json: async () => JSON.parse(t) }); });
      res.on('error', (e) => reject(Object.assign(Error('fetch failed'), { cause: e })));
    });
    req.setTimeout(timeout, () => req.destroy(Object.assign(Error('Timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', (e) => reject(Object.assign(Error(e.code === 'ETIMEDOUT' ? 'Timeout' : 'fetch failed'), { name: e.code === 'ETIMEDOUT' ? 'TimeoutError' : 'Error', cause: e })));
    if (data) req.write(data);
    req.end();
  });
}

// ---------- gọi Warehouse (chỉ đọc) ----------
async function getJson(url, headers, tries = 3) {
  let last;
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await httpFetch(url, { headers, timeout: 90000 });
      const t = await r.text();
      if (!r.ok) { const e = Object.assign(Error(`Warehouse trả lỗi ${r.status}`), { status: r.status }); if (r.status >= 400 && r.status < 500) throw e; last = e; }
      else return JSON.parse(t);
    } catch (e) { if (e.status >= 400 && e.status < 500) throw e; last = e; }
    await new Promise((res) => setTimeout(res, 2000 * i));
  }
  throw last;
}
function findToken(o) {
  for (const [k, v] of Object.entries(o || {})) {
    if (typeof v === 'string' && /token/i.test(k) && v.length > 20) return v;
    if (v && typeof v === 'object') { const t = findToken(v); if (t) return t; }
  }
  return '';
}
async function loginWarehouse() {
  let key = readKey('warehouse');
  if (!key) throw Object.assign(Error(keyErr.warehouse || 'Chưa có khóa Warehouse: dán khóa ở ô Khóa trên bảng điều khiển'), { kind: 'key' });
  let r;
  try { r = await httpFetch(WH + '/auth/api_key_login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ secretKey: key }), timeout: 30000 }); }
  catch (e) {
    const c = e.cause?.code || e.cause?.message || e.name || '';
    const why = /ENOTFOUND|EAI_AGAIN/.test(c) ? 'không tìm thấy máy Warehouse, chưa bật VPN?' : /ECONNREFUSED|ECONNRESET|ETIMEDOUT|Timeout|UND_ERR_CONNECT/.test(c) ? 'không kết nối được, chưa bật VPN hoặc mạng yếu?' : /CERT|SELF_SIGNED|UNABLE_TO/.test(c) ? 'lỗi chứng chỉ HTTPS (tường lửa công ty soi HTTPS)' : 'lỗi mạng';
    throw Object.assign(Error(`Không vào được Warehouse: ${why} (${c})`), { kind: 'vpn' });
  }
  finally { key = ''; }
  if (!r.ok) throw Object.assign(Error(`Warehouse từ chối khóa (mã lỗi ${r.status})`), { kind: 'key' });
  const tok = findToken(await r.json());
  if (!tok) throw Error('Warehouse đăng nhập được nhưng không trả mã phiên');
  return { authorization: 'Bearer ' + tok };
}

// ---------- chép từng bảng về máy ----------
const state = { running: false, step: '', table: '', pages: 0, rows: 0, startedAt: 0, lastError: '', lastOk: 0, nextAt: 0 };
const isoMinus = (iso, h) => (iso ? new Date(Date.parse(iso) - h * 3600000).toISOString() : '');
async function pullTable(t, wh) {
  const meta = db.prepare('SELECT * FROM _sync WHERE name = ?').get(t) || { name: t, full: 0, resume: 0, lastUpd: '', orderBy: '' };
  let orderBy = meta.orderBy || 'updateLatestAt';
  let limit = 500;
  const stopAt = meta.full ? isoMinus(meta.lastUpd, 2) : '';
  let page = meta.full ? 1 : Math.max(1, meta.resume || 1);
  let added = 0, changed = 0, maxUpd = meta.lastUpd || '';
  state.table = t; state.pages = 0;
  for (;;) {
    let x;
    try { x = await getJson(`${WH}/${t}/paginate?_page=${page}&_limit=${limit}&_orderBy=${orderBy}:desc`, wh); }
    catch (e) {
      if (e.status === 400 && limit > 200) { limit = 200; continue; }
      if (e.status === 400 && orderBy === 'updateLatestAt') { orderBy = 'insertLatestAt'; continue; }
      if (e.status === 400 && orderBy === 'insertLatestAt') { orderBy = 'id'; continue; }
      if (e.status === 404) {
        say(`  ${t}: Warehouse không có bảng này, bỏ qua`);
        db.prepare('INSERT INTO _sync(name, full, resume, lastRun, orderBy) VALUES (?,1,0,?,?) ON CONFLICT(name) DO UPDATE SET full = 1, resume = 0, lastRun = excluded.lastRun').run(t, Date.now(), orderBy);
        return { added, changed, skipped: true };
      }
      throw e;
    }
    const rows = Array.isArray(x?.data) ? x.data : [];
    let stop = false;
    tx(() => {
      for (const r of rows) {
        const u = String(r[orderBy] ?? '');
        if (stopAt && orderBy !== 'id' && u && u < stopAt) { stop = true; break; }
        const k = upsert(t, r, orderBy);
        if (k === 1) added++; else if (k === 2) changed++;
        if (u > maxUpd && orderBy !== 'id') maxUpd = u;
      }
      if (!meta.full) db.prepare('INSERT INTO _sync(name, resume, orderBy) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET resume = excluded.resume, orderBy = excluded.orderBy').run(t, page + 1, orderBy);
    });
    state.pages++; state.rows += rows.length;
    if (stop || !x?._hasNextPage || !rows.length) break;
    page++;
  }
  db.prepare(`INSERT INTO _sync(name, lastUpd, full, resume, lastRun, added, changed, orderBy) VALUES (?,?,1,0,?,?,?,?)
    ON CONFLICT(name) DO UPDATE SET lastUpd = excluded.lastUpd, full = 1, resume = 0, lastRun = excluded.lastRun, added = excluded.added, changed = excluded.changed, orderBy = excluded.orderBy`).run(t, maxUpd, Date.now(), added, changed, orderBy);
  return { added, changed };
}

// ---------- dựng gói đẩy lên AIGate từ dữ liệu trên máy (chỉ trường cần, không số điện thoại, địa chỉ, ghi chú) ----------
const vnDay = (v) => { const t = Date.parse(v || ''); return Number.isFinite(t) ? new Date(t + 7 * 3600000).toISOString().slice(0, 10) : ''; };
const vnToday = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const addDay = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const has = (t, c) => tableCols(t).has(c);
const sel = (t, wanted) => wanted.filter((c) => has(t, c)).map(q).join(', ') || 'id';
function statusOf(row) {
  let t = row.temp;
  if (typeof t === 'string' && t.trim().startsWith('{')) { try { t = JSON.parse(t); } catch { t = null; } } else t = null;
  for (const n of ['DocStatus', 'OrderStatus', 'Status']) { const v = t?.[n] ?? row[n]; if (v !== undefined && v !== null && String(v) !== '') return String(v); }
  return '';
}
// ---------- chọn nhân viên để đẩy (anh chốt 31/12): trên máy vẫn đủ, chỉ phần đẩy lọc theo người được tick ----------
const up = (x) => String(x ?? '').trim().toUpperCase();
export function staffList() {
  const m = new Map();
  const get = (c) => { const k = up(c) || '(không mã)'; if (!m.has(k)) m.set(k, { code: k, customers: 0, orders: 0 }); return m.get(k); };
  if (count('wh_customers') && has('wh_customers', 'SalesStaffCode')) for (const r of db.prepare('SELECT SalesStaffCode s, count(*) n FROM wh_customers GROUP BY s').all()) get(r.s).customers += r.n;
  if (count('wh_sales_orders') && has('wh_sales_orders', 'SalesStaffCode')) {
    const since = new Date(Date.parse(addDay(vnToday(), -HIST_DAYS) + 'T00:00:00Z') - 7 * 3600000).toISOString();
    for (const r of db.prepare('SELECT SalesStaffCode s, count(*) n FROM wh_sales_orders WHERE DocDate >= ? GROUP BY s').all(since)) get(r.s).orders += r.n;
  }
  return [...m.values()].sort((a, b) => b.orders - a.orders || b.customers - a.customers || a.code.localeCompare(b.code));
}
// null = mọi người; Set = chỉ những mã này
const chosen = (cfg = loadCfg()) => (Array.isArray(cfg.staff) ? new Set(cfg.staff.map(up)) : null);
// Khách thuộc người được chọn: người đó phụ trách trên Warehouse, hoặc 6 tháng nay có đơn do người đó lên
export function allowedCustomers(sel = chosen()) {
  if (!sel) return null;
  const out = new Set();
  if (count('wh_customers')) for (const r of db.prepare(`SELECT ${sel2('wh_customers', ['CustomerCode', 'SalesStaffCode'])} FROM wh_customers`).all()) if (sel.has(up(r.SalesStaffCode) || '(KHÔNG MÃ)')) out.add(r.CustomerCode);
  if (count('wh_sales_orders')) {
    const since = new Date(Date.parse(addDay(vnToday(), -HIST_DAYS) + 'T00:00:00Z') - 7 * 3600000).toISOString();
    for (const r of db.prepare(`SELECT ${sel2('wh_sales_orders', ['CustomerCode', 'SalesStaffCode'])} FROM wh_sales_orders WHERE DocDate >= ?`).all(since)) if (sel.has(up(r.SalesStaffCode) || '(KHÔNG MÃ)')) out.add(r.CustomerCode);
  }
  return out;
}
const sel2 = (t, wanted) => wanted.map((c) => (has(t, c) ? q(c) : `NULL AS ${q(c)}`)).join(', ');
export function buildOrders({ from, to, extraSince = 0, staff = chosen() }) {
  const T = 'wh_sales_orders', D = 'wh_sales_order_details', P = 'wh_products';
  if (!count(T)) return { months: [], extras: [], counts: {} };
  const names = new Map();
  if (count(P)) for (const p of db.prepare(`SELECT ${sel(P, ['ProductSku', 'ModelCode', 'ProductName'])} FROM ${P}`).all()) for (const k of ['ProductSku', 'ModelCode']) if (p[k] && p.ProductName && !names.has(p[k])) names.set(p[k], p.ProductName);
  const oc = sel(T, ['id', 'OrderRefNo', 'DocNoApp', 'AppOrderId', 'DocDate', 'CustomerCode', 'SalesStaffCode', 'TotalGoodsAmount', 'TotalDiscount', 'TotalAmount', 'temp']);
  const fromIso = new Date(Date.parse(from + 'T00:00:00Z') - 7 * 3600000).toISOString();
  const inWin = db.prepare(`SELECT ${oc} FROM ${T} WHERE DocDate >= ? ORDER BY DocDate`).all(fromIso).filter((o) => { const d = vnDay(o.DocDate); return d >= from && d <= to; });
  const histIso = new Date(Date.parse(addDay(to, -HIST_DAYS) + 'T00:00:00Z') - 7 * 3600000).toISOString();
  const extras = extraSince ? db.prepare(`SELECT ${oc} FROM ${T} WHERE _at > ? AND DocDate < ? AND DocDate >= ?`).all(extraSince, fromIso, histIso) : [];
  const okStaff = (o) => !staff || staff.has(up(o.SalesStaffCode) || '(KHÔNG MÃ)');
  for (const arr of [inWin, extras]) for (let i = arr.length - 1; i >= 0; i--) if (!okStaff(arr[i])) arr.splice(i, 1);
  const all = [...inWin, ...extras];
  const lineMap = new Map();
  if (count(D) && all.length) {
    const dc = sel(D, ['AppOrderId', 'LineOrder', 'ProductCode', 'WarehouseCode', 'Quantity', 'UnitPrice', 'IsGift', 'GiftProductCode', 'GiftQuantity']);
    const ids = [...new Set(all.map((o) => String(o.AppOrderId || '')).filter(Boolean))];
    const st = db.prepare(`SELECT ${dc} FROM ${D} WHERE AppOrderId IN (SELECT value FROM json_each(?)) ORDER BY AppOrderId, LineOrder`);
    for (let i = 0; i < ids.length; i += 500) for (const d of st.all(JSON.stringify(ids.slice(i, i + 500)))) {
      const arr = lineMap.get(String(d.AppOrderId)) || []; lineMap.set(String(d.AppOrderId), arr);
      const gift = d.IsGift === 1 || d.IsGift === '1' || d.IsGift === 'true';
      arr.push({ code: d.ProductCode, name: names.get(d.ProductCode) || d.ProductCode, qty: d.Quantity, price: d.UnitPrice, gift, wh: d.WarehouseCode || '' });
      if (d.GiftProductCode && d.GiftQuantity) arr.push({ code: d.GiftProductCode, name: names.get(d.GiftProductCode) || d.GiftProductCode, qty: d.GiftQuantity, price: 0, gift: true, wh: d.WarehouseCode || '' });
    }
  }
  const counts = {};
  const obj = (o) => { const st = statusOf(o); counts[st || '(trống)'] = (counts[st || '(trống)'] || 0) + 1; return { id: String(o.id), ref: o.OrderRefNo || '', docNo: o.DocNoApp || '', so: String(o.AppOrderId || ''), date: o.DocDate, cust: o.CustomerCode, staff: o.SalesStaffCode || '', goods: o.TotalGoodsAmount, disc: o.TotalDiscount, total: o.TotalAmount, st, lines: lineMap.get(String(o.AppOrderId || '')) || [] }; };
  const byMonth = new Map();
  for (const o of inWin) { const x = obj(o); const m = vnDay(o.DocDate).slice(0, 7); (byMonth.get(m) || byMonth.set(m, []).get(m)).push(x); }
  const months = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)).toISOString().slice(0, 7)) {
    const end = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
    months.push({ ym: m, from: m + '-01' < from ? from : m + '-01', to: end > to ? to : end, orders: byMonth.get(m) || [] });
  }
  const latest = vnDay(db.prepare(`SELECT max(DocDate) d FROM ${T}`).get()?.d || '');
  return { months, extras: extras.map(obj), counts, latest };
}
export function buildCustomers(since = 0, allow = allowedCustomers()) {
  const T = 'wh_customers'; if (!count(T)) return [];
  return db.prepare(`SELECT ${sel(T, ['CustomerCode', 'CustomerName', 'SalesStaffCode', 'RegionCode', 'TierCode', 'Status'])} FROM ${T} WHERE _at > ?`).all(since)
    .filter((c) => c.CustomerCode && (!allow || allow.has(c.CustomerCode))).map((c) => ({ code: c.CustomerCode, name: c.CustomerName || '', staff: c.SalesStaffCode || '', region: c.RegionCode || '', tier: c.TierCode || '', status: c.Status }));
}
// Công nợ: lượt Bravo đầy đủ gần nhất (lượt có số dòng ít nhất bằng nửa lượt lớn nhất trong 30 ngày) và các lượt nhỏ sau đó; chứng từ lấy bản ở lượt mới nhất
export function buildDebts(allow = allowedCustomers()) {
  const T = 'wh_customer_debt_reports'; if (!count(T)) return null;
  const bt = has(T, 'batchTime') ? 'batchTime' : `substr(CreatedAt, 1, 13)`;
  const batches = db.prepare(`SELECT ${bt} b, count(*) n FROM ${T} WHERE ${bt} IS NOT NULL GROUP BY b ORDER BY b DESC LIMIT 200`).all();
  if (!batches.length) return null;
  const newest = Date.parse(batches[0].b) || 0;
  const recentB = batches.filter((b) => !newest || newest - (Date.parse(b.b) || 0) < 30 * 86400000);
  const max = Math.max(...recentB.map((b) => b.n));
  const full = recentB.find((b) => b.n >= max * 0.5) || recentB[0];
  const rows = db.prepare(`SELECT CustomerCode, DocNo, DocDate, DueDate, CloseBal, ${bt} b FROM ${T} WHERE ${bt} >= ? ORDER BY b DESC`).all(full.b);
  const seen = new Set(); const list = [];
  for (const r of rows) { const k = r.CustomerCode + '|' + r.DocNo; if (seen.has(k)) continue; seen.add(k); if (allow && !allow.has(r.CustomerCode)) continue; if (+r.CloseBal) list.push({ code: r.CustomerCode, no: r.DocNo, date: r.DocDate, due: r.DueDate, bal: +r.CloseBal }); }
  return { batch: batches[0].b, full: full.b, list, batches: recentB.slice(0, 8) };
}

// ---------- đẩy lên AIGate ----------
async function post(pathname, body) {
  const url = aigateUrl(); let tok = readKey('aigate');
  if (!url || !tok) throw Object.assign(Error('Chưa có khóa gửi AIGate: bấm chuột phải chữ A, chọn Cài đặt khóa'), { kind: 'nokey' });
  try {
    const r = await httpFetch(url + pathname, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify({ tool: 'aigate-warehouse ' + VERSION, ...body }), timeout: 300000 });
    const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch {}
    if (r.status === 404) throw Error('AIGate chưa có bản 0.48.0, anh bấm Cập nhật trên AIGate');
    if (r.status === 401) throw Error('Khóa gửi AIGate không đúng: tạo khóa mới ở Quản trị > Giao việc rồi dán lại');
    if (!r.ok) throw Error('AIGate từ chối: ' + (j.error || r.status));
    return j;
  } catch (e) { if (e.name === 'TimeoutError' || e.cause) throw Error('Không gửi được lên AIGate: ' + (e.cause?.code || e.message)); throw e; }
  finally { tok = ''; }
}
const pushRow = (k) => db.prepare('SELECT * FROM _push WHERE kind = ?').get(k) || { kind: k, at: 0, upto: 0, first: 0 };
const setPush = (k, ok, text, upto, first) => db.prepare('INSERT INTO _push(kind, at, ok, text, upto, first) VALUES (?,?,?,?,?,?) ON CONFLICT(kind) DO UPDATE SET at=excluded.at, ok=excluded.ok, text=excluded.text, upto=CASE WHEN excluded.ok THEN excluded.upto ELSE _push.upto END, first=CASE WHEN excluded.ok THEN excluded.first ELSE _push.first END').run(k, Date.now(), ok ? 1 : 0, text, upto, first);
async function pushAll(cfg, { force = false } = {}) {
  force = force || !!cfg.forceDrop; // vừa đổi nhân viên: cho AIGate bỏ đơn, công nợ của người bị bỏ tick
  const out = [];
  const startAt = Date.now();
  if (cfg.push.customers) {
    const p = pushRow('customers');
    try {
      const list = buildCustomers(p.upto || 0); let added = 0, updated = 0;
      for (let i = 0; i < list.length; i += 5000) { const r = await post('/api/wh/push', { part: 'khach', customers: list.slice(i, i + 5000) }); added += r.customers?.added || 0; updated += r.customers?.updated || 0; }
      const t = `Khách: gửi ${list.length}, AIGate thêm ${added}, cập nhật ${updated}`; setPush('customers', true, t, startAt, 1); out.push(t);
    } catch (e) { setPush('customers', false, e.message, 0, 0); out.push('Khách: ' + e.message); if (e.kind === 'nokey') return out; }
  }
  if (cfg.push.orders) {
    const p = pushRow('orders');
    try {
      const today = vnToday();
      const b = buildOrders({ from: addDay(today, p.first ? -WINDOW_DAYS : -HIST_DAYS), to: today, extraSince: p.first ? p.upto : 0 });
      let n = 0, dropped = 0, first = true; const guards = [];
      for (const m of b.months) {
        const r = await post('/api/wh/push', { part: 'don ' + m.ym, window: { from: m.from, to: m.to, complete: true, ...(b.latest ? { latest: b.latest } : {}) }, orders: m.orders, ...(first ? { statusCounts: b.counts } : {}), ...(force ? { force: true } : {}) });
        first = false; n += r.orders?.orders || 0; dropped += r.orders?.dropped || 0;
        if (r.orders?.guard) guards.push(`${m.ym}: ${r.orders.guard.would}/${r.orders.guard.saved}`);
      }
      if (b.extras.length) { const r = await post('/api/wh/push', { part: 'don sua', orders: b.extras }); n += r.orders?.orders || 0; }
      if (guards.length) {
        // AIGate giữ số cũ: có thể Warehouse vừa bảo trì trả thiếu số; anh xem lại rồi bấm Đẩy lại, cho phép bỏ nếu đúng
        const t = `Đơn hàng: AIGate nhận ${n} đơn nhưng GIỮ số cũ, không bỏ đơn nào, vì lần này sẽ làm mất nhiều đơn (${guards.join('; ')}). Nếu đúng là đơn đã hủy hoặc anh vừa đổi nhân viên, bấm Đẩy lại, cho phép bỏ.`;
        setPush('orders', false, t, 0, 0); out.push(t);
      } else { const t = `Đơn hàng: AIGate nhận ${n} đơn, bỏ ${dropped} đơn đã hủy hoặc không còn`; setPush('orders', true, t, startAt, 1); out.push(t); }
    } catch (e) { setPush('orders', false, e.message, 0, 0); out.push('Đơn hàng: ' + e.message); }
  }
  if (cfg.push.debts) {
    try {
      const d = buildDebts();
      if (!d) { out.push('Công nợ: chưa có trên máy'); }
      else {
        const r = await post('/api/wh/push', { part: 'congno', debts: { batch: d.batch, full: d.full, list: d.list }, ...(force ? { force: true } : {}) });
        if (r.debts?.guard) { const t = `Công nợ: AIGate GIỮ bản cũ (${r.debts.guard.prev} khách nợ) vì bản mới chỉ có ${r.debts.guard.next} khách. Nếu đúng, bấm Đẩy lại, cho phép bỏ.`; setPush('debts', false, t, 0, 0); out.push(t); }
        else { const t = `Công nợ: AIGate nhận ${r.debts?.customers || 0} khách`; setPush('debts', true, t, startAt, 1); out.push(t); }
      }
    } catch (e) { setPush('debts', false, e.message, 0, 0); out.push('Công nợ: ' + e.message); }
  }
  for (const t of out) { say('  ' + t); logDb('day', t); }
  if (cfg.forceDrop && !out.some((t) => /GIỮ|Không gửi|từ chối|Chưa có/.test(t))) { const c = loadCfg(); delete c.forceDrop; saveCfg(c); }
  return out;
}

// ---------- một lượt: chép về máy rồi đẩy loại anh chọn ----------
export async function runOnce({ push = true, only = '' } = {}) {
  if (state.running) return { busy: true };
  Object.assign(state, { running: true, step: 'Đăng nhập Warehouse', startedAt: Date.now(), rows: 0, lastError: '' });
  try {
    const wh = await loginWarehouse();
    say('Lấy số Warehouse về máy');
    for (const t of TABLES) {
      state.step = 'Chép ' + t.label;
      const r = await pullTable(t.name, wh);
      const line = `  ${t.label}: ${count(t.name).toLocaleString('vi-VN')} dòng trên máy${r.added ? `, thêm ${r.added}` : ''}${r.changed ? `, đổi ${r.changed}` : ''}`;
      say(line);
    }
    logDb('lay', `Lấy số xong, ${state.rows.toLocaleString('vi-VN')} dòng đọc`);
    if (push && !only) { state.step = 'Đẩy lên AIGate'; await pushAll(loadCfg()); }
    state.lastOk = Date.now();
    return { ok: true };
  } catch (e) {
    state.lastError = e.message; say('LỖI: ' + e.message); logDb('loi', e.message);
    return { ok: false, error: e.message, kind: e.kind || '' };
  } finally { state.running = false; state.step = ''; state.table = ''; }
}

// ---------- bảng điều khiển (chỉ 127.0.0.1, cần mã phiên) ----------
const TOKEN_FILE = path.join(HOME, 'phien.txt');
const TOKEN = (() => { try { const t = fs.readFileSync(TOKEN_FILE, 'utf8').trim(); if (t.length >= 40) return t; } catch {} const t = crypto.randomBytes(32).toString('base64url'); fs.writeFileSync(TOKEN_FILE, t); return t; })();
const send = (res, code, o, type = 'application/json; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'" }); res.end(typeof o === 'string' || Buffer.isBuffer(o) ? o : JSON.stringify(o)); };
const readBody = (req) => new Promise((ok, no) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 65536) { no(Error('quá lớn')); req.destroy(); } }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { no(Error('sai dạng')); } }); });
function status() {
  const cfg = loadCfg();
  const sync = new Map(db.prepare('SELECT * FROM _sync').all().map((r) => [r.name, r]));
  return {
    version: VERSION, data: DATA, db: DB_FILE, warn: dataWarn, carried, dbBytes: (() => { try { return fs.statSync(DB_FILE).size; } catch { return 0; } })(), lock: lockState, whKey: keyState('warehouse'), pushKey: keyState('aigate'), keyErr: keyCache.warehouse?.err || '', hasWh: keyState('warehouse') === 'ok', hasPush: keyState('aigate') === 'ok', aigate: aigateUrl(),
    state: { ...state }, cfg, hours: `${FROM_HOUR}h–${TO_HOUR}h, ${EVERY_MIN} phút một lần`,
    tables: TABLES.map((t) => { const s = sync.get(t.name) || {}; return { name: t.name, label: t.label, rows: count(t.name), lastRun: s.lastRun || 0, added: s.added || 0, changed: s.changed || 0, full: !!s.full }; }),
    pushes: db.prepare('SELECT kind, at, ok, text FROM _push').all(),
    staff: staffList(),
    sends: { orders: 'mã đơn, ngày, mã khách, mã nhân viên, tiền, trạng thái, mã và tên hàng, số lượng, đơn giá', customers: 'mã khách, tên, mã nhân viên phụ trách, vùng, hạng, còn dùng', debts: 'mã khách, số chứng từ, ngày, hạn, số còn nợ' },
    log: db.prepare('SELECT at, kind, text FROM _log ORDER BY n DESC LIMIT 60').all(),
  };
}
function rows(t, qtext, page) {
  if (!TABLES.some((x) => x.name === t)) throw Error('Không có bảng này');
  const set = tableCols(t);
  const all = [...set].filter((c) => c !== '_at');
  const show = ['id', ...all.filter((c) => !['id', '_upd'].includes(c) && c !== 'temp').slice(0, 24)];
  const where = qtext ? 'WHERE ' + show.map((c) => `CAST(${q(c)} AS TEXT) LIKE ?`).join(' OR ') : '';
  const args = qtext ? show.map(() => '%' + qtext + '%') : [];
  const total = db.prepare(`SELECT count(*) n FROM ${q(t)} ${where}`).get(...args).n;
  const list = db.prepare(`SELECT ${show.map(q).join(',')} FROM ${q(t)} ${where} ORDER BY _upd DESC LIMIT 50 OFFSET ?`).all(...args, Math.max(0, page) * 50);
  return { cols: show, rows: list, total, page };
}
const UI = fs.readFileSync(path.join(HERE, 'dashboard.html'));
const UIJS = fs.readFileSync(path.join(HERE, 'dashboard.js'));
const ICON = fs.existsSync(path.join(HERE, '..', 'aigate.ico')) ? fs.readFileSync(path.join(HERE, '..', 'aigate.ico')) : null;
let lockState = '';
export function serve() {
  lockState = lockFolder();
  const srv = http.createServer(async (req, res) => {
    // chống trang web khác gọi vào: đúng tên máy 127.0.0.1, đúng mã phiên
    if (req.headers.host !== `127.0.0.1:${PORT}`) return send(res, 403, { error: 'Chỉ mở trên máy này' });
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (req.method === 'GET' && u.pathname === '/') return send(res, 200, UI, 'text/html; charset=utf-8');
    if (req.method === 'GET' && u.pathname === '/dashboard.js') return send(res, 200, UIJS, 'text/javascript; charset=utf-8');
    if (req.method === 'GET' && u.pathname === '/favicon.ico' && ICON) return send(res, 200, ICON, 'image/x-icon');
    const tok = String(req.headers['x-phien'] || '');
    if (tok.length !== TOKEN.length || !crypto.timingSafeEqual(Buffer.from(tok), Buffer.from(TOKEN))) return send(res, 401, { error: 'Mở bảng điều khiển từ chữ A cạnh đồng hồ' });
    try {
      if (req.method === 'GET' && u.pathname === '/api/status') return send(res, 200, status());
      if (req.method === 'GET' && u.pathname === '/api/rows') return send(res, 200, rows(u.searchParams.get('t'), String(u.searchParams.get('q') || '').slice(0, 80), +u.searchParams.get('p') || 0));
      if (req.method === 'POST' && u.pathname === '/api/sync') {
        const b = await readBody(req);
        if (state.running) return send(res, 409, { error: 'Đang lấy số rồi' });
        const ks = keyState('warehouse');
        if (ks !== 'ok') return send(res, 400, { error: ks === 'none' ? 'Chưa có khóa Warehouse. Dán khóa vào ô Khóa ngay dưới đây.' : (keyCache.warehouse?.err || 'Không đọc được khóa Warehouse đã lưu. Dán lại khóa.'), kind: 'key' });
        runOnce({ push: b.push !== false }); return send(res, 202, { ok: true });
      }
      // dán khóa ngay trên bảng điều khiển (mã hóa Windows, không ghi ra nhật ký, không trả lại)
      if (req.method === 'POST' && u.pathname === '/api/key') {
        const b = await readBody(req);
        const wh = String(b.wh || '').trim(), push = String(b.push || '').trim(), url = String(b.url || '').trim().replace(/\/+$/, '');
        if (url && !/^https:\/\/[^\s/]+/.test(url)) return send(res, 400, { error: 'Địa chỉ AIGate phải bắt đầu bằng https://' });
        if ([wh, push].some((k) => k && (k.length > 500 || /\s/.test(k)))) return send(res, 400, { error: 'Khóa không hợp lệ (có dấu cách hoặc quá dài)' });
        if (!wh && !push && !url) return send(res, 400, { error: 'Chưa dán khóa nào' });
        for (const [name, v] of [['warehouse', wh], ['aigate', push]]) { if (!v) continue; const e = saveKey(name, v); if (e) return send(res, 500, { error: e }); delete keyCache[name]; }
        if (url) fs.writeFileSync(path.join(HOME, 'aigate.txt'), url);
        const st = { warehouse: keyState('warehouse'), aigate: keyState('aigate') };
        logDb('cai', `Cài khóa trên bảng điều khiển${wh ? ' (Warehouse)' : ''}${push ? ' (gửi AIGate)' : ''}`);
        if (wh && st.warehouse !== 'ok') return send(res, 500, { error: keyCache.warehouse?.err || 'Lưu rồi nhưng đọc lại không được' });
        return send(res, 200, { ok: true, st });
      }
      if (req.method === 'POST' && u.pathname === '/api/push') {
        if (state.running) return send(res, 409, { error: 'Đang lấy số, chờ xong' });
        const b = await readBody(req);
        state.running = true; state.step = 'Đẩy lên AIGate';
        if (b.force) logDb('day', 'Anh bấm Đẩy lại, cho phép bỏ đơn và công nợ không còn');
        try { return send(res, 200, { ok: true, out: await pushAll(loadCfg(), { force: b.force === true }) }); } finally { state.running = false; state.step = ''; }
      }
      if (req.method === 'POST' && u.pathname === '/api/config') {
        const b = await readBody(req); const c = loadCfg();
        if (b.push) for (const k of ['orders', 'customers', 'debts']) if (typeof b.push[k] === 'boolean') c.push[k] = b.push[k];
        if (typeof b.auto === 'boolean') c.auto = b.auto;
        if (b.staff === null || Array.isArray(b.staff)) {
          const next = b.staff === null ? null : [...new Set(b.staff.map(up).filter(Boolean))].slice(0, 300).sort();
          if (JSON.stringify(next) !== JSON.stringify(c.staff ?? null)) {
            c.staff = next;
            // đổi người: lần đẩy sau gửi lại 6 tháng chỉ của người được chọn, đơn và công nợ người bị bỏ tự mất trên AIGate
            db.prepare('DELETE FROM _push').run(); c.forceDrop = true;
            logDb('cai', next ? `Chỉ đẩy dữ liệu của: ${next.join(', ') || '(không ai)'}` : 'Đẩy dữ liệu của mọi nhân viên');
          }
        }
        saveCfg(c); logDb('cai', `Chọn đẩy: ${Object.entries(c.push).filter(([, v]) => v).map(([k]) => k).join(', ') || 'không đẩy gì'}; tự đẩy mỗi giờ ${c.auto ? 'bật' : 'tắt'}`);
        return send(res, 200, c);
      }
      if (req.method === 'GET' && u.pathname === '/api/server') return send(res, 200, await post('/api/wh/state'));
      if (req.method === 'POST' && u.pathname === '/api/server/delete') {
        const b = await readBody(req);
        if (!['orders', 'debts', 'customers'].includes(b.what)) return send(res, 400, { error: 'Lệnh xóa không hợp lệ' });
        const r = await post('/api/wh/delete', { what: b.what, months: Array.isArray(b.months) ? b.months : [] });
        const t = `Xóa trên AIGate (${b.what}${b.months?.length ? ' ' + b.months.join(', ') : ''}): ${JSON.stringify(r)}`; say(t); logDb('xoa', t);
        // xóa trên máy chủ rồi thì lần đẩy sau gửi lại từ đầu loại đó (nếu còn tick)
        db.prepare('DELETE FROM _push WHERE kind = ?').run(b.what);
        return send(res, 200, r);
      }
      // Đổi thư mục lưu: chép bản đầy đủ sang chỗ mới (VACUUM INTO), ghi lại chỗ mới rồi khởi động lại; chỗ cũ giữ nguyên
      if (req.method === 'POST' && u.pathname === '/api/folder') {
        const b = await readBody(req);
        const dir = String(b.dir || '').trim().replace(/[\\/]+$/, '');
        if (!path.isAbsolute(dir) || dir.length > 240 || /[<>"|?*]/.test(dir.slice(2))) return send(res, 400, { error: 'Đường dẫn thư mục không hợp lệ (vd C:\\Users\\Admin\\Desktop\\Công việc\\AI Gate)' });
        if (state.running) return send(res, 409, { error: 'Đang lấy số, chờ xong rồi đổi' });
        try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { return send(res, 400, { error: 'Không tạo được thư mục: ' + (e.code || e.message) }); }
        const w = canWrite(dir); if (w) return send(res, 400, { error: 'Không ghi được vào thư mục này: ' + w });
        const dst = path.join(dir, 'warehouse.db');
        if (path.resolve(dst) !== path.resolve(DB_FILE)) {
          if (fs.existsSync(dst)) return send(res, 409, { error: 'Thư mục này đã có warehouse.db. Chọn thư mục khác, hoặc xóa file đó trước.' });
          db.prepare('VACUUM INTO ?').run(dst);
        }
        fs.writeFileSync(path.join(HOME, 'thu-muc.txt'), dir);
        try { fs.unlinkSync(path.join(HOME, 'da-khoa-thu-muc-2.txt')); } catch {}
        logDb('cai', `Đổi thư mục lưu sang ${dir}`); say(`Đổi thư mục lưu sang ${dir}, khởi động lại`);
        send(res, 200, { ok: true, dir });
        setTimeout(() => process.exit(0), 300); // biểu tượng chữ A mở lại chương trình nền trong vòng 30 giây
        return;
      }
      if (req.method === 'POST' && u.pathname === '/api/open-folder') { if (WIN) spawn('explorer.exe', [DATA], { detached: true, stdio: 'ignore' }).unref(); return send(res, 200, { ok: true }); }
      if (req.method === 'POST' && u.pathname === '/api/quit') { send(res, 200, { ok: true }); setTimeout(() => process.exit(0), 200); return; }
      return send(res, 404, { error: 'Không có' });
    } catch (e) { return send(res, 400, { error: e.message }); }
  });
  srv.listen(PORT, '127.0.0.1', () => { serverUp = true; say(`Bảng điều khiển: http://127.0.0.1:${PORT} (dữ liệu: ${DATA}; ${lockState})`); });
  srv.on('error', (e) => { say('Không mở được bảng điều khiển: ' + e.message); if (e.code === 'EADDRINUSE') process.exit(0); });
  // lịch: mỗi phút xem đến giờ chưa (8h–21h, 60 phút một lần)
  if (!process.env.AIGW_NO_SCHEDULE) {
    const tick = () => {
      const h = +new Date(Date.now() + 7 * 3600000).toISOString().slice(11, 13);
      if (state.running || h < FROM_HOUR || h > TO_HOUR) return;
      const last = Math.max(state.startedAt || 0, ...db.prepare('SELECT lastRun FROM _sync').all().map((r) => r.lastRun || 0));
      if (Date.now() - last >= EVERY_MIN * 60000) runOnce({ push: loadCfg().auto });
    };
    setTimeout(tick, 20000); setInterval(tick, 60000);
  }
  return srv;
}

const cmd = process.argv[2] || 'serve';
if (cmd === 'serve') serve();
else if (cmd === 'sync') runOnce({ push: process.argv.includes('--push') }).then((r) => { console.log(JSON.stringify(r)); process.exit(r.ok ? 0 : 1); });
else if (cmd === 'token') console.log(TOKEN);
