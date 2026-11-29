// Kiểm thử hàng đợi lệnh quản trị: cổng xếp lệnh → ops.mjs (chế độ khô) xử lý → cổng đọc kết quả; tải gói.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-ops-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5598', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, raw) {
  const r = await fetch('http://127.0.0.1:5598' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, 'content-type': raw ? 'application/octet-stream' : 'application/json' }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
const dryRun = () => spawnSync(process.execPath, [path.join(ROOT, 'ops/ops.mjs')], { env: { ...process.env, OPS_DIR: path.join(tmp, 'ops'), OPS_DRY: '1' }, encoding: 'utf8' });
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });

  let r = await call('/api/admin/ops', { action: 'rm -rf /' });
  assert.equal(r.status, 400);
  r = await call('/api/admin/ops', { action: 'stop' });
  assert.equal(r.status, 400); // cần xác nhận
  r = await call('/api/admin/ops', { action: 'status' });
  assert.equal(r.status, 200);
  const id = r.j.id;
  assert.ok(fs.existsSync(path.join(tmp, 'ops/queue', id + '.json')));
  r = await call('/api/admin/ops/' + id);
  assert.equal(r.j.state, 'queued');
  dryRun();
  assert.equal(fs.readdirSync(path.join(tmp, 'ops/queue')).length, 0);
  r = await call('/api/admin/ops/' + id);
  assert.equal(r.j.state, 'done'); assert.equal(r.j.ok, true);
  assert.match(r.j.out, /journalctl -u vt-zalo-duty/);
  console.log('✓ hàng đợi lệnh + chạy khô');

  // lệnh lạ chèn thẳng vào hàng đợi cũng bị từ chối
  fs.writeFileSync(path.join(tmp, 'ops/queue/evil.json'), JSON.stringify({ id: 'eviltest1', action: 'bash' }));
  dryRun();
  const ev = JSON.parse(fs.readFileSync(path.join(tmp, 'ops/results/eviltest1.json'), 'utf8'));
  assert.equal(ev.ok, false); assert.match(ev.error, /không có trong danh sách/);
  console.log('✓ chặn lệnh ngoài danh sách');

  r = await call('/api/admin/ops-upload', Buffer.from('not a tgz at all, definitely not gzip data here................................................................'), true);
  assert.equal(r.status, 400);
  const tgz = zlib.gzipSync(Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919) % 251)));
  r = await call('/api/admin/ops-upload', tgz, true);
  assert.equal(r.status, 200); assert.equal(r.j.size, tgz.length);
  assert.ok(fs.existsSync(path.join(tmp, 'ops/upload.tgz')));
  console.log('✓ tải gói');

  // người không phải quản trị
  await call('/api/admin/users', { u: 'kho1', pw: 'kho123456' });
  cookie = '';
  await call('/api/login', { u: 'kho1', pw: 'kho123456' });
  r = await call('/api/admin/ops', { action: 'status' });
  assert.equal(r.status, 403);
  console.log('✓ chỉ quản trị');
} finally { srv.kill(); }
console.log('TẤT CẢ ĐẠT (lệnh quản trị)');
