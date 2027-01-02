// 0.52.0: (1) doi_chieu ghép hai sheet/hai file theo mã (+ so giá) trên toàn bộ dòng, xem_dong đọc từng trang dòng thật;
// (2) chạy mã trên file: Excel/CSV được tải lên kho file máy chủ AI (7 ngày) và gắn vào hộp chạy mã; mô hình từ chối thì tự bỏ;
// (3) kết quả công cụ dài không còn bị cắt ngầm: có CANH_BAO / con_tiep; hỏi sheet không có thì báo lỗi rõ.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { tableJoin, tableRows, tableCalc, fitJson } from '../lib/calc.mjs';
import { writeXlsx } from '../lib/office.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v052-'));

// --- Dữ liệu giống file chị bán hàng gửi: sheet Ban 585 dòng, sheet CT 29/12 647 dòng ---
const code = (i) => 'KPT' + String(22000 + i).padStart(7, '0');
const ct = [['Mã VT', 'Tên hàng', 'Giá CT']];
for (let i = 1; i <= 640; i++) ct.push([code(i), `Hàng số ${i}`, 1000000 + i * 1000]);
for (let i = 1; i <= 7; i++) ct.push([code(i * 10), `Hàng số ${i * 10} (giá KM)`, 900000 + i * 10 * 1000]); // 7 mã có 2 mức giá
assert.equal(ct.length - 1, 647);
const ban = [['LKM', 'Mã vật tư', 'Tên vật tư', 'Số lượng', 'Đơn giá', 'Số CT']];
const wrong = new Set(), missing = [];
for (let i = 1; i <= 585; i++) {
  let c = code(i), price = 1000000 + i * 1000;
  if (i % 29 === 0) { price += 50000; wrong.add(c); }           // 20 dòng lệch giá
  if (i >= 581) { c = 'KPT00' + (90000 + i); missing.push(c); }   // 5 mã không có trong CT
  if (i === 70) price = 900000 + 70 * 1000;                         // khớp mức giá thứ hai
  ban.push([i % 50 === 0 ? 'KM' : 'BAN', i === 3 ? ' kpt0022003 ' : c, `Hàng số ${i}`, 1 + (i % 3), price, 'CT' + (1000 + Math.floor(i / 2))]);
}
const priceWrongInBan = [...wrong].filter((c) => !missing.includes(c)).length;

// --- kiểm thử hàm ---
let r = tableJoin({ rows: ban, ten: 'Ban' }, { rows: ct, ten: 'CT' }, { khoa: [{ cot_a: 'Mã vật tư', cot_b: 'Mã VT' }], so_sanh: [{ cot_a: 'Đơn giá', cot_b: 'Giá CT' }], hien_a: ['Số CT'], so_dong: 100 });
assert.equal(r.tom_tat.so_dong_Ban, 585); assert.equal(r.tom_tat.so_dong_CT, 647);
assert.equal(r.tom_tat.lech, priceWrongInBan, 'đủ dòng lệch giá');
assert.equal(r.tom_tat.chi_co_o_Ban, 5);
assert.equal(r.tom_tat.khop, 585 - 5 - priceWrongInBan, 'mã viết thường/thừa khoảng trắng vẫn khớp; khớp mức giá thứ hai');
assert.equal(r.tom_tat.khoa_lap_lai_o_CT, 7);
assert.equal(r.tom_tat.chi_co_o_CT, 60, 'dòng CT không có trong Ban');
assert.equal(r.dong.length, priceWrongInBan);
assert.equal(r.dong[0].chenh[0].chenh_lech, 50000);
assert.equal(r.dong[0].Ban.dong_excel, 30, 'số dòng Excel đúng (dòng 29 dữ liệu = dòng 30)');
assert.ok(r.dong[0].Ban['Số CT']);
r = tableJoin({ rows: ban, ten: 'Ban' }, { rows: ct, ten: 'CT' }, { khoa: [{ cot_a: 'Mã vật tư', cot_b: 'Mã VT' }], so_sanh: [{ cot_a: 'Đơn giá', cot_b: 'Giá CT' }], xem: 'chi_a' });
assert.deepEqual(r.dong.map((x) => x.Ban['Mã vật tư']), missing);
r = tableJoin({ rows: ban, ten: 'Ban' }, { rows: ct, ten: 'CT' }, { khoa: [{ cot_a: 'Mã vật tư', cot_b: 'Mã VT' }], xem: 'chi_b', so_dong: 30 });
assert.equal(r.dang_xem.tong, 60); assert.equal(r.dong.length, 30); assert.match(r.con_tiep, /tu_dong=31/);
r = tableJoin({ rows: ban, ten: 'Ban', loc: [{ cot: 'LKM', gia_tri: 'BAN' }] }, { rows: ct, ten: 'CT' }, { khoa: [{ cot_a: 'Mã vật tư', cot_b: 'Mã VT' }] });
assert.equal(r.tom_tat.Ban_truoc_khi_loc, 585); assert.equal(r.tom_tat.so_dong_Ban, 574);
assert.throws(() => tableJoin({ rows: ban }, { rows: ct }, { khoa: [{ cot_a: 'Mã kho', cot_b: 'Mã VT' }] }), /Không thấy cột "Mã kho"/);
console.log(`✓ doi_chieu: 585 dòng Ban × 647 dòng CT, ${priceWrongInBan} lệch giá, 5 mã thiếu, 60 mã CT không bán, khóa lặp, lọc, xem theo trang`);

let t = tableRows({ rows: ban }, { tu_dong: 551, so_dong: 100, cot: ['Mã vật tư', 'Đơn giá'] });
assert.equal(t.tong_so_dong, 585); assert.equal(t.dong.length, 35); assert.equal(t.dong[0][0], 552); assert.ok(!t.con_tiep);
t = tableRows({ rows: ban }, { so_dong: 500 });
assert.equal(t.dong.length, 100, 'tối đa 100 dòng một trang'); assert.match(t.con_tiep, /tu_dong=101/);
console.log('✓ xem_dong: đọc dòng thật ở giữa/cuối bảng, có số dòng Excel, tối đa 100 dòng/trang, báo còn tiếp');

const calc = tableCalc(ban, { nhom_theo: ['Mã vật tư'], tinh: [{ cot: 'Số lượng', phep: 'tong' }] });
assert.equal(calc.ket_qua.length, 200); assert.match(calc.CANH_BAO, /200\/585 nhóm/);
const big = { so: 1, dong: Array.from({ length: 2000 }, (_, i) => ({ ma: code(i), ten: 'x'.repeat(40) })) };
const fj = JSON.parse(fitJson(big, 30000));
assert.ok(JSON.stringify(fj).length <= 30000); assert.match(fj.CANH_BAO, /"dong" chỉ hiện \d+\/2000/); assert.equal(fj.so, 1);
console.log('✓ tinh_bang báo khi chỉ hiện 200 nhóm; kết quả quá dài được rút gọn có CANH_BAO thay vì cắt ngầm');

// --- AI giả: /v1/messages và /v1/files ---
let mode = '';
const bodies = [], uploads = [];
const fake = http.createServer((req, res) => {
  const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
    const buf = Buffer.concat(chunks);
    const send = (st, o) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url.startsWith('/v1/files')) {
      const txt = buf.toString('latin1');
      uploads.push({ key: req.headers['x-api-key'], name: /filename="([^"]+)"/.exec(txt)?.[1], expiry: /name="expires_in_seconds"\r\n\r\n(\d+)/.exec(txt)?.[1], size: buf.length });
      return send(200, { id: 'file_' + uploads.length, type: 'file', expires_at: new Date(Date.now() + 7 * 86400e3).toISOString() });
    }
    const body = JSON.parse(buf.toString('utf8'));
    if (body.max_tokens === 16) return send(200, { content: [{ type: 'text', text: '2' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 1 } });
    bodies.push(body);
    const last = body.messages.at(-1);
    const hasResult = JSON.stringify(last).includes('tool_result');
    const hasCode = (body.tools || []).some((x) => x.type === 'code_execution_20260521');
    const u = { input_tokens: 100, output_tokens: 10 };
    if (mode === 'refuse' && hasCode) return send(400, { type: 'error', error: { type: 'invalid_request_error', message: 'code_execution tool is not supported for this model' } });
    if (mode === 'pause') {
      if (bodies.length === 1) return send(200, { content: [{ type: 'server_tool_use', id: 'srv1', name: 'bash_code_execution', input: { command: 'python3 -c 1' } }], stop_reason: 'pause_turn', container: { id: 'cont_A', expires_at: new Date(Date.now() + 3600e3).toISOString() }, usage: u });
      return send(200, { content: [{ type: 'text', text: 'XONG container=' + body.container }], stop_reason: 'end_turn', usage: u });
    }
    if (mode === 'join' && !hasResult) return send(200, { content: [{ type: 'tool_use', id: 'j1', name: 'doi_chieu', input: { bang_a: { file: 'Ban hang 29.12.xlsx', sheet: 'Ban', ten: 'Ban' }, bang_b: { sheet: 'CT 29.12', ten: 'CT' }, khoa: [{ cot_a: 'Mã vật tư', cot_b: 'Mã VT' }], so_sanh: [{ cot_a: 'Đơn giá', cot_b: 'Giá CT' }] } }], stop_reason: 'tool_use', usage: u });
    if (mode === 'badsheet' && !hasResult) return send(200, { content: [{ type: 'tool_use', id: 'b1', name: 'xem_dong', input: { file: 'Ban hang 29.12.xlsx', sheet: 'Bán lẻ' } }], stop_reason: 'tool_use', usage: u });
    if (hasResult) return send(200, { content: [{ type: 'text', text: 'KQ ' + last.content.find((c) => c.type === 'tool_result').content }], stop_reason: 'end_turn', usage: u });
    return send(200, { content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn', usage: u });
  });
}).listen(5731);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5732', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5731/v1/messages', ANTHROPIC_FILES_URL: 'http://127.0.0.1:5731/v1/files' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((rs) => srv.stdout.once('data', rs));
let cookie = '';
async function call(p, body, raw) {
  const rr = await fetch('http://127.0.0.1:5732' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', cookie, ...(raw ? raw : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = rr.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: rr.status, j: await rr.json() };
}
const up = (name, b) => call('/api/upload', b, { 'x-file-name': encodeURIComponent(name), 'content-type': 'application/octet-stream' });
const ask = async (m, text, extra = {}) => { mode = m; bodies.length = 0; const x = await call('/api/chat', { text, ...extra }); assert.equal(x.status, 200, JSON.stringify(x.j)); return x.j; };
const blocks = (bd) => bd.messages.flatMap((x) => (Array.isArray(x.content) ? x.content : []));
try {
  const sc = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code: sc, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  assert.equal((await call('/api/admin/settings')).j.codeExec, 'on', 'mặc định bật chạy mã');

  const f = await up('Ban hang 29.12.xlsx', writeXlsx([{ name: 'Ban', rows: ban }, { name: 'CT 29.12', rows: ct }]));
  assert.equal(f.status, 200, JSON.stringify(f.j));
  const shown = fs.readFileSync(path.join(tmp, 'files', 'dung', f.j.id + '.txt'), 'utf8');
  assert.match(shown, /BẢNG LỚN: 585 dòng/); assert.match(shown, /doi_chieu/);

  // Đối chiếu trên máy chủ + chạy mã được bật kèm
  let a = await ask('join', 'kiểm giá từng dòng sheet Ban so với CT 29/12', { fileIds: [f.j.id] });
  const convId = a.convId;
  assert.equal(uploads.length, 1); assert.equal(uploads[0].name, 'Ban hang 29.12.xlsx'); assert.equal(uploads[0].expiry, String(7 * 86400)); assert.equal(uploads[0].key, 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  const b0 = bodies[0];
  assert.ok(b0.tools.some((x) => x.type === 'code_execution_20260521' && x.name === 'code_execution'));
  assert.ok(b0.tools.some((x) => x.name === 'doi_chieu') && b0.tools.some((x) => x.name === 'xem_dong'));
  assert.deepEqual(blocks(b0).filter((c) => c.type === 'container_upload'), [{ type: 'container_upload', file_id: 'file_1' }]);
  const sys = typeof b0.system === 'string' ? b0.system : b0.system.map((x) => x.text).join('\n');
  assert.match(sys, /CHẠY MÃ TRÊN FILE: các file "Ban hang 29\.12\.xlsx"/); assert.match(sys, /KHÔNG ĐỌC ĐỦ THÌ NÓI RÕ/);
  const res = JSON.parse(a.message.text.slice(3));
  assert.equal(res.bang_a, 'Ban hang 29.12.xlsx / sheet "Ban"'); assert.equal(res.bang_b, 'Ban hang 29.12.xlsx / sheet "CT 29.12"');
  assert.equal(res.tom_tat.so_dong_Ban, 585); assert.equal(res.tom_tat.so_dong_CT, 647); assert.equal(res.tom_tat.lech, priceWrongInBan); assert.equal(res.tom_tat.chi_co_o_Ban, 5);
  console.log('✓ hỏi kiểm giá: AI gọi doi_chieu trên cả hai sheet (585 × 647 dòng), file được đưa vào máy chạy mã (giữ 7 ngày)');

  // Câu sau dùng lại file đã tải, không tải lại
  a = await ask('pause', 'tính lại bằng python', { convId });
  assert.deepEqual(blocks(bodies[0]).filter((c) => c.type === 'container_upload').map((c) => c.file_id), ['file_1'], 'file của câu trước vẫn gắn vào hộp chạy mã');
  assert.equal(uploads.length, 1, 'không tải lại file còn hạn');
  assert.equal(bodies.length, 2); assert.equal(bodies[1].container, 'cont_A', 'lượt tiếp sau pause_turn gửi lại mã hộp chạy mã');
  assert.equal(a.message.text, 'XONG container=cont_A');
  console.log('✓ câu sau dùng lại file đã tải; máy chủ AI tạm dừng giữa chừng thì chạy tiếp trong cùng hộp');

  // Sheet không có → báo rõ, không tính nhầm sheet khác
  a = await ask('badsheet', 'xem sheet bán lẻ', { convId });
  assert.match(a.message.text, /không có sheet "Bán lẻ". Các sheet: "Ban", "CT 29\.12"/);
  console.log('✓ hỏi sheet không có thì báo tên các sheet, không lặng lẽ dùng sheet khác');

  // Mô hình không hỗ trợ chạy mã → tự bỏ, vẫn trả lời; câu sau không thử lại
  a = await ask('refuse', 'so giá', { convId });
  assert.equal(a.message.text, 'OK'); assert.equal(bodies.length, 2);
  assert.ok(!bodies[1].tools.some((x) => x.type === 'code_execution_20260521')); assert.ok(!blocks(bodies[1]).some((c) => c.type === 'container_upload'));
  assert.doesNotMatch(typeof bodies[1].system === 'string' ? bodies[1].system : JSON.stringify(bodies[1].system), /CHẠY MÃ TRÊN FILE/);
  a = await ask('refuse', 'so giá lần 2', { convId });
  assert.equal(bodies.length, 1, 'đã nhớ mô hình không hỗ trợ');
  const errs = fs.readFileSync(path.join(tmp, 'error.log'), 'utf8');
  assert.match(errs, /code_exec/);
  console.log('✓ máy chủ AI từ chối chạy mã thì bỏ chạy mã, vẫn trả lời; ghi nhật ký lỗi');

  // Quản trị tắt chạy mã
  await call('/api/admin/settings', { codeExec: 'off' });
  assert.equal((await call('/api/admin/settings')).j.codeExec, 'off');
  const f2 = await up('CT moi.csv', Buffer.from('Mã,Giá\nA,1\n'));
  a = await ask('', 'xem', { fileIds: [f2.j.id] });
  assert.equal(uploads.length, 1, 'tắt thì không tải file lên');
  assert.ok(!bodies[0].tools.some((x) => x.type === 'code_execution_20260521'));
  console.log('✓ quản trị tắt được chạy mã (không tải file lên, không có công cụ)');
  const usage = fs.readFileSync(path.join(tmp, 'usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(usage.some((x) => x.code === 1), 'sổ chi phí ghi câu có chạy mã');
} finally { srv.kill(); fake.close(); }
