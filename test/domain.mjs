// Kiểm thử đổi tên miền: chặn tên sai, chặn khi DNS chưa trỏ về máy chủ, chỉ quản trị cao nhất.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-dom-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5709', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const jar = {}; let who = '';
const call = async (p, b, host) => { const r = await fetch('http://127.0.0.1:5709' + p, { method: b ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '', ...(host ? { 'x-forwarded-host': host } : {}) }, body: b && JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0]; return { status: r.status, j: await r.json() }; };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  who = 'dung'; await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  const g = (await call('/api/admin/domain', null, '222-255-181-177.sslip.io')).j;
  assert.equal(g.ip, '222.255.181.177'); assert.equal(g.domain, '');
  for (const bad of ['khong co cham', 'x.sslip.io', 'a..vn', '-a.vn']) assert.equal((await call('/api/admin/domain', { domain: bad, ip: g.ip })).status, 400, bad);
  const r = await call('/api/admin/domain', { domain: 'https://ai.ten-mien-chua-tro-xyz123.vn/', ip: g.ip });
  assert.equal(r.status, 400); assert.match(r.j.error, /chưa trỏ|đang trỏ/);
  assert.ok(!fs.existsSync(path.join(tmp, 'domain.txt')), 'DNS chưa trỏ thì không lưu, không cài lại');
  assert.equal(fs.readdirSync(path.join(tmp, 'ops', 'queue')).length, 0);
  await call('/api/admin/users/bulk', { items: [{ u: 'qt.phu', name: 'QT phụ', pw: 'matkhau123', createIfMissing: true }] });
  await call('/api/admin/users', { u: 'qt.phu', role: 'admin' });
  who = 'qt'; await call('/api/login', { u: 'qt.phu', pw: 'matkhau123' });
  assert.equal((await call('/api/admin/domain')).status, 403);
  console.log('✓ chặn tên miền sai, chặn khi DNS chưa trỏ về máy chủ, quản trị phụ không đổi được');
  // bộ cài đọc tên miền đã lưu
  const sh = fs.readFileSync(path.join(ROOT, 'install.sh'), 'utf8');
  const part = sh.slice(sh.indexOf('# Tên miền riêng: lệnh cài'), sh.indexOf('cat >/etc/caddy/Caddyfile'));
  fs.writeFileSync(path.join(tmp, 'domain.txt'), 'ai.tenmien.vn\n');
  const out = execFileSync('bash', ['-c', `DATA=${tmp}; IP=1.2.3.4\n${part}\necho "$SITE|$MAIN"`]).toString().trim();
  assert.equal(out, 'ai.tenmien.vn, 1-2-3-4.sslip.io|ai.tenmien.vn');
  console.log('✓ bộ cài dùng tên miền đã lưu, giữ cả địa chỉ sslip cũ');
} finally { srv.kill(); }
console.log('TẤT CẢ ĐẠT (tên miền)');
