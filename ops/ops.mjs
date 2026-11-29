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
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
User=${DUTY_USER}
Group=${DUTY_USER}
WorkingDirectory=${DUTY}/current
EnvironmentFile=${DUTY_ENV}
Environment=NODE_ENV=production
Environment=HOME=/var/lib/vt-zalo-duty
ExecStart=/usr/local/bin/node ${DUTY}/current/duty/server.mjs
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
    run('systemctl', ['is-active', 'postgresql']);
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
    // Người dùng hệ thống, thư mục, PostgreSQL, tệp môi trường, dịch vụ (chưa bật)
    if (run('id', [DUTY_USER]).code !== 0) run('useradd', ['--system', '--home-dir', '/var/lib/vt-zalo-duty', '--shell', '/usr/sbin/nologin', DUTY_USER], { allowFail: false });
    for (const d of [DUTY, `${DUTY}/releases`, '/var/lib/vt-zalo-duty', '/etc/vt-zalo-duty']) if (!DRY) fs.mkdirSync(d, { recursive: true });
    run('chown', ['-R', `${DUTY_USER}:${DUTY_USER}`, '/var/lib/vt-zalo-duty', DUTY]);
    run('chmod', ['700', '/var/lib/vt-zalo-duty']);
    if (!exists('/usr/lib/postgresql') || run('systemctl', ['is-active', 'postgresql']).out !== 'active') {
      run('apt-get', ['-o', 'DPkg::Lock::Timeout=600', '-o', 'Acquire::ForceIPv4=true', '-o', 'Acquire::http::Timeout=30', 'update', '-y'], { timeout: 900000, env: { DEBIAN_FRONTEND: 'noninteractive' } });
      run('apt-get', ['-o', 'DPkg::Lock::Timeout=600', '-o', 'Acquire::ForceIPv4=true', 'install', '-y', '--no-install-recommends', 'postgresql'], { timeout: 1200000, env: { DEBIAN_FRONTEND: 'noninteractive' }, allowFail: false });
      run('systemctl', ['enable', '--now', 'postgresql']);
    }
    // Vai trò + CSDL riêng; mật khẩu sinh ngẫu nhiên, chỉ lưu trong DUTY_ENV (root + vtzalo đọc)
    let env = exists(DUTY_ENV) ? fs.readFileSync(DUTY_ENV, 'utf8') : '';
    if (!/^DATABASE_URL=/m.test(env)) {
      const pw = crypto.randomBytes(24).toString('base64url');
      const sql = `DO $$BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='vt_zalo_app') THEN CREATE ROLE vt_zalo_app LOGIN PASSWORD '${pw}'; ELSE ALTER ROLE vt_zalo_app LOGIN PASSWORD '${pw}'; END IF; END$$;`;
      run('runuser', ['-u', 'postgres', '--', 'psql', '-v', 'ON_ERROR_STOP=1', '-c', sql], { allowFail: false });
      if (run('runuser', ['-u', 'postgres', '--', 'psql', '-tAc', "SELECT 1 FROM pg_database WHERE datname='vt_zalo_sales'"]).out !== '1') {
        run('runuser', ['-u', 'postgres', '--', 'createdb', '-O', 'vt_zalo_app', 'vt_zalo_sales'], { allowFail: false });
      }
      env += `DATABASE_URL=postgresql://vt_zalo_app:${pw}@127.0.0.1:5432/vt_zalo_sales\n`;
    }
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
    run('runuser', ['-u', 'postgres', '--', 'psql', '-tAc', 'SELECT version()']);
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
  'reinstall-aigate'() {
    run('bash', ['-c', 'curl -fsSL "https://raw.githubusercontent.com/AdamAvaAdam/AIGate/main/install.sh?t=$(date +%s)" | bash'], { timeout: 1500000 });
  },
};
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
      fn();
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
