// Sao lưu dữ liệu AIGate: nén cả thư mục dữ liệu (tar.gz) rồi mã hóa AES-256-GCM bằng khóa suy từ mật khẩu sao lưu.
// Tệp .aigbk = "AIGBK1\n" + muối scrypt (16) + iv (12) + dữ liệu mã hóa + mã xác thực GCM (16).
// Không có mật khẩu sao lưu thì không mở được, kể cả khi lộ tệp. Mở lại: node tools/restore.mjs (xem README).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';

export const MAGIC = Buffer.from('AIGBK1\n');
export const HEAD = MAGIC.length + 16 + 12;
export const NAME_RE = /^aigate-\d{4}-\d{2}-\d{2}-\d{4}\.aigbk$/;

export const deriveKey = (pass, salt) => crypto.scryptSync(String(pass), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

// Danh sách bản sao lưu, mới nhất trước
export function listBackups(dir) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => NAME_RE.test(n)); } catch {}
  return names.sort().reverse().map((name) => {
    const st = fs.statSync(path.join(dir, name));
    let sha256 = '';
    try { sha256 = fs.readFileSync(path.join(dir, name + '.sha256'), 'utf8').trim(); } catch {}
    return { name, size: st.size, at: st.mtimeMs, sha256 };
  });
}

// Giữ lại `keep` bản mới nhất
export function rotate(dir, keep) {
  const list = listBackups(dir);
  for (const x of list.slice(Math.max(1, keep))) {
    fs.rmSync(path.join(dir, x.name), { force: true });
    fs.rmSync(path.join(dir, x.name + '.sha256'), { force: true });
  }
}

function freeBytes(dir) {
  try { const s = fs.statfsSync(dir); return s.bavail * s.bsize; } catch { return Infinity; }
}

// Tạo một bản sao lưu. key: Buffer 32 byte (đã suy từ mật khẩu), salt: Buffer 16 byte (ghi vào đầu tệp để mở lại).
// prepare: việc làm ngay trước khi đóng gói (0.46.0: chụp SQLite Giao việc ra file riêng); exclude: tệp không đóng gói (file SQLite đang chạy).
export async function makeBackup({ dataDir, outDir, key, salt, keep = 3, now = new Date(), minFree = 1024 ** 3, prepare, exclude = [] }) {
  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
  // Ổ đầy: bỏ bớt bản cũ (giữ 1), vẫn không đủ chỗ thì thôi, không làm đầy ổ máy chủ
  const last = listBackups(outDir)[0];
  const need = Math.max(minFree, (last?.size || 0) * 2);
  if (freeBytes(outDir) < need) rotate(outDir, 1);
  if (freeBytes(outDir) < need) throw new Error(`Ổ máy chủ còn ít chỗ trống (cần ít nhất ${Math.round(need / 1048576)} MB) nên chưa sao lưu. Dọn file cũ hoặc nâng ổ.`);

  const vn = new Date(now.getTime() + 7 * 3600000).toISOString();
  const name = `aigate-${vn.slice(0, 10)}-${vn.slice(11, 13)}${vn.slice(14, 16)}.aigbk`;
  const file = path.join(outDir, name);
  const tmp = file + '.tmp';
  const rel = path.relative(dataDir, outDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(tmp, { mode: 0o600 });
  const head = Buffer.concat([MAGIC, salt, iv]);
  hash.update(head); out.write(head);

  // tar đọc cả thư mục dữ liệu, trừ chính thư mục sao lưu và tệp tạm
  if (prepare) await prepare();
  const args = ['-czf', '-', '-C', dataDir, '--warning=no-file-changed', '--exclude=*.tmp', ...exclude.map((x) => `--exclude=./${x}`)];
  if (rel && !rel.startsWith('..')) args.push(`--exclude=./${rel}`);
  args.push('.');
  const tar = spawn('tar', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let errText = '';
  tar.stderr.on('data', (c) => { errText += c; });
  const tarDone = new Promise((resolve) => tar.on('close', resolve));
  const tee = new Transform({
    transform(chunk, _e, cb) { hash.update(chunk); cb(null, chunk); },
    flush(cb) { const tag = cipher.getAuthTag(); hash.update(tag); this.push(tag); cb(); },
  });
  try {
    await pipeline(tar.stdout, cipher, tee, out);
    const code = await tarDone;
    // tar 1 = có file đổi trong lúc đọc (vẫn dùng được); 2 trở lên = lỗi thật
    if (code !== 0 && code !== 1) throw new Error('tar lỗi ' + code + ': ' + errText.slice(0, 300));
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  fs.renameSync(tmp, file);
  const sha256 = hash.digest('hex');
  fs.writeFileSync(file + '.sha256', sha256 + '\n', { mode: 0o600 });
  rotate(outDir, keep);
  return { name, size: fs.statSync(file).size, sha256 };
}

// Giải mã tệp .aigbk ra tệp .tar.gz (kiểm tra mã xác thực trước khi trả về). Sai mật khẩu hoặc tệp hỏng → báo lỗi.
export async function decryptBackup(file, pass, outTarGz) {
  const size = fs.statSync(file).size;
  if (size < HEAD + 16) throw new Error('Tệp sao lưu hỏng (quá ngắn)');
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(HEAD); fs.readSync(fd, head, 0, HEAD, 0);
  const tag = Buffer.alloc(16); fs.readSync(fd, tag, 0, 16, size - 16);
  fs.closeSync(fd);
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Không phải tệp sao lưu AIGate');
  const salt = head.subarray(MAGIC.length, MAGIC.length + 16);
  const iv = head.subarray(MAGIC.length + 16, HEAD);
  const d = crypto.createDecipheriv('aes-256-gcm', deriveKey(pass, salt), iv);
  d.setAuthTag(tag);
  try {
    await pipeline(fs.createReadStream(file, { start: HEAD, end: size - 17 }), d, fs.createWriteStream(outTarGz, { mode: 0o600 }));
  } catch (e) {
    fs.rmSync(outTarGz, { force: true });
    throw new Error(/auth|decrypt/i.test(e.message) ? 'Sai mật khẩu sao lưu hoặc tệp đã bị sửa/hỏng' : e.message);
  }
}
