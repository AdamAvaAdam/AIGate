// Chấm công (0.54.0): tính công và suất ăn, chỉ quản trị cao nhất chấm, nhân viên chỉ thấy dòng mình và không thấy suất ăn,
// báo sai phải có lý do, quản trị xem lại.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { ChamCong, totals, daysIn, validDay } from '../lib/chamcong.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

// --- Thư viện ---
{
  assert.equal(daysIn('2027-02'), 28); assert.equal(daysIn('2028-02'), 29); assert.equal(daysIn('2026-12'), 31);
  assert.ok(validDay('2027-01-31')); assert.ok(!validDay('2027-02-30')); assert.ok(!validDay('2027-13-01'));
  const e = [{ v: 'X' }, { v: 'X', late: 15 }, { v: 'H', early: 30 }, { v: 'P' }, { v: '0' }, { v: 'X', late: 5, early: 10 }];
  const t = totals(e);
  assert.deepEqual([t.full, t.half, t.leave, t.off, t.cong, t.meals], [3, 1, 1, 1, 3.5, 3], 'nửa ngày và nghỉ không có suất ăn');
  assert.deepEqual([t.late, t.lateMin, t.early, t.earlyMin], [2, 20, 2, 40]);
  assert.equal(totals(e, { pPaid: true }).cong, 4.5, 'bật nghỉ phép tính công');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-cc-'));
  const cc = new ChamCong(dir);
  cc.setStaff(['a', 'b']);
  assert.throws(() => cc.setDay('2027-01-02', [{ u: 'c', v: 'X' }], 'dung'), /chưa có trong danh sách/);
  assert.throws(() => cc.setDay('2027-01-02', [{ u: 'a', v: 'Y' }], 'dung'), /Ký hiệu/);
  cc.setDay('2027-01-04', [{ u: 'b', v: 'V' }], 'dung');
  assert.equal(cc.day('2027-01-04').b.v, 'X', '0.54.1: gửi V thì lưu như ngày đủ');
  cc.setDay('2027-01-04', [{ u: 'b', v: '' }], 'dung');
  cc.setDay('2027-01-04', [{ u: 'b', v: '✓' }], 'dung');
  assert.equal(cc.day('2027-01-04').b.v, 'X', '0.54.2: gửi dấu tích thì lưu như ngày đủ');
  cc.setDay('2027-01-04', [{ u: 'b', v: '' }], 'dung');
  cc.setDay('2027-01-02', [{ u: 'a', v: 'X', late: 20, note: 'hỏng xe' }, { u: 'b', v: 'H' }], 'dung');
  cc.setDay('2027-01-03', [{ u: 'a', v: 'X', late: 9999 }], 'dung');
  assert.equal(cc.day('2027-01-03').a.late, 600, 'muộn tối đa 600 phút');
  cc.setDay('2027-01-03', [{ u: 'a', v: '' }], 'dung');
  assert.equal(cc.day('2027-01-03').a, undefined, 'bỏ chấm thì xóa ô');
  const [ra] = cc.month('2027-01', 'a');
  assert.deepEqual(Object.keys(ra.days), ['2027-01-02']); assert.equal(ra.totals.cong, 1); assert.equal(ra.totals.lateMin, 20);
  assert.equal(cc.history('a').length, 3, 'mỗi lần sửa ghi lịch sử');
  assert.throws(() => cc.report('a', '2027-01-02', 'sai', '2027-01-05'), /ít nhất 10/);
  assert.throws(() => cc.report('a', '2027-01-09', 'hôm đó em làm đủ ngày', '2027-01-05'), /Chưa đến ngày/);
  const rp = cc.report('a', '2027-01-02', 'hôm đó em không đi muộn, đến đúng 8h', '2027-01-05');
  assert.equal(rp.was.late, 20);
  assert.throws(() => cc.report('a', '2027-01-02', 'báo lại lần nữa cho chắc', '2027-01-05'), /đã báo sai/);
  assert.throws(() => cc.resolve(rp.id, 'xoa', '', 'dung'), /Đã sửa hoặc Giữ nguyên/);
  cc.resolve(rp.id, 'fixed', 'Anh sửa rồi', 'dung');
  assert.throws(() => cc.resolve(rp.id, 'kept', '', 'dung'), /xem rồi/);
  assert.equal(cc.reports({ open: true }).length, 0);
  console.log('✓ tính công, suất ăn theo ngày đủ, đi muộn/về sớm, lịch sử sửa, báo sai phải có lý do');
}

// --- Qua máy chủ: quyền và riêng tư ---
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-cc-srv-'));
let srv;
const start = async () => { srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5716', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5715/' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise((r) => srv.stdout.once('data', r)); };
const jar = {}; let who = '';
async function call(p, body) {
  const r = await fetch('http://127.0.0.1:5716' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', cookie: jar[who] || '' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0];
  return { status: r.status, j: await r.json().catch(() => null) };
}
const as = async (u, pw) => { who = u; const r = await call('/api/login', { u, pw }); assert.equal(r.status, 200, u + ' ' + JSON.stringify(r.j)); return r.j; };
try {
  await start();
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  who = 'dung'; await call('/api/setup', { code, u: 'dung', name: 'Dũng', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  const mk = await call('/api/admin/users/bulk', { items: [
    { u: 'qt.phu', name: 'Quản trị phụ', pw: 'quantri123', role: 'admin', createIfMissing: true },
    { u: 'cong', name: 'Phạm Chí Công', dept: 'Bán hàng', pw: 'congcong1', createIfMissing: true },
    { u: 'thuy', name: 'Nguyễn Thị Thúy', dept: 'Bán hàng', pw: 'thuythuy1', createIfMissing: true },
    { u: 'kho', name: 'Thủ kho', dept: 'Kho', pw: 'khokho123', createIfMissing: true },
  ] });
  assert.equal(mk.status, 200, JSON.stringify(mk.j));
  let r = await call('/api/admin/cc/staff', { staff: ['cong', 'thuy', 'khong.co'], pPaid: false });
  assert.deepEqual(r.j.cfg.staff, ['cong', 'thuy'], 'tài khoản không có thì bỏ');
  r = await call('/api/admin/cc/day', { day: '2027-01-02', rows: [{ u: 'cong', v: 'X', late: 15, note: 'kẹt xe' }, { u: 'thuy', v: 'H', early: 60 }] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  await call('/api/admin/cc/day', { day: '2027-01-03', rows: [{ u: 'cong', v: 'P' }, { u: 'thuy', v: 'X' }] });
  r = await call('/api/admin/cc?day=2027-01-02');
  assert.equal(r.j.dayRows.cong.v, 'X');
  const rc = r.j.rows.find((x) => x.u === 'cong');
  assert.equal(rc.totals.cong, 1); assert.equal(rc.totals.meals, 1); assert.equal(rc.totals.leave, 1);
  assert.equal(r.j.rows.find((x) => x.u === 'thuy').totals.meals, 1, 'nửa ngày không có suất, ngày đủ có');

  // Quản trị phụ và nhân viên không chấm được, không xem được cả nhóm
  await as('qt.phu', 'quantri123');
  assert.equal((await call('/api/admin/cc')).status, 403, 'chỉ quản trị cao nhất');
  assert.equal((await call('/api/admin/cc/day', { day: '2027-01-02', rows: [{ u: 'cong', v: '0' }] })).status, 403);
  assert.equal((await call('/api/cc/me')).j.on, false, 'quản trị phụ không trong danh sách');
  const st = (await call('/api/state')).j.user; assert.equal(st.cc, false);

  const lc = await as('cong', 'congcong1');
  assert.equal(lc.user.cc, true, 'đăng nhập báo có chấm công để hiện nút');
  r = await call('/api/cc/me?month=2027-01');
  assert.equal(r.j.on, true); assert.deepEqual(Object.keys(r.j.days).sort(), ['2027-01-02', '2027-01-03']);
  assert.equal(r.j.days['2027-01-02'].late, 15); assert.equal(r.j.days['2027-01-02'].note, 'kẹt xe');
  assert.equal(r.j.totals.meals, undefined, 'nhân viên không thấy suất ăn');
  assert.ok(!JSON.stringify(r.j).includes('thuy') && !JSON.stringify(r.j).includes('Thúy'), 'không lộ dòng người khác');
  assert.equal(r.j.days['2027-01-02'].by, undefined);
  assert.equal((await call('/api/admin/cc')).status, 403);
  assert.equal((await call('/api/cc/report', { day: '2027-01-02', reason: 'sai' })).status, 400, 'lý do quá ngắn');
  r = await call('/api/cc/report', { day: '2027-01-02', reason: 'Hôm đó em đến 8h đúng giờ, không đi muộn' });
  assert.equal(r.status, 200, JSON.stringify(r.j));

  await as('kho', 'khokho123');
  assert.equal((await call('/api/cc/me')).j.on, false);
  assert.equal((await call('/api/cc/report', { day: '2027-01-02', reason: 'em muốn báo sai ngày này' })).status, 400, 'người ngoài danh sách không báo được');

  await as('dung', 'matkhau123');
  assert.equal((await call('/api/admin/cc/count')).j.open, 1);
  r = await call('/api/admin/cc');
  const rep = r.j.reports.find((x) => x.status === 'open');
  assert.equal(rep.name, 'Phạm Chí Công');
  await call('/api/admin/cc/day', { day: '2027-01-02', rows: [{ u: 'cong', v: 'X', late: 0, note: '' }] });
  assert.equal((await call('/api/admin/cc/report', { id: rep.id, action: 'fixed', reply: 'Anh bỏ đi muộn rồi' })).status, 200);
  assert.equal((await call('/api/admin/cc/count')).j.open, 0);
  assert.equal((await call('/api/admin/cc/history?u=cong&day=2027-01-02')).j.list.length, 2);

  await as('cong', 'congcong1');
  r = await call('/api/cc/me?month=2027-01');
  assert.equal(r.j.days['2027-01-02'].late, 0);
  assert.equal(r.j.reports[0].status, 'fixed'); assert.equal(r.j.reports[0].reply, 'Anh bỏ đi muộn rồi');
  console.log('✓ chỉ quản trị cao nhất chấm và xem cả nhóm; nhân viên thấy dòng mình, không thấy suất ăn; báo sai và trả lời');
} finally { srv?.kill(); }
