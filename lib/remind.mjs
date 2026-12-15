// Nhắc việc của từng nhân viên: lưu trong một tệp, mỗi người chỉ thấy và xóa được nhắc của mình.
// Giờ lưu dạng mốc thời gian (ms); hiển thị và nhập theo giờ Việt Nam (UTC+7).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const VN = 7 * 3600000;
export const REPEATS = { '': 'một lần', ngay: 'hằng ngày', tuan: 'hằng tuần', thang: 'hằng tháng' };
export const MAX_ACTIVE = 50; // nhắc đang chờ / người
export const MAX_TEXT = 300;
const KEEP_FIRED_DAYS = 7;
const WEEKDAY = ['Chủ nhật', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy'];

// "2026-12-16 15:00", "2026-12-16T15:00", "16/12/2026 15:00", "15:00 16/12/2026" (giờ VN) → ms
export function parseVnTime(s) {
  const t = String(s ?? '').trim().replace(/\s+/g, ' ');
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2})[:hg](\d{2})(?::\d{2})?$/i.exec(t);
  let y, mo, d, h, mi;
  if (m) [, y, mo, d, h, mi] = m;
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}),? (\d{1,2})[:hg](\d{2})$/i.exec(t))) [, d, mo, y, h, mi] = m;
  else if ((m = /^(\d{1,2})[:hg](\d{2}),? (\d{1,2})\/(\d{1,2})\/(\d{4})$/i.exec(t))) [, h, mi, d, mo, y] = m;
  else return null;
  [y, mo, d, h, mi] = [y, mo, d, h, mi].map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const ms = Date.UTC(y, mo - 1, d, h, mi) - VN;
  const back = new Date(ms + VN);
  if (back.getUTCDate() !== d || back.getUTCMonth() !== mo - 1) return null; // 31/02…
  return ms;
}
// ms → "15:00 thứ Ba 16/12/2026"
export function fmtVn(ms) {
  const d = new Date(ms + VN);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${WEEKDAY[d.getUTCDay()]} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}
// "còn 2 giờ 15 phút", "còn 3 ngày"
export function fromNow(ms, now = Date.now()) {
  const m = Math.round((ms - now) / 60000);
  if (m <= 0) return 'ngay bây giờ';
  if (m < 60) return `còn ${m} phút`;
  if (m < 48 * 60) { const h = Math.floor(m / 60), r = m % 60; return `còn ${h} giờ${r ? ` ${r} phút` : ''}`; }
  return `còn ${Math.round(m / 1440)} ngày`;
}
// Lần nhắc tiếp theo của nhắc lặp (giữ đúng giờ VN; tháng không có ngày đó thì lấy ngày cuối tháng)
export function nextAt(at, repeat, now = Date.now()) {
  const step = (ms) => {
    const d = new Date(ms + VN);
    if (repeat === 'ngay') return ms + 86400000;
    if (repeat === 'tuan') return ms + 7 * 86400000;
    if (repeat === 'thang') {
      const day = d.getUTCDate(), y = d.getUTCFullYear(), mo = d.getUTCMonth() + 1;
      const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
      return Date.UTC(y, mo, Math.min(day, last), d.getUTCHours(), d.getUTCMinutes()) - VN;
    }
    return null;
  };
  let n = step(at);
  for (let i = 0; n !== null && n <= now && i < 1000; i++) n = step(n); // máy chủ tắt lâu: bỏ qua các lần đã qua
  return n;
}

export class Reminders {
  constructor(dir) { this.file = path.join(dir, 'reminders.json'); fs.mkdirSync(dir, { recursive: true }); }
  _all() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return []; } }
  _save(list) { const tmp = this.file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(list), { mode: 0o600 }); fs.renameSync(tmp, this.file); }

  // Nhắc của một người: đang chờ (sớm nhất trước) + đã nhắc trong 7 ngày (mới nhất trước)
  list(u, now = Date.now()) {
    const mine = this._all().filter((x) => x.u === u);
    const active = mine.filter((x) => !x.done).sort((a, b) => a.at - b.at);
    const fired = mine.filter((x) => x.done && now - (x.firedAt || 0) < KEEP_FIRED_DAYS * 86400000).sort((a, b) => b.firedAt - a.firedAt);
    return { active, fired };
  }
  add(u, { text, at, repeat = '', src = 'tay' }, now = Date.now()) {
    text = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    if (!text) throw Error('Chưa có nội dung cần nhắc');
    if (!(repeat in REPEATS)) throw Error('Kiểu lặp không hợp lệ (để trống, ngay, tuan, thang)');
    if (!Number.isFinite(at)) throw Error('Thời gian nhắc không hợp lệ');
    if (at < now - 60000) throw Error(`Giờ nhắc ${fmtVn(at)} đã qua`);
    if (at > now + 366 * 86400000) throw Error('Chỉ đặt nhắc trong vòng 1 năm tới');
    const all = this._all();
    if (all.filter((x) => x.u === u && !x.done).length >= MAX_ACTIVE) throw Error(`Đã có ${MAX_ACTIVE} nhắc đang chờ. Xóa bớt nhắc cũ rồi đặt thêm.`);
    const it = { id: Date.now().toString(36) + crypto.randomBytes(4).toString('hex'), u, text, at: Math.max(at, now), repeat, src, created: now };
    all.push(it); this._save(all);
    return it;
  }
  remove(u, id) {
    const all = this._all();
    const i = all.findIndex((x) => x.u === u && x.id === id);
    if (i < 0) return null;
    const [it] = all.splice(i, 1); this._save(all);
    return it;
  }
  // Đánh dấu đã xem các nhắc đã báo (dải báo trong app)
  seen(u, ids) {
    const all = this._all(); let n = 0;
    for (const x of all) if (x.u === u && x.firedAt && !x.seen && (!ids || ids.includes(x.id))) { x.seen = true; n++; }
    if (n) this._save(all);
    return n;
  }
  unseen(u) { return this._all().filter((x) => x.u === u && x.firedAt && !x.seen).sort((a, b) => a.firedAt - b.firedAt); }
  // Lấy các nhắc đến giờ, chuyển trạng thái (lặp thì hẹn lần sau), dọn nhắc cũ; trả danh sách cần báo
  takeDue(now = Date.now(), alive = () => true) {
    const all = this._all();
    const due = [];
    const keep = [];
    for (const x of all) {
      if (!alive(x.u)) continue; // tài khoản đã xóa: bỏ nhắc
      if (!x.done && x.at <= now) {
        due.push({ ...x, late: now - x.at > 15 * 60000 });
        x.firedAt = now; x.seen = false; x.fireAt = x.at;
        const n = x.repeat ? nextAt(x.at, x.repeat, now) : null;
        if (n) x.at = n; else x.done = true;
      }
      if (x.done && now - (x.firedAt || 0) >= KEEP_FIRED_DAYS * 86400000) continue;
      keep.push(x);
    }
    if (due.length || keep.length !== all.length) this._save(keep);
    return due;
  }
}
