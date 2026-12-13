// Kiểm thử sao lưu: đặt mật khẩu → sao lưu → laptop lấy danh sách & tải bằng mã tải → giải mã đúng mật khẩu, sai mật khẩu bị từ chối,
// thư mục sao lưu không lồng vào bản sao lưu, chỉ quản trị cao nhất dùng được, giữ đúng số bản.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { makeBackup, decryptBackup, listBackups, deriveKey } from '../lib/backup.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-bk-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-bk-work-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5408', DATA_DIR: tmp }, stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => srv.stdout.once('data', r));
const B = 'http://127.0.0.1:5408';
let cookie = '';
async function call(p, body, headers = {}) {
  const r = await fetch(B + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, 'content-type': 'application/json', ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, j: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
const PASS = 'mat-khau-sao-luu-2026';
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/users', { u: 'nv1', name: 'Nhân viên 1', pw: 'matkhau123' });

  let r = await call('/api/admin/backup', { on: true });
  assert.equal(r.status, 400, 'chưa có mật khẩu thì không bật được');
  r = await call('/api/admin/backup', { pass: 'ngan' });
  assert.equal(r.status, 400);
  r = await call('/api/admin/backup', { pass: PASS, on: true, hour: 22, keep: 3 });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  r = await call('/api/admin/backup');
  assert.equal(r.j.on, true); assert.equal(r.j.hasPass, true); assert.equal(r.j.keyEnc, undefined); assert.equal(r.j.salt, undefined);
  const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'backup.json'), 'utf8'));
  assert.ok(!JSON.stringify(saved).includes(PASS), 'không lưu mật khẩu dạng chữ');
  console.log('✓ đặt mật khẩu sao lưu');

  r = await call('/api/admin/backup/run', {});
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const name = r.j.name;
  assert.match(name, /^aigate-\d{4}-\d{2}-\d{2}-\d{4}\.aigbk$/);
  const onDisk = path.join(tmp, 'backups', name);
  assert.ok(fs.existsSync(onDisk));
  assert.equal(fs.statSync(onDisk).mode & 0o077, 0, 'tệp sao lưu chỉ chủ đọc được');
  console.log('✓ sao lưu ngay');

  // Laptop: chưa có mã tải → từ chối
  r = await call('/api/backup/list', undefined, { authorization: 'Bearer ' + 'x'.repeat(43) });
  assert.equal(r.status, 401);
  r = await call('/api/admin/backup/laptop', {}, { 'x-forwarded-host': 'ai.workshub.cloud' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const script = r.j.script;
  const token = /\$token = '([^']+)'/.exec(script)[1];
  assert.ok(script.startsWith('﻿'));
  assert.ok(script.includes("$url = 'https://ai.workshub.cloud'"));
  assert.ok(script.includes("-At '22:45'"));
  assert.match(script, /@'\r?\n[\s\S]*\n'@\r?\n/);
  const runner = /@'\n([\s\S]*?)\n'@/.exec(script)[1];
  assert.ok(!runner.includes(token), 'tệp chạy hằng ngày không chứa mã tải');
  assert.ok(!JSON.stringify(JSON.parse(fs.readFileSync(path.join(tmp, 'backup.json'), 'utf8'))).includes(token), 'máy chủ chỉ giữ băm của mã tải');
  console.log('✓ bộ cài laptop');

  const auth = { authorization: 'Bearer ' + token };
  r = await call('/api/backup/list', undefined, auth);
  assert.equal(r.status, 200);
  assert.equal(r.j.files[0].name, name);
  const file = await call('/api/backup/file/' + name, undefined, auth);
  assert.equal(file.status, 200);
  assert.equal(crypto.createHash('sha256').update(file.j).digest('hex'), r.j.files[0].sha256);
  r = await call('/api/backup/file/' + encodeURIComponent('../users.json'), undefined, auth);
  assert.equal(r.status, 404);
  r = await call('/api/backup/file/' + name);
  assert.equal(r.status, 401, 'không có mã thì không tải được');
  r = await call('/api/admin/backup');
  assert.equal(r.j.lastPull.name, name);
  console.log('✓ laptop lấy danh sách và tải, SHA-256 khớp');

  // Giải mã: đúng mật khẩu → có dữ liệu, không có thư mục backups bên trong; sai mật khẩu → lỗi
  const enc = path.join(work, name); fs.writeFileSync(enc, file.j);
  await assert.rejects(decryptBackup(enc, 'sai-mat-khau-roi', path.join(work, 'x.tgz')), /Sai mật khẩu/);
  const tgz = path.join(work, 'data.tar.gz');
  await decryptBackup(enc, PASS, tgz);
  const list = spawnSync('tar', ['-tzf', tgz], { encoding: 'utf8' }).stdout;
  assert.ok(list.includes('./users.json') && list.includes('./secret.key'));
  assert.ok(!/\.\/backups\//.test(list), 'không lồng bản sao lưu vào nhau');
  // Sửa 1 byte → bị phát hiện
  const bad = Buffer.from(file.j); bad[100] ^= 1; fs.writeFileSync(enc, bad);
  await assert.rejects(decryptBackup(enc, PASS, path.join(work, 'y.tgz')), /Sai mật khẩu|hỏng/);
  console.log('✓ giải mã đúng mật khẩu, phát hiện sai mật khẩu và tệp bị sửa');

  // Công cụ khôi phục
  fs.writeFileSync(enc, file.j);
  const rs = spawnSync(process.execPath, [path.join(ROOT, 'tools/restore.mjs'), enc, path.join(work, 'mo')], { env: { ...process.env, AIGATE_BACKUP_PASS: PASS }, encoding: 'utf8' });
  assert.equal(rs.status, 0, rs.stderr);
  assert.ok(JSON.parse(fs.readFileSync(path.join(work, 'mo', 'users.json'), 'utf8')).some((x) => x.u === 'nv1'));
  console.log('✓ công cụ khôi phục mở được bản sao lưu');

  // Nhân viên thường không đụng được
  await call('/api/logout', {});
  await call('/api/login', { u: 'nv1', pw: 'matkhau123' });
  for (const [p, b] of [['/api/admin/backup', undefined], ['/api/admin/backup/run', {}], ['/api/admin/backup/laptop', {}]]) {
    r = await call(p, b); assert.equal(r.status, 403, p);
  }
  console.log('✓ chỉ quản trị cao nhất');

  // Giữ đúng số bản
  const dir = path.join(work, 'xoay'); const data = path.join(work, 'du-lieu');
  fs.mkdirSync(data); fs.writeFileSync(path.join(data, 'a.json'), '{}');
  const salt = crypto.randomBytes(16), key = deriveKey('abcabcabcabc', salt);
  for (let i = 0; i < 5; i++) await makeBackup({ dataDir: data, outDir: dir, key, salt, keep: 3, now: new Date(Date.UTC(2026, 11, 10 + i, 15)), minFree: 0 });
  assert.deepEqual(listBackups(dir).map((x) => x.name), ['aigate-2026-12-14-2200.aigbk', 'aigate-2026-12-13-2200.aigbk', 'aigate-2026-12-12-2200.aigbk']);
  assert.equal(fs.readdirSync(dir).filter((n) => n.endsWith('.sha256')).length, 3);
  // Ổ không đủ chỗ → không sao lưu
  await assert.rejects(makeBackup({ dataDir: data, outDir: dir, key, salt, minFree: Number.MAX_SAFE_INTEGER }), /còn ít chỗ trống/);
  console.log('✓ giữ đúng số bản, ổ đầy thì dừng');

  // Tự sao lưu theo giờ hẹn (giờ hẹn 0h → chạy ngay ở lần kiểm tra đầu, mỗi ngày một lần)
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-bk2-'));
  const s2 = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5409', DATA_DIR: tmp2, BACKUP_TICK_MS: '300' }, stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((x) => s2.stdout.once('data', x));
  try {
    const sk = crypto.randomBytes(16);
    fs.writeFileSync(path.join(tmp2, 'backup.json'), JSON.stringify({ on: true, hour: 0, keep: 3, salt: sk.toString('hex'), keyEnc: '' }));
    await new Promise((x) => setTimeout(x, 1500));
    assert.equal(listBackups(path.join(tmp2, 'backups')).length, 0, 'chưa có khóa thì không chạy');
    // Đặt mật khẩu qua giao diện của máy chủ 2
    const c0 = cookie; cookie = '';
    const code2 = fs.readFileSync(path.join(tmp2, 'setup-code.txt'), 'utf8').trim();
    const call2 = (p, b) => fetch('http://127.0.0.1:5409' + p, { method: b ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }).then(async (r) => { const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]; return r.json(); });
    await call2('/api/setup', { code: code2, u: 'dung', pw: 'matkhau123' });
    await call2('/api/login', { u: 'dung', pw: 'matkhau123' });
    await call2('/api/admin/backup', { pass: PASS, on: true, hour: 0 });
    for (let i = 0; i < 40 && !listBackups(path.join(tmp2, 'backups')).length; i++) await new Promise((x) => setTimeout(x, 250));
    assert.equal(listBackups(path.join(tmp2, 'backups')).length, 1);
    const st = await call2('/api/admin/backup');
    assert.equal(st.last.by, 'tự động'); assert.equal(st.last.ok, true);
    await new Promise((x) => setTimeout(x, 1200));
    assert.equal(listBackups(path.join(tmp2, 'backups')).length, 1, 'một ngày chỉ một bản tự động');
    cookie = c0;
  } finally { s2.kill(); }
  console.log('✓ tự sao lưu theo giờ hẹn, mỗi ngày một lần');
} finally {
  srv.kill();
  fs.rmSync(work, { recursive: true, force: true });
}
console.log('TẤT CẢ ĐẠT (sao lưu)');
