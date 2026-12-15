// Kiểm thử cập nhật an toàn: kéo mã (khóa chỉ đọc hỏng thì kéo HTTPS), theo main hoặc theo bản đánh số,
// bỏ quyền ghi thư mục mã trong dịch vụ, cổng xếp lệnh cập nhật vào hàng đợi khi bộ chạy lệnh mới đã cài.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-upd-'));
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', ...a], { cwd, encoding: 'utf8' }).trim();

// Kho "GitHub" giả: main có 3 bản, thẻ v0.2.0 và v0.10.0 (so số, không so chữ)
const src = path.join(tmp, 'src'); fs.mkdirSync(src);
git(src, 'init', '-q');
for (const [i, tag] of [[1, 'v0.2.0'], [2, 'v0.10.0'], [3, null]]) {
  fs.writeFileSync(path.join(src, 'f.txt'), 'ban ' + i);
  git(src, 'add', '.'); git(src, 'commit', '-q', '-m', 'ban ' + i);
  if (tag) git(src, 'tag', tag);
}
const bare = path.join(tmp, 'bare.git');
git(tmp, 'clone', '-q', '--bare', src, bare);
const app = path.join(tmp, 'app');
git(tmp, 'clone', '-q', bare, app);
git(app, 'reset', '-q', '--hard', 'HEAD~2'); // máy chủ đang ở bản cũ

// Khóa giả (máy thử không có ssh): kéo bằng khóa thất bại thì phải lùi về HTTPS
const keydir = path.join(tmp, 'keys'); fs.mkdirSync(keydir);
fs.writeFileSync(path.join(keydir, 'deploy_key'), 'x'); fs.writeFileSync(path.join(keydir, 'deploy_key.pub'), 'ssh-ed25519 AAAAtest aigate-chi-doc@vps');
process.env.AIGATE_KEYDIR = keydir;
const ops = await import(path.join(ROOT, 'ops/ops.mjs'));

try {
  let r = ops.pullCode({ app, mode: 'main', sshUrls: ['ssh://git@127.0.0.1:1/khong/co.git'], httpsUrl: bare, useKey: true });
  assert.match(r, /ban 3/);
  assert.equal(fs.readFileSync(path.join(app, 'f.txt'), 'utf8'), 'ban 3');
  assert.equal(JSON.parse(fs.readFileSync(path.join(keydir, 'key-state.json'), 'utf8')).ok, false);
  assert.match(fs.readFileSync(path.join(keydir, 'github_known_hosts'), 'utf8'), /^github\.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl$/m);
  console.log('✓ khóa chưa được nhận thì kéo HTTPS, lên bản mới nhất main');

  r = ops.pullCode({ app, mode: 'tag', sshUrls: [], httpsUrl: bare, useKey: false });
  assert.match(r, /ban 2/);
  assert.equal(fs.readFileSync(path.join(app, 'f.txt'), 'utf8'), 'ban 2');
  console.log('✓ chế độ bản đánh số: lên v0.10.0 (lớn hơn v0.2.0)');

  assert.throws(() => ops.pullCode({ app, mode: 'main', sshUrls: ['ssh://git@127.0.0.1:1/x.git'], httpsUrl: path.join(tmp, 'khong-co.git'), useKey: true }), /Deploy keys/);
  assert.equal(fs.readFileSync(path.join(app, 'f.txt'), 'utf8'), 'ban 2'); // không đổi khi không kéo được
  console.log('✓ kho riêng tư mà chưa có khóa: báo cần thêm Deploy key, mã giữ nguyên');

  const unit = '[Service]\nUser=aigate\nProtectSystem=strict\nReadWritePaths=/var/lib/aigate /opt/aigate\nPrivateTmp=true\n';
  assert.equal(ops.fixUnitText(unit), unit.replace('ReadWritePaths=/var/lib/aigate /opt/aigate', 'ReadWritePaths=/var/lib/aigate'));
  assert.equal(ops.cleanMode('tag'), 'tag'); assert.equal(ops.cleanMode('$(rm)'), 'main');
  const inst = fs.readFileSync(path.join(ROOT, 'install.sh'), 'utf8');
  assert.match(inst, /^ReadWritePaths=\$DATA$/m);
  assert.doesNotMatch(inst, /ReadWritePaths=.*\$APP/);
  assert.match(inst, /chown -R root:root "\$APP"/);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'ops/ops.mjs'), 'utf8'), /raw\.githubusercontent/);
  console.log('✓ dịch vụ chỉ ghi được thư mục dữ liệu; cài lại không tải install.sh qua mạng');

  // Chạy khô lệnh cập nhật qua hàng đợi
  const opsDir = path.join(tmp, 'opsdry');
  fs.mkdirSync(path.join(opsDir, 'queue'), { recursive: true });
  fs.writeFileSync(path.join(opsDir, 'queue', 'a.json'), JSON.stringify({ id: 'updtest01', action: 'update-aigate', mode: 'tag' }));
  spawnSync(process.execPath, [path.join(ROOT, 'ops/ops.mjs')], { env: { ...process.env, OPS_DIR: opsDir, OPS_DRY: '1' } });
  const res = JSON.parse(fs.readFileSync(path.join(opsDir, 'results/updtest01.json'), 'utf8'));
  assert.equal(res.ok, true, res.error);
  assert.match(res.out, /chown -R root:root \/opt\/aigate/);
  assert.match(res.out, /reset -q --hard refs\/tags\//);
  assert.match(res.out, /systemctl restart aigate/);
  console.log('✓ chạy khô update-aigate');
} finally {}

// Cổng: thông tin cập nhật, đổi cách cập nhật, nút cập nhật xếp lệnh cho root
const data = path.join(tmp, 'data');
const runner = path.join(tmp, 'runner.mjs');
fs.writeFileSync(runner, "const A = { 'update-aigate'() {} };");
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5597', DATA_DIR: data, OPS_RUNNER: runner, AIGATE_KEYDIR: keydir }, stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body) {
  const r = await fetch('http://127.0.0.1:5597' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
try {
  const code = fs.readFileSync(path.join(data, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  let r = await call('/api/admin/update-info');
  assert.equal(r.status, 200);
  assert.equal(r.j.secure, true); assert.equal(r.j.mode, 'main');
  assert.equal(r.j.pubKey, 'ssh-ed25519 AAAAtest aigate-chi-doc@vps');
  assert.equal(r.j.keyState.ok, false);
  r = await call('/api/admin/update-mode', { mode: 'bay' });
  assert.equal(r.status, 400);
  r = await call('/api/admin/update-mode', { mode: 'tag' });
  assert.equal(r.status, 200);
  r = await call('/api/admin/update', {});
  assert.equal(r.j.queued, true);
  const q = JSON.parse(fs.readFileSync(path.join(data, 'ops/queue', r.j.id + '.json'), 'utf8'));
  assert.equal(q.action, 'update-aigate'); assert.equal(q.mode, 'tag');
  r = await call('/api/admin/ops', { action: 'deploy-key' });
  assert.equal(r.status, 200);
  r = await call('/api/admin/ops', { action: 'update-aigate' });
  assert.equal(r.status, 400); // cần xác nhận
  console.log('✓ cổng: thông tin khóa, đổi cách cập nhật, nút cập nhật xếp lệnh cho root');

  await call('/api/admin/users', { u: 'kho1', pw: 'kho123456' });
  cookie = '';
  await call('/api/login', { u: 'kho1', pw: 'kho123456' });
  for (const p of ['/api/admin/update-info']) assert.equal((await call(p)).status, 403);
  assert.equal((await call('/api/admin/update-mode', { mode: 'main' })).status, 403);
  assert.equal((await call('/api/admin/update', {})).status, 403);
  console.log('✓ nhân viên không gọi được');
  console.log('TẤT CẢ ĐẠT');
} finally {
  srv.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
