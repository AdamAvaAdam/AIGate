// Bộ chạy lệnh quản trị (chạy bằng root qua systemd aigate-ops.service).
// Chỉ nhận các lệnh cố định trong ACTIONS; trang Quản trị AIGate xếp lệnh vào hàng đợi, không gửi được lệnh tùy ý.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';

const OPS = process.env.OPS_DIR || '/var/lib/aigate/ops';
const DRY = process.env.OPS_DRY === '1'; // kiểm thử: chỉ ghi lệnh, không chạy
const QUEUE = path.join(OPS, 'queue');
const RESULTS = path.join(OPS, 'results');
const UPLOAD = path.join(OPS, 'upload.tgz');
const DUTY = '/opt/vt-zalo-duty';
const DUTY_USER = 'vtzalo';
const DUTY_ENV = '/etc/vt-zalo-duty/env';
const UNIT = 'vt-zalo-duty';
const OWNER = 'aigate';

// ---- Cổng AI: cập nhật bằng root, kéo mã qua khóa chỉ đọc (deploy key), thư mục mã chỉ đọc với user aigate ----
const APP = process.env.AIGATE_APP || '/opt/aigate';
const AIGATE_DATA = process.env.AIGATE_DATA || '/var/lib/aigate';
const KEYDIR = process.env.AIGATE_KEYDIR || '/etc/aigate';
const KEY = path.join(KEYDIR, 'deploy_key');
const KNOWN = path.join(KEYDIR, 'github_known_hosts');
const AIGATE_UNIT = '/etc/systemd/system/aigate.service';
const OPS_INSTALLED = '/usr/local/lib/aigate-ops/ops.mjs';
// Khóa máy chủ GitHub (ed25519, SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU theo docs.github.com), ghim cứng để không bị giả mạo.
const GH_HOSTKEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl';
export const REPO_SSH = (process.env.AIGATE_SSH_URLS || 'git@github.com:AdamAvaAdam/AIGate.git ssh://git@ssh.github.com:443/AdamAvaAdam/AIGate.git').split(/\s+/).filter(Boolean);
export const REPO_HTTPS = process.env.AIGATE_HTTPS_URL || 'https://github.com/AdamAvaAdam/AIGate.git';
const MODES = ['main', 'tag'];
export const cleanMode = (m) => (MODES.includes(m) ? m : 'main');

const log = [];
function run(cmd, args, { timeout = 120000, user, cwd, env, allowFail = true } = {}) {
  const shown = (user ? `[${user}] ` : '') + [cmd, ...args].join(' ');
  if (DRY) { log.push('$ ' + shown); return { code: 0, out: '' }; }
  const full = user ? ['runuser', ['-u', user, '--', cmd, ...args]] : [cmd, args];
  const r = spawnSync(full[0], full[1], { timeout, cwd, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  log.push('$ ' + shown + (out ? '\n' + out.slice(-6000) : '') + (r.status ? `\n(mã thoát ${r.status})` : '') + (r.error ? `\n(lỗi: ${r.error.message})` : ''));
  if (!allowFail && (r.status !== 0 || r.error)) throw new Error(`Lệnh thất bại: ${shown}`);
  return { code: r.status ?? -1, out };
}
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const unitExists = () => exists(`/etc/systemd/system/${UNIT}.service`);

const UNIT_FILE = `[Unit]
Description=VT Zalo AI - ban truc
StartLimitIntervalSec=0
After=network-online.target
Wants=network-online.target

[Service]
User=${DUTY_USER}
Group=${DUTY_USER}
WorkingDirectory=${DUTY}/current
EnvironmentFile=${DUTY_ENV}
Environment=NODE_ENV=production
Environment=HOME=/var/lib/vt-zalo-duty
ExecStart=/usr/local/bin/node --preserve-symlinks-main ${DUTY}/current/duty/server.mjs
Restart=always
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/vt-zalo-duty
PrivateTmp=true
MemoryMax=1500M

[Install]
WantedBy=multi-user.target
`;

const ACTIONS = {
  status() {
    run('systemctl', ['is-active', UNIT]);
    run('systemctl', ['show', UNIT, '-p', 'ActiveEnterTimestamp,MemoryCurrent,NRestarts', '--no-pager']);
    run('free', ['-m']);
    run('df', ['-h', '/']);
    if (exists(`${DUTY}/current`)) run('readlink', ['-f', `${DUTY}/current`]);
    run('journalctl', ['-u', UNIT, '-n', '150', '--no-pager', '-o', 'short-iso']);
  },
  'logs-aigate'() { run('journalctl', ['-u', 'aigate', '-n', '150', '--no-pager', '-o', 'short-iso']); },
  start() { if (!unitExists()) throw new Error('Chưa cài bản trực (bấm "Chuẩn bị máy chủ" trước).'); run('systemctl', ['enable', '--now', UNIT]); run('systemctl', ['is-active', UNIT]); },
  stop() { if (unitExists()) { run('systemctl', ['stop', UNIT]); run('systemctl', ['disable', UNIT]); } run('systemctl', ['is-active', UNIT]); },
  restart() { if (!unitExists()) throw new Error('Chưa cài bản trực.'); run('systemctl', ['restart', UNIT]); run('sleep', ['3']); run('systemctl', ['is-active', UNIT]); },
  setup() {
    // Người dùng hệ thống, thư mục, tệp môi trường, dịch vụ (chưa bật)
    if (run('id', [DUTY_USER]).code !== 0) run('useradd', ['--system', '--home-dir', '/var/lib/vt-zalo-duty', '--shell', '/usr/sbin/nologin', DUTY_USER], { allowFail: false });
    for (const d of [DUTY, `${DUTY}/releases`, '/var/lib/vt-zalo-duty', '/etc/vt-zalo-duty']) if (!DRY) fs.mkdirSync(d, { recursive: true });
    run('chown', ['-R', `${DUTY_USER}:${DUTY_USER}`, '/var/lib/vt-zalo-duty', DUTY]);
    run('chmod', ['700', '/var/lib/vt-zalo-duty']);
    // Bản trực không dùng PostgreSQL (dữ liệu giá/khách nhận từ app máy anh), nên không cài để tiết kiệm RAM.
    let env = exists(DUTY_ENV) ? fs.readFileSync(DUTY_ENV, 'utf8') : '';
    if (!/^DUTY_PORT=/m.test(env)) env += 'DUTY_PORT=5300\n';
    if (!/^DUTY_DATA=/m.test(env)) env += 'DUTY_DATA=/var/lib/vt-zalo-duty\n';
    if (!/^DUTY_SECRET=/m.test(env)) env += `DUTY_SECRET=${crypto.randomBytes(32).toString('hex')}\n`;
    if (!DRY) {
      fs.writeFileSync(DUTY_ENV, env, { mode: 0o640 });
      fs.writeFileSync(`/etc/systemd/system/${UNIT}.service`, UNIT_FILE);
    }
    log.push('Đã ghi tệp môi trường (ẩn mật khẩu) và dịch vụ ' + UNIT + '.service (chưa bật).');
    run('chown', [`root:${DUTY_USER}`, DUTY_ENV]);
    run('systemctl', ['daemon-reload']);
    run('node', ['-v']);
  },
  'pair-code'() {
    if (!exists(DUTY_ENV)) throw new Error('Chưa chuẩn bị máy chủ.');
    const m = /^DUTY_SECRET=(.+)$/m.exec(fs.readFileSync(DUTY_ENV, 'utf8'));
    if (!m) throw new Error('Chưa có mã kết nối.');
    log.push('MÃ KẾT NỐI (dán vào app Zalo AI trên máy anh, giữ bí mật):\n' + m[1].trim());
  },
  deploy() {
    if (!exists(UPLOAD)) throw new Error('Chưa có gói tải lên.');
    if (!unitExists()) throw new Error('Chưa chuẩn bị máy chủ (bấm "Chuẩn bị máy chủ" trước).');
    const sha = crypto.createHash('sha256').update(fs.readFileSync(UPLOAD)).digest('hex');
    log.push('Gói: sha256 ' + sha);
    const rel = `${DUTY}/releases/${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`;
    if (!DRY) fs.mkdirSync(rel, { recursive: true });
    run('tar', ['-xzf', UPLOAD, '-C', rel, '--no-same-owner', '--no-same-permissions'], { allowFail: false });
    if (!DRY && !exists(`${rel}/package.json`)) throw new Error('Gói thiếu package.json');
    if (!DRY && !exists(`${rel}/duty/server.mjs`)) throw new Error('Gói thiếu duty/server.mjs');
    run('chown', ['-R', `${DUTY_USER}:${DUTY_USER}`, rel]);
    run('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts'], { user: DUTY_USER, cwd: rel, timeout: 900000, env: { HOME: '/var/lib/vt-zalo-duty', npm_config_cache: '/var/lib/vt-zalo-duty/.npm' }, allowFail: false });
    run('ln', ['-sfn', rel, `${DUTY}/current`], { allowFail: false });
    // giữ 3 bản gần nhất
    if (!DRY) {
      const all = fs.readdirSync(`${DUTY}/releases`).sort();
      for (const old of all.slice(0, -3)) fs.rmSync(`${DUTY}/releases/${old}`, { recursive: true, force: true });
    }
    run('systemctl', ['restart', UNIT]);
    run('sleep', ['4']);
    run('systemctl', ['is-active', UNIT]);
    run('journalctl', ['-u', UNIT, '-n', '40', '--no-pager', '-o', 'short-iso']);
  },
  rollback() {
    const all = fs.readdirSync(`${DUTY}/releases`).sort();
    const cur = fs.realpathSync(`${DUTY}/current`);
    const i = all.findIndex((x) => `${DUTY}/releases/${x}` === cur);
    if (i <= 0) throw new Error('Không có bản cũ hơn để quay lại.');
    run('ln', ['-sfn', `${DUTY}/releases/${all[i - 1]}`, `${DUTY}/current`], { allowFail: false });
    run('systemctl', ['restart', UNIT]);
    run('systemctl', ['is-active', UNIT]);
  },
  // Tạo khóa chỉ đọc (nếu chưa có), in khóa công khai, thử xem GitHub đã nhận khóa chưa.
  'deploy-key'() {
    ensureKey();
    if (!DRY) log.push('KHÓA CÔNG KHAI (dán vào GitHub → kho AIGate → Settings → Deploy keys → Add deploy key, KHÔNG tick "Allow write access"):\n' + fs.readFileSync(KEY + '.pub', 'utf8').trim());
    const ok = REPO_SSH.some((u) => run('git', ['-c', 'core.sshCommand=' + sshCmd(), 'ls-remote', '--heads', u, 'main'], { timeout: 30000 }).code === 0);
    log.push(ok ? '✓ GitHub đã nhận khóa: máy chủ kéo được mã qua khóa này, chuyển kho sang riêng tư được rồi.' : '✗ GitHub chưa nhận khóa này (chưa thêm vào Deploy keys, hoặc máy chủ không ra được cổng 22/443 tới GitHub).');
    writeKeyState(ok);
  },
  // Nút "Cập nhật bản mới từ GitHub": root kéo mã (khóa chỉ đọc, kho công khai thì kéo thường cũng được), khóa thư mục mã, khởi động lại.
  'update-aigate'(req) {
    const mode = cleanMode(req.mode);
    const target = pullCode({ app: APP, mode });
    lockCode();
    installOps();
    fixUnit();
    run('systemctl', ['restart', 'aigate'], { allowFail: false });
    run('sleep', ['3']);
    run('systemctl', ['is-active', 'aigate']);
    log.push('Đã lên bản: ' + target);
  },
  // Chạy lại bộ cài từ mã đã kéo về máy chủ (không tải install.sh qua mạng nên kho riêng tư vẫn chạy được).
  'reinstall-aigate'(req) {
    pullCode({ app: APP, mode: cleanMode(req.mode) });
    run('bash', [path.join(APP, 'install.sh')], { timeout: 1500000, env: { AIGATE_SKIP_FETCH: '1' }, allowFail: false });
  },
};

function sshCmd() {
  return `ssh -i ${KEY} -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=${KNOWN} -o HostKeyAlgorithms=ssh-ed25519 -o ConnectTimeout=15`;
}
export function ensureKey() {
  if (DRY) { log.push('$ (tạo khóa chỉ đọc nếu chưa có) ' + KEY); return; }
  fs.mkdirSync(KEYDIR, { recursive: true, mode: 0o755 });
  fs.chmodSync(KEYDIR, 0o755);
  // AIGATE_KNOWN_HOSTS chỉ dùng khi kiểm thử với máy git giả; trên máy chủ luôn là khóa GitHub ghim cứng.
  fs.writeFileSync(KNOWN, process.env.AIGATE_KNOWN_HOSTS || `github.com ${GH_HOSTKEY}\n[ssh.github.com]:443 ${GH_HOSTKEY}\n`, { mode: 0o644 });
  if (!exists(KEY)) {
    const host = (() => { try { return fs.readFileSync('/etc/hostname', 'utf8').trim(); } catch { return 'vps'; } })();
    run('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `aigate-chi-doc@${host}`, '-f', KEY], { allowFail: false });
    log.push('Đã tạo khóa chỉ đọc mới ' + KEY);
  }
  fs.chmodSync(KEY, 0o600);
  fs.chmodSync(KEY + '.pub', 0o644);
}
function writeKeyState(ok) {
  if (DRY) return;
  try { fs.writeFileSync(path.join(KEYDIR, 'key-state.json'), JSON.stringify({ ok, at: Date.now() }), { mode: 0o644 }); } catch {}
}
// Kéo mã: thử khóa chỉ đọc qua SSH (cổng 22, rồi 443), không được thì kéo HTTPS không cần đăng nhập (chỉ chạy khi kho còn công khai).
// mode 'main' = bản mới nhất trên nhánh main; 'tag' = thẻ v… có số lớn nhất. Trả về mô tả bản đã lên.
export function pullCode({ app, mode = 'main', sshUrls = REPO_SSH, httpsUrl = REPO_HTTPS, useKey = exists(KEY) }) {
  const refspecs = ['+refs/heads/main:refs/remotes/origin/main', '+refs/tags/*:refs/tags/*'];
  let via = '';
  if (useKey) {
    if (!DRY) ensureKey();
    for (const u of sshUrls) {
      if (run('git', ['-C', app, '-c', 'core.sshCommand=' + sshCmd(), 'fetch', '-q', '--prune', u, ...refspecs], { timeout: 120000 }).code === 0) { via = 'khóa chỉ đọc (' + u + ')'; break; }
    }
    writeKeyState(!!via);
  }
  if (!via) {
    if (run('git', ['-C', app, '-c', 'credential.helper=', 'fetch', '-q', '--prune', httpsUrl, ...refspecs], { timeout: 120000, env: { GIT_TERMINAL_PROMPT: '0' } }).code === 0) via = 'HTTPS công khai';
  }
  if (!via) throw new Error(useKey ? 'Không kéo được mã từ GitHub. Kho đã riêng tư thì cần thêm khóa công khai của máy chủ vào Deploy keys của kho (bấm "Kiểm tra khóa với GitHub" để xem khóa).' : 'Không kéo được mã từ GitHub (chưa có khóa chỉ đọc; kho riêng tư thì cần khóa).');
  log.push('Kéo mã qua ' + via);
  let target = 'origin/main';
  if (mode === 'tag') {
    const t = run('git', ['-C', app, 'tag', '-l', 'v*', '--sort=-v:refname']).out.split('\n').map((x) => x.trim()).filter((x) => /^v\d+(\.\d+)*$/.test(x));
    if (!DRY && !t.length) throw new Error('Kho chưa có bản đánh số (thẻ v…) nào. Chuyển về "bản mới nhất trên main" hoặc đánh số một bản trước.');
    target = t[0] ? 'refs/tags/' + t[0] : 'refs/tags/v?';
  }
  run('git', ['-C', app, 'reset', '-q', '--hard', target + '^{commit}'], { allowFail: false });
  return run('git', ['-C', app, 'log', '-1', '--format=%h %s']).out.trim() || target;
}
// Thư mục mã thuộc root, user aigate chỉ đọc được (dữ liệu ở /var/lib/aigate vẫn ghi bình thường).
function lockCode() {
  run('chown', ['-R', 'root:root', APP], { allowFail: false });
  run('chmod', ['-R', 'u+rwX,go+rX,go-w', APP], { allowFail: false });
}
function installOps() {
  run('install', ['-o', 'root', '-g', 'root', '-m', '0644', path.join(APP, 'ops/ops.mjs'), OPS_INSTALLED]);
}
// Dịch vụ cổng AI cũ cho ghi vào thư mục mã (ReadWritePaths=… /opt/aigate): bỏ đi, chỉ để thư mục dữ liệu.
export function fixUnitText(t) {
  return t.replace(/^ReadWritePaths=.*$/m, `ReadWritePaths=${AIGATE_DATA}`);
}
function fixUnit() {
  if (DRY || !exists(AIGATE_UNIT)) { log.push('$ (bỏ quyền ghi thư mục mã trong aigate.service)'); return; }
  const t = fs.readFileSync(AIGATE_UNIT, 'utf8');
  const n = fixUnitText(t);
  if (n !== t) { fs.writeFileSync(AIGATE_UNIT, n); run('systemctl', ['daemon-reload']); log.push('Đã bỏ quyền ghi thư mục mã của dịch vụ aigate.'); }
}
export const ACTION_NAMES = Object.keys(ACTIONS);

function writeResult(id, data) {
  const file = path.join(RESULTS, id + '.json');
  fs.writeFileSync(file, JSON.stringify(data));
  if (!DRY) try { execFileSync('chown', [OWNER + ':' + OWNER, file]); } catch {}
}

export function processQueue() {
  fs.mkdirSync(QUEUE, { recursive: true });
  fs.mkdirSync(RESULTS, { recursive: true });
  const files = fs.readdirSync(QUEUE).filter((f) => f.endsWith('.json')).sort();
  for (const f of files) {
    const full = path.join(QUEUE, f);
    let req = {};
    try { req = JSON.parse(fs.readFileSync(full, 'utf8')); } catch {}
    fs.rmSync(full, { force: true });
    const id = String(req.id || '');
    if (!/^[a-z0-9]{6,40}$/.test(id)) continue;
    log.length = 0;
    const t0 = Date.now();
    writeResult(id, { id, action: req.action, state: 'running', at: t0 });
    let ok = true; let error = '';
    try {
      const fn = ACTIONS[req.action];
      if (!fn) throw new Error('Lệnh không có trong danh sách cho phép: ' + req.action);
      fn(req);
    } catch (e) { ok = false; error = e.message; }
    // không bao giờ in mật khẩu CSDL
    const out = log.join('\n\n').replace(/(postgresql:\/\/[^:]+:)[^@]+@/g, '$1***@').replace(/PASSWORD '[^']+'/g, "PASSWORD '***'").slice(-60000);
    writeResult(id, { id, action: req.action, state: 'done', ok, error, out, at: t0, ms: Date.now() - t0 });
  }
  // dọn kết quả cũ hơn 7 ngày
  for (const f of fs.readdirSync(RESULTS)) {
    const p = path.join(RESULTS, f);
    try { if (Date.now() - fs.statSync(p).mtimeMs > 7 * 86400000) fs.rmSync(p); } catch {}
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) processQueue();
