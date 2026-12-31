// Nơi lưu dữ liệu Giao việc (0.46.0): SQLite một file trên chính máy chủ (thư viện gắn kèm lib/sqlite.mjs, chạy với mọi bản Node.js),
// hoặc các file JSON như 0.45.0 nếu không mở được SQLite. Hai cách cùng một bộ hàm, Sales và Calls không cần biết đang dùng cách nào.
// SQLite: DATA_DIR/giaoviec.db, mỗi lần ghi là một giao dịch (nhật ký rollback, synchronous=FULL); Node chạy một tiến trình nên
// các lượt ghi xếp hàng lần lượt, nhiều người ghi kết quả gọi cùng lúc không đè nhau.
import fs from 'node:fs';
import path from 'node:path';

const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return dflt; } };
const writeJson = (f, data) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(data, (k, v) => (k === '_newLog' ? undefined : v)), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); };
const CONFIG_KEYS = ['staff', 'alias', 'quota', 'pastes', 'custImports', 'wh'];
export const OWNER_LOG_MAX = 3000;

// ---------- Cách cũ: file JSON (0.45.0) ----------
export class FileSalesStore {
  constructor(dir) { this.dir = dir; this.kind = 'file'; fs.mkdirSync(dir, { recursive: true }); this._m = new Map(); }
  monthFile(ym) { if (!/^\d{4}-\d{2}$/.test(ym)) throw Error('Tháng không hợp lệ'); return path.join(this.dir, `orders-${ym}.json`); }
  months() { try { return fs.readdirSync(this.dir).map((f) => /^orders-(\d{4}-\d{2})\.json$/.exec(f)?.[1]).filter(Boolean).sort(); } catch { return []; } }
  getMonth(ym) {
    const f = this.monthFile(ym);
    let st; try { st = fs.statSync(f); } catch { return { orders: {} }; }
    const c = this._m.get(ym);
    if (c && c.mtime === st.mtimeMs) return c.data;
    const data = readJson(f, { orders: {} });
    if (!data.orders || typeof data.orders !== 'object') data.orders = {};
    this._m.set(ym, { mtime: st.mtimeMs, data });
    return data;
  }
  putMonth(ym, data) { writeJson(this.monthFile(ym), data); this._m.delete(ym); }
  catalogVersion() { try { return fs.statSync(path.join(this.dir, 'customers.json')).mtimeMs; } catch { return 0; } }
  getCatalog() { const d = readJson(path.join(this.dir, 'customers.json'), { list: {} }); if (!d.list || typeof d.list !== 'object') d.list = {}; return d; }
  putCatalog(data) { writeJson(path.join(this.dir, 'customers.json'), data); }
  getConfig() { return { staff: {}, owners: {}, pastes: [], ...readJson(path.join(this.dir, 'config.json'), {}) }; }
  putConfig(c) { writeJson(path.join(this.dir, 'config.json'), c); }
  // khối dữ liệu riêng (công nợ 0.48.0): không nằm trong config để config nhẹ
  getBlob(k) { if (!/^[a-z0-9-]{1,40}$/.test(k)) throw Error('Tên không hợp lệ'); return readJson(path.join(this.dir, `blob-${k}.json`), null); }
  putBlob(k, v) { if (!/^[a-z0-9-]{1,40}$/.test(k)) throw Error('Tên không hợp lệ'); writeJson(path.join(this.dir, `blob-${k}.json`), v); }
}
export class FileCallStore {
  constructor(dir) { this.dir = dir; this.kind = 'file'; fs.mkdirSync(dir, { recursive: true }); }
  udir(u) { if (!/^[a-z0-9._@-]{1,60}$/i.test(u)) throw Error('Tên không hợp lệ'); return path.join(this.dir, u); }
  getDay(u, day) { return readJson(path.join(this.udir(u), day + '.json'), null); }
  putDay(u, day, d) { writeJson(path.join(this.udir(u), day + '.json'), d); }
  days(u) { try { return fs.readdirSync(this.udir(u)).map((f) => /^(\d{4}-\d{2}-\d{2})\.json$/.exec(f)?.[1]).filter(Boolean).sort(); } catch { return []; } }
  users() { try { return fs.readdirSync(this.dir).filter((f) => /^[a-z0-9._@-]{1,60}$/i.test(f) && fs.statSync(path.join(this.dir, f)).isDirectory()); } catch { return []; } }
  getLog(u) { return readJson(path.join(this.udir(u), 'log.json'), {}); }
  putLog(u, l) { writeJson(path.join(this.udir(u), 'log.json'), l); }
}

// ---------- Cách mới: SQLite ----------
export class SqlStore {
  constructor(file, DatabaseSync) {
    this.file = file; this.kind = 'sqlite';
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    try { fs.chmodSync(file, 0o600); } catch {}
    this.db.exec(`PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=OFF;
      CREATE TABLE IF NOT EXISTS orders(so TEXT PRIMARY KEY, ym TEXT NOT NULL, d TEXT NOT NULL, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS orders_ym ON orders(ym);
      CREATE TABLE IF NOT EXISTS customers(id TEXT PRIMARY KEY, code TEXT, name TEXT, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS owners(id TEXT PRIMARY KEY, u TEXT NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS owner_log(n INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS call_days(u TEXT NOT NULL, day TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(u, day));
      CREATE TABLE IF NOT EXISTS call_log(u TEXT PRIMARY KEY, data TEXT NOT NULL);`);
    this._m = new Map(); this._cat = null; this._catVer = 1; this._cfg = null;
    const q = (s) => this.db.prepare(s);
    this.q = {
      months: q('SELECT DISTINCT ym FROM orders ORDER BY ym'),
      month: q('SELECT so, data FROM orders WHERE ym = ?'),
      delMonth: q('DELETE FROM orders WHERE ym = ?'),
      putOrder: q('INSERT OR REPLACE INTO orders(so, ym, d, data) VALUES (?, ?, ?, ?)'),
      cats: q('SELECT id, data FROM customers'),
      delCats: q('DELETE FROM customers'),
      putCat: q('INSERT OR REPLACE INTO customers(id, code, name, data) VALUES (?, ?, ?, ?)'),
      kvGet: q('SELECT v FROM kv WHERE k = ?'),
      kvAll: q('SELECT k, v FROM kv'),
      kvPut: q('INSERT OR REPLACE INTO kv(k, v) VALUES (?, ?)'),
      owners: q('SELECT id, data FROM owners'),
      delOwners: q('DELETE FROM owners'),
      putOwner: q('INSERT OR REPLACE INTO owners(id, u, data) VALUES (?, ?, ?)'),
      logs: q(`SELECT data FROM owner_log ORDER BY n DESC LIMIT ${OWNER_LOG_MAX}`),
      putLogRow: q('INSERT INTO owner_log(at, data) VALUES (?, ?)'),
      trimLog: q(`DELETE FROM owner_log WHERE n <= (SELECT MAX(n) FROM owner_log) - ${OWNER_LOG_MAX}`),
      day: q('SELECT data FROM call_days WHERE u = ? AND day = ?'),
      putDay: q('INSERT OR REPLACE INTO call_days(u, day, data) VALUES (?, ?, ?)'),
      days: q('SELECT day FROM call_days WHERE u = ? ORDER BY day'),
      users: q('SELECT DISTINCT u FROM call_days UNION SELECT u FROM call_log'),
      log: q('SELECT data FROM call_log WHERE u = ?'),
      putLog: q('INSERT OR REPLACE INTO call_log(u, data) VALUES (?, ?)'),
    };
  }
  tx(fn) { this.db.exec('BEGIN IMMEDIATE'); try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { try { this.db.exec('ROLLBACK'); } catch {} throw e; } }
  meta(k) { const r = this.q.kvGet.get('meta:' + k); return r ? JSON.parse(r.v) : null; }
  setMeta(k, v) { this.q.kvPut.run('meta:' + k, JSON.stringify(v)); }
  getBlob(k) { return this.meta('blob-' + k); }
  putBlob(k, v) { this.setMeta('blob-' + k, v); }

  months() { return this.q.months.all().map((r) => r.ym); }
  getMonth(ym) {
    if (this._m.has(ym)) return this._m.get(ym);
    const orders = {}; for (const r of this.q.month.all(ym)) orders[r.so] = JSON.parse(r.data);
    const data = { orders }; this._m.set(ym, data); return data;
  }
  putMonth(ym, data) {
    this.tx(() => { this.q.delMonth.run(ym); for (const [so, x] of Object.entries(data.orders || {})) this.q.putOrder.run(so, ym, x.d, JSON.stringify(x)); });
    this._m.delete(ym);
  }
  catalogVersion() { return this._catVer; }
  getCatalog() {
    if (!this._cat) { const list = {}; for (const r of this.q.cats.all()) list[r.id] = JSON.parse(r.data); this._cat = list; }
    return { list: structuredClone(this._cat) };
  }
  putCatalog(data) {
    const list = data.list || {};
    this.tx(() => { this.q.delCats.run(); for (const [id, x] of Object.entries(list)) this.q.putCat.run(id, x.code || '', x.name || '', JSON.stringify(x)); });
    this._cat = structuredClone(list); this._catVer++;
  }
  getConfig() {
    if (!this._cfg) {
      const c = { staff: {}, owners: {}, pastes: [] };
      for (const r of this.q.kvAll.all()) if (!r.k.startsWith('meta:')) c[r.k] = JSON.parse(r.v);
      for (const r of this.q.owners.all()) c.owners[r.id] = JSON.parse(r.data);
      c.ownerLog = this.q.logs.all().map((r) => JSON.parse(r.data));
      this._cfg = c;
    }
    return structuredClone(this._cfg);
  }
  putConfig(c) {
    const fresh = c._newLog || [];
    this.tx(() => {
      for (const k of CONFIG_KEYS) if (c[k] !== undefined) this.q.kvPut.run(k, JSON.stringify(c[k]));
      this.q.delOwners.run();
      for (const [id, x] of Object.entries(c.owners || {})) this.q.putOwner.run(id, x.u || '', JSON.stringify(x));
      // nhật ký đổi người giữ: chỉ thêm các dòng mới (cũ trước mới sau), giữ 3.000 dòng gần nhất
      for (const rec of [...fresh].reverse()) this.q.putLogRow.run(rec.at || Date.now(), JSON.stringify(rec));
      if (fresh.length) this.q.trimLog.run();
    });
    delete c._newLog;
    this._cfg = null;
  }

  // việc gọi
  getDay(u, day) { const r = this.q.day.get(u, day); return r ? JSON.parse(r.data) : null; }
  putDay(u, day, d) { this.q.putDay.run(u, day, JSON.stringify(d)); }
  days(u) { return this.q.days.all(u).map((r) => r.day); }
  users() { return this.q.users.all().map((r) => r.u); }
  getLog(u) { const r = this.q.log.get(u); return r ? JSON.parse(r.data) : {}; }
  putLog(u, l) { this.q.putLog.run(u, JSON.stringify(l)); }

  // Bản chụp an toàn khi máy đang chạy (cho bộ sao lưu): VACUUM INTO ra một file riêng
  snapshot(out) {
    fs.rmSync(out, { force: true });
    this.db.prepare('VACUUM INTO ?').run(out);
    try { fs.chmodSync(out, 0o600); } catch {}
    return fs.statSync(out).size;
  }
  counts() {
    const n = (t) => this.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
    return { orders: n('orders'), customers: n('customers'), owners: n('owners'), ownerLog: n('owner_log'), callDays: n('call_days') };
  }
  close() { try { this.db.close(); } catch {} }
}

// Lần đầu chạy SQLite: chép dữ liệu file JSON của 0.45.0 sang, không xóa file cũ (để làm bản dự phòng).
export function migrateFromFiles(sql, { salesDir, callsDir }) {
  if (sql.meta('migrated')) return { skipped: true };
  const fileSales = new FileSalesStore(salesDir), fileCalls = new FileCallStore(callsDir);
  const r = { orders: 0, customers: 0, owners: 0, callDays: 0, users: 0 };
  sql.tx(() => {
    for (const ym of fileSales.months()) {
      const m = fileSales.getMonth(ym).orders;
      for (const [so, x] of Object.entries(m)) { sql.q.putOrder.run(so, ym, x.d, JSON.stringify(x)); r.orders++; }
    }
    const cat = fileSales.getCatalog().list;
    for (const [id, x] of Object.entries(cat)) { sql.q.putCat.run(id, x.code || '', x.name || '', JSON.stringify(x)); r.customers++; }
    const c = fileSales.getConfig();
    for (const k of CONFIG_KEYS) if (c[k] !== undefined) sql.q.kvPut.run(k, JSON.stringify(c[k]));
    for (const [id, x] of Object.entries(c.owners || {})) { sql.q.putOwner.run(id, x.u || '', JSON.stringify(x)); r.owners++; }
    for (const rec of [...(c.ownerLog || [])].reverse()) sql.q.putLogRow.run(rec.at || 0, JSON.stringify(rec));
    for (const u of fileCalls.users()) {
      r.users++;
      for (const day of fileCalls.days(u)) { const d = fileCalls.getDay(u, day); if (d) { sql.q.putDay.run(u, day, JSON.stringify(d)); r.callDays++; } }
      const lg = fileCalls.getLog(u); if (Object.keys(lg).length) sql.q.putLog.run(u, JSON.stringify(lg));
    }
    sql.setMeta('migrated', { at: Date.now(), from: 'json', ...r });
  });
  sql._m.clear(); sql._cat = null; sql._catVer++; sql._cfg = null;
  const note = 'Từ bản 0.46.0, dữ liệu Giao việc nằm trong giaoviec.db (SQLite). Các file ở thư mục này là bản cũ giữ lại làm dự phòng, AIGate không đọc nữa.\n';
  for (const d of [salesDir, callsDir]) if (fs.existsSync(d)) try { fs.writeFileSync(path.join(d, 'DA_CHUYEN_SANG_SQLITE.txt'), note); } catch {}
  return r;
}
