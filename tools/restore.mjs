// Mở một bản sao lưu AIGate (.aigbk) ra thư mục, để chép lại vào /var/lib/aigate khi cần khôi phục.
// Dùng: node tools/restore.mjs <tệp.aigbk> [thư-mục-đích]
// Mật khẩu sao lưu: gõ khi được hỏi, hoặc đặt biến môi trường AIGATE_BACKUP_PASS.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { decryptBackup } from '../lib/backup.mjs';

const [file, dest = 'aigate-khoi-phuc'] = process.argv.slice(2);
if (!file) { console.error('Dùng: node tools/restore.mjs <tệp.aigbk> [thư-mục-đích]'); process.exit(2); }
if (fs.existsSync(dest) && fs.readdirSync(dest).length) { console.error(`Thư mục ${dest} đã có dữ liệu, chọn thư mục trống khác.`); process.exit(2); }

async function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = (s) => { if (s.includes(q)) rl.output.write(s); }; // không hiện mật khẩu khi gõ
  const a = await new Promise((r) => rl.question(q, r));
  rl.close(); process.stdout.write('\n');
  return a;
}
const pass = process.env.AIGATE_BACKUP_PASS || await ask('Mật khẩu sao lưu: ');
const tgz = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-restore-')), 'data.tar.gz');
try {
  await decryptBackup(file, pass, tgz);
  fs.mkdirSync(dest, { recursive: true, mode: 0o700 });
  const r = spawnSync('tar', ['-xzf', tgz, '-C', dest], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('Giải nén lỗi');
  console.log(`✓ Đã mở bản sao lưu vào ${path.resolve(dest)}`);
  console.log('Khôi phục máy chủ: systemctl stop aigate; chép nội dung thư mục trên vào /var/lib/aigate (chown aigate nếu cần); systemctl start aigate');
} catch (e) {
  console.error('✗ ' + e.message); process.exitCode = 1;
} finally {
  fs.rmSync(path.dirname(tgz), { recursive: true, force: true });
}
