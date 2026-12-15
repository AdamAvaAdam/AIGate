// Kiểm thử sổ chi phí đọc dần (không đọc lại cả sổ mỗi câu hỏi) và khóa đăng nhập.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-usagecache-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5731', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const mk = () => { let cookie = ''; return async (p, body) => {
  const r = await fetch('http://127.0.0.1:5731' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json().catch(() => ({})) };
}; };
const line = (o) => JSON.stringify({ at: Date.now(), day: new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10), model: 'claude-haiku-5-5', ...o }) + '\n';
const U = path.join(tmp, 'usage.jsonl');
try {
  const admin = mk();
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await admin('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await admin('/api/login', { u: 'dung', pw: 'matkhau123' });
  await admin('/api/admin/settings', { defaultDailyVnd: 10000 });
  let r = await admin('/api/admin/users', { u: 'nv1', name: 'NV 1', pw: 'matkhau123' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const nv = mk();
  r = await nv('/api/login', { u: 'nv1', pw: 'matkhau123' }); assert.equal(r.status, 200);

  r = await nv('/api/me/usage'); assert.equal(r.j.usedPct ?? r.j.usage?.usedPct ?? 0, 0, JSON.stringify(r.j));
  const pctOf = (j) => j.usedPct ?? j.usage?.usedPct;
  fs.appendFileSync(U, line({ u: 'nv1', vnd: 5000 }));
  r = await nv('/api/me/usage'); assert.equal(pctOf(r.j), 50, JSON.stringify(r.j));
  // dòng ghi dở (chưa xuống dòng) chưa được tính, ghi xong thì tính
  fs.appendFileSync(U, line({ u: 'nv1', vnd: 2500 }).trimEnd());
  r = await nv('/api/me/usage'); assert.equal(pctOf(r.j), 50);
  fs.appendFileSync(U, '\n');
  r = await nv('/api/me/usage'); assert.equal(pctOf(r.j), 75);
  fs.appendFileSync(U, line({ u: 'nv1', vnd: 2500 }));
  r = await nv('/api/chat', { text: 'hỏi' }); assert.equal(r.status, 429, 'hết hạn mức phải chặn');
  console.log('✓ sổ chi phí đọc phần ghi thêm, hết hạn mức vẫn chặn');
  // thay cả tệp (khôi phục sao lưu) → đọc lại từ đầu
  fs.writeFileSync(U + '.new', line({ u: 'nv1', vnd: 1000 })); fs.renameSync(U + '.new', U);
  r = await nv('/api/me/usage'); assert.equal(pctOf(r.j), 10);
  fs.writeFileSync(U, ''); // ngắn đi
  r = await nv('/api/me/usage'); assert.equal(pctOf(r.j), 0);
  fs.rmSync(U);
  r = await nv('/api/me/usage'); assert.equal(pctOf(r.j), 0);
  console.log('✓ sổ bị thay / xóa thì đọc lại từ đầu');

  // khóa đăng nhập: 5 lần sai một tài khoản → khóa tài khoản đó, người khác cùng IP vẫn vào được
  const x = mk();
  for (let i = 0; i < 5; i++) { r = await x('/api/login', { u: 'nv1', pw: 'sai' + i }); assert.equal(r.status, 401); }
  r = await x('/api/login', { u: 'nv1', pw: 'matkhau123' }); assert.equal(r.status, 429);
  r = await x('/api/login', { u: 'dung', pw: 'matkhau123' }); assert.equal(r.status, 200);
  console.log('✓ khóa đăng nhập theo tài khoản, người khác cùng IP vẫn vào');
  console.log('OK');
} finally { srv.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
