// 0.47.0: gợi ý gọi hàng theo nhịp lấy hàng, cân thời tiết và mùa vụ ở tỉnh của khách; dòng Mời lấy riêng;
// dải Việc hôm nay trên khung chat chính cho nhân viên và cho quản trị.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-v047-'));
const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const iso = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
const ago = (n) => { const d = iso(-n); return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4); };
const T = '\t', row = (...c) => c.join(T) + T + T + T, fmt = (n) => n.toLocaleString('de-DE');
let seq = 1; const lines = []; let tq = 0, tn = 0;
const order = (d, cust, items) => {
  const so = `SO12/26-${String(seq++).padStart(5, '0')}`, q = items.reduce((a, x) => a + x[1], 0), n = items.reduce((a, x) => a + x[1] * x[2], 0);
  tq += q; tn += n;
  lines.push(row('', '', `Đơn hàng: ${so}`, '', '', '', '', q, '', fmt(n), fmt(n) + '.00'));
  for (const [name, qty, price] of items) lines.push(row(so, d, cust, 'Trần Văn Bình', 'PL', name, 'Chiếc', qty, fmt(price) + '.00', fmt(qty * price), fmt(qty * price) + '.00'));
};
// Hòa An (Hưng Yên, có tọa độ): 10 ngày một lần, nay 10 ngày, hay lấy điều hòa và tủ lạnh → nắng nóng Hưng Yên cộng điểm
for (const n of [70, 60, 50, 40, 30, 20, 10]) order(ago(n), 'Điện Máy Hòa An HY', [['Điều hòa Toshiba RAS-H10C4KCVG-V', 2, 9000000], ['Tủ lạnh Toshiba GR-RT234WE-PMV(52)', 1, 4350000]]);
// Minh Châu (Hà Nội, theo chữ cuối tên): 10 ngày một lần, nay 10 ngày, hay lấy máy giặt → không hợp nắng nóng, nhưng Hà Nội đang mùa rau vụ đông
for (const n of [70, 60, 50, 40, 30, 20, 10]) order(ago(n), 'Điện Máy Minh Châu HN', [['Máy giặt Toshiba AW-DM1600LV(SG)', 1, 9000000], ['Máy giặt Toshiba AW-DM1100JV(MK)', 1, 7000000]]);
// Phú Gia (Hưng Yên): 3 đơn trong 2 ngày liền + 2 đơn rải rác → chưa đủ 3 lần lấy, 35 ngày chưa lấy → cuối danh sách
order(ago(80), 'Điện Máy Phú Gia HY', [['Quạt Toshiba F-LSA10', 2, 1500000]]); order(ago(36), 'Điện Máy Phú Gia HY', [['Quạt Toshiba F-LSA10', 2, 1500000]]); order(ago(35), 'Điện Máy Phú Gia HY', [['Quạt Toshiba F-LSA10', 2, 1500000]]);
// Tân Phát: tuần nào cũng lên 2 đơn liền ngày → nhịp 7 (không phải 1), mới 4 ngày → chưa tới 80% nhịp, chưa gọi
for (const n of [46, 45, 39, 38, 32, 31, 25, 24, 18, 17, 11, 10, 5, 4]) order(ago(n), 'Điện Máy Tân Phát HY', [['Tủ lạnh Toshiba GR-RT234WE-PMV(52)', 1, 4350000]]);
lines.push(row('', '', 'Tổng cộng:', '', '', '', '', tq, '', fmt(tn), fmt(tn) + '.00'));
const paste = lines.join('\n');

// Thời tiết đã thu sẵn: Hưng Yên nắng nóng 3 ngày tới, Hà Nội bình thường (máy chủ không thu lại vì dữ liệu còn mới)
fs.mkdirSync(path.join(tmp, 'weather'), { recursive: true });
const day = (n, tmax, tmin = 24, rain = 0) => ({ d: iso(n), tmax, tmin, rain, kind: 'nang' });
const at = Date.now();
fs.writeFileSync(path.join(tmp, 'weather', 'latest.json'), JSON.stringify({ at, items: {
  'hung-yen': { code: 'hung-yen', ok: true, at, src: 'metno', days: [day(0, 33), day(1, 37), day(2, 38), day(3, 36), day(4, 33)] },
  'ha-noi': { code: 'ha-noi', ok: true, at, src: 'metno', days: [day(0, 25), day(1, 26), day(2, 25), day(3, 24), day(4, 25)] },
} }));

const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5748', DATA_DIR: tmp, WEATHER_FIRST_MS: '3600000', WEATHER_TICK_MS: '3600000', WEATHER_TEST_BASE: 'http://127.0.0.1:9' }, stdio: ['ignore', 'pipe', 'inherit'] });
let out = ''; srv.stdout.on('data', (d) => { out += d; });
await new Promise((r) => { const t = setInterval(() => { if (/chạy tại/.test(out)) { clearInterval(t); r(); } }, 50); });
const jar = {}; let who = '';
const call = async (p, b, raw) => { const r = await fetch('http://127.0.0.1:5748' + p, { method: b !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': raw ? 'text/plain' : 'application/json', cookie: jar[who] || '' }, body: b === undefined ? undefined : raw ? b : JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc && /^aig=[a-f0-9]/.test(sc)) jar[who] = sc.split(';')[0]; const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, j, text: t }; };
const as = async (u, pw) => { who = u; assert.equal((await call('/api/login', { u, pw })).status, 200); };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await as('dung', 'matkhau123');
  assert.equal((await call('/api/admin/users/bulk', { items: [{ u: 'binh', name: 'Trần Văn Bình', dept: 'Bán buôn', pw: 'binh12345', createIfMissing: true }, { u: 'cuc', name: 'Lê Thị Cúc', dept: 'Bán buôn', pw: 'cuc123456', createIfMissing: true }] })).status, 200);
  assert.equal((await call('/api/admin/sales/custlist/import', 'Mã điểm\tTên điểm\tĐịa chỉ\tKinh độ\tVĩ độ\n0321.001\tĐiện Máy Hòa An HY\tVăn Lâm\t106.05\t20.97', true)).status, 200);
  assert.equal((await call('/api/admin/sales/import', paste, true)).status, 200);
  const st = (await call('/api/admin/sales')).j;
  assert.equal((await call('/api/admin/sales/staff', { key: st.staff[0].key, u: 'binh' })).status, 200);
  // quản trị: dải Giao việc trên khung chat chính — chưa ai mở
  let b = (await call('/api/calls/brief')).j;
  assert.equal(b.mine, undefined, 'quản trị không giữ khách thì không có việc của mình');
  assert.deepEqual(b.team, { people: 1, total: 50, called: 0, notOpened: 1, admin: true });

  await as('binh', 'binh12345');
  b = (await call('/api/calls/brief')).j;
  assert.deepEqual(b.mine, { total: 3, called: 0, done: 0, follow: 0 });
  assert.equal(b.team, undefined, 'nhân viên không thấy cả nhóm');
  const r = (await call('/api/calls')).j;
  const ids = r.items.map((x) => x.name);
  assert.deepEqual(ids, ['Điện Máy Hòa An HY', 'Điện Máy Minh Châu HN', 'Điện Máy Phú Gia HY'], 'đến nhịp lên trước, thời tiết hợp hàng lên đầu, chưa đủ lịch sử xếp cuối, Tân Phát chưa tới nhịp');
  const [hoa, minh, phu] = r.items;
  assert.match(hoa.reason, /^Đã 10 ngày chưa nhập hàng, thường 10 ngày lấy một lần\. Hay lấy Điều hòa Toshiba/);
  assert.match(hoa.reason, /Hưng Yên nắng nóng từ mai, cao nhất 38°C\./);
  assert.ok(!/Mời lấy/.test(hoa.reason));
  assert.ok(hoa.score > minh.score);
  assert.match(minh.reason, /Hà Nội đang mùa rau vụ đông/);
  assert.ok(!/nắng nóng/.test(minh.reason));
  assert.match(phu.reason, /6 tháng nay lấy 2 lần \(chưa đủ để tính nhịp\)/, 'hai đơn liền ngày tính một lần lấy');
  assert.ok(phu.score < 80);
  // dòng mời lấy: không mời hàng vừa lấy trong 14 ngày; Minh Châu lấy 10 ngày trước → không có dòng mời
  assert.equal(hoa.invite, ''); assert.equal(minh.invite, '');
  assert.equal(phu.invite, 'Mời lấy: Quạt Toshiba F-LSA10');
  // gọi một khách, dải cập nhật
  assert.equal((await call('/api/calls/result', { id: hoa.id, result: 'co_don', note: 'khách lấy 3 điều hòa tuần này' })).status, 200);
  b = (await call('/api/calls/brief')).j;
  assert.deepEqual(b.mine, { total: 3, called: 1, done: 1, follow: 0 });
  await as('dung', 'matkhau123');
  b = (await call('/api/calls/brief')).j;
  assert.deepEqual(b.team, { people: 1, total: 3, called: 1, notOpened: 0, admin: true });
  // thời tiết được thu thêm cho tỉnh của khách đang có người giữ
  const wa = (await call('/api/admin/weather')).j;
  assert.ok(wa.inUse >= 2, 'tỉnh của khách (Hưng Yên, Hà Nội) vào danh sách thu thời tiết');
  console.log('✓ 0.47.0: xếp theo nhịp, thời tiết hợp hàng và mùa vụ tỉnh khách cộng điểm, đơn liền ngày tính một lần lấy, dòng Mời lấy riêng');
  console.log('✓ 0.47.0: dải Việc hôm nay cho nhân viên và Giao việc cho quản trị, số cập nhật sau mỗi cuộc gọi');
} finally { srv.kill(); }
fs.rmSync(tmp, { recursive: true, force: true });
