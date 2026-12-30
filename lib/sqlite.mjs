// Mở SQLite bằng thư viện gắn kèm (lib/vendor/node-sqlite3-wasm, WebAssembly): chạy với mọi bản Node.js từ 20,
// không cần cài thêm gì. Bọc lại thành cùng kiểu hàm với node:sqlite (exec, prepare().run/get/all) để SqlStore dùng chung.
import { createRequire } from 'node:module';

let Lib = null;
function lib() {
  if (!Lib) Lib = createRequire(import.meta.url)('./vendor/node-sqlite3-wasm/node-sqlite3-wasm.js');
  return Lib;
}

export class WasmDatabaseSync {
  constructor(file) { this.db = new (lib().Database)(file); }
  exec(sql) { this.db.exec(sql); }
  prepare(sql) {
    const db = this.db;
    return {
      run: (...a) => db.run(sql, a.length ? a : undefined),
      get: (...a) => db.get(sql, a.length ? a : undefined) ?? undefined,
      all: (...a) => db.all(sql, a.length ? a : undefined),
    };
  }
  close() { this.db.close(); }
}

export const sqliteVersion = () => { const d = new WasmDatabaseSync(':memory:'); try { return d.prepare('SELECT sqlite_version() v').get().v; } finally { d.close(); } };
