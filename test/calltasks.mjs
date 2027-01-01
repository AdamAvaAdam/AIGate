// Việc gọi hàng (0.45.0): chấm điểm theo nhịp lấy hàng, câu gợi ý kiểu Zalo AI, 50 việc/người,
// note bắt buộc có kết quả và một câu, Không nghe gọi lại một lần, Hẹn lấy quay lại đúng ngày, việc chưa xong sang hôm sau.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { SqlStore } from '../lib/gvstore.mjs';
import { profiles, score, reason, invite, Calls, byProduct, byCustomer, addDays } from '../lib/calltasks.mjs';

const today = '2026-12-30';
const o = (cKey, date, items, staff = 'A') => ({ so: cKey + date, date, cust: 'Điện máy ' + cKey, cKey, staff, sKey: staff, lines: items.map(([name, qty, net]) => ({ pKey: name.toLowerCase().replace(/[^a-z0-9]/g, ''), name, qty, net, free: !net, outdoor: false })), net: items.reduce((a, x) => a + x[2], 0), qty: 0 });
const orders = [];
// "hoa": 12 ngày lấy một lần, nay 18 ngày chưa lấy → quá nhịp
for (const d of ['2026-10-10', '2026-10-22', '2026-11-03', '2026-11-15', '2026-11-27', '2026-12-12']) orders.push(o('hoa', d, [['Tủ lạnh Toshiba GR-RT234', 2, 8700000], ['Máy giặt Panasonic NA-F90', 1, 5250000]]));
// "minh": vừa lấy hôm qua → không vào
for (const d of ['2026-11-01', '2026-11-20', '2026-12-29']) orders.push(o('minh', d, [['Tủ lạnh Toshiba GR-RT234', 1, 4350000]]));
// "lan": 20 ngày một lần, đã 17 ngày (85% nhịp) → vào danh sách nhưng đứng sau "hoa"
for (const d of ['2026-10-14', '2026-11-03', '2026-11-23', '2026-12-13']) orders.push(o('lan', d, [['Máy sấy Electrolux EDV804', 1, 7300000]]));
orders.sort((a, b) => (a.date < b.date ? -1 : 1));

{
  const pf = profiles(orders, today);
  const hoa = pf.get('hoa'); hoa.today = 0;
  assert.equal(hoa.cadence, 12);
  assert.equal(hoa.since, 18);
  const r = reason(hoa);
  assert.match(r, /^Đã 18 ngày chưa nhập hàng, thường 12 ngày lấy một lần\./);
  assert.match(r, /Hay lấy Tủ lạnh Toshiba GR-RT234 \(6 lần\)/);
  assert.ok(!/Mời lấy/.test(r), 'mời lấy nằm dòng riêng');
  assert.equal(invite(hoa), 'Mời lấy: Tủ lạnh Toshiba GR-RT234 hoặc Máy giặt Panasonic NA-F90');
  assert.equal(score(pf.get('minh'), []), null, 'vừa có đơn 1 ngày trước');
  assert.ok(score(hoa, []) > score(pf.get('lan'), []), 'quá nhịp đứng trên chưa tới nhịp');
  assert.equal(score(hoa, [{ result: 'ngung_ban', day: '2026-12-01' }]), null, 'ngừng bán thì bỏ');
  console.log('✓ nhịp lấy hàng, câu gợi ý, điểm: quá nhịp lên trước, vừa có đơn và ngừng bán thì bỏ');
}

// 0.47.0: lần lấy gộp đơn sát ngày, nhịp cần 30 ngày số liệu, chưa tới 80% nhịp thì chưa gọi, thời tiết và mùa vụ
{
  const O = [];
  // "big": tuần nào cũng lấy, mỗi lần lên 2 đơn liền ngày → nhịp 7, không phải 1
  for (const d of ['2026-11-02', '2026-11-03', '2026-11-09', '2026-11-10', '2026-11-16', '2026-11-17', '2026-11-23', '2026-11-24', '2026-11-30', '2026-12-01', '2026-12-07', '2026-12-08', '2026-12-14', '2026-12-15', '2026-12-21', '2026-12-22']) O.push(o('big', d, [['Điều hòa Toshiba RAS-H10', 3, 21000000], ['Tủ lạnh Toshiba GR-RT234', 1, 4350000]]));
  // "moi": 3 lần trong 3 tuần (chưa đủ 30 ngày số liệu) → chưa tính nhịp, mới 9 ngày → chưa gọi
  for (const d of ['2026-12-07', '2026-12-14', '2026-12-21']) O.push(o('moi', d, [['Máy giặt Toshiba AW-M1100JV', 1, 5000000]]));
  // "it": 2 lần, lần cuối 40 ngày trước → gọi, xếp sau khách đến nhịp
  for (const d of ['2026-10-01', '2026-11-20']) O.push(o('it', d, [['Máy giặt Toshiba AW-DM1600LV', 1, 9000000], ['Máy giặt Toshiba AW-DM1100JV', 1, 7000000]]));
  O.sort((a, b) => (a.date < b.date ? -1 : 1));
  const pf = profiles(O, today);
  const big = pf.get('big'), moi = pf.get('moi'), it = pf.get('it');
  for (const p of pf.values()) p.today = Math.round(Date.parse(today + 'T00:00:00Z') / 86400000);
  assert.equal(big.times, 8, '16 đơn là 8 lần lấy'); assert.equal(big.cadence, 7); assert.equal(big.since, 8);
  assert.equal(moi.cadence, null, 'chưa đủ 30 ngày số liệu'); assert.equal(score(moi, []), null, 'chưa đủ nhịp, mới 9 ngày thì chưa gọi');
  assert.equal(it.cadence, null); const sIt = score(it, []); assert.ok(sIt > 0 && sIt < 80, 'chưa đủ lịch sử: điểm dưới mọi khách đến nhịp');
  const sBig = score(big, []); assert.ok(sBig >= 100 && sBig > sIt);
  assert.equal(invite(it), 'Mời lấy: Máy giặt Toshiba AW-DM1600LV hoặc AW-DM1100JV');
  // thời tiết hợp mặt hàng khách hay lấy: cộng điểm, có câu thời tiết, mặt hàng hợp thời tiết lên đầu dòng mời
  const wx = { wx: [{ type: 'nong', text: 'Hưng Yên nắng nóng từ thứ Sáu, cao nhất 37°C', words: ['điều hòa', 'quạt'] }] };
  assert.equal(score(big, [], wx), sBig + 30);
  assert.match(reason(big, wx), /Hưng Yên nắng nóng từ thứ Sáu, cao nhất 37°C\./);
  const wet = { wx: [{ type: 'mua', text: 'Hưng Yên mưa nhiều ngày', words: ['máy sấy'] }] };
  assert.equal(score(big, [], wet), sBig, 'thời tiết không hợp hàng khách lấy thì không cộng'); assert.ok(!/mưa/.test(reason(big, wet)));
  const ss = { season: 'Hưng Yên đang mùa lúa vụ xuân, đến hết tháng 6' };
  assert.equal(score(big, [], ss), sBig + 20); assert.match(reason(big, ss), /đang mùa lúa vụ xuân, đến hết tháng 6\.$/);
  // vừa báo chưa cần 2 ngày trước: tạm chưa gọi; 3 ngày trước thì gọi lại
  assert.equal(score(big, [{ result: 'chua_can', day: '2026-12-28' }]), null);
  assert.ok(score(big, [{ result: 'chua_can', day: '2026-12-27' }]) > 0);
  // khách gần đến nhịp (dưới 80%) chưa gọi
  const near = { ...big, since: 5 }; assert.equal(score(near, []), null);
  console.log('✓ 0.47.0: đơn sát ngày gộp một lần lấy, nhịp cần 30 ngày số liệu, qua 80% nhịp mới gọi, thời tiết và mùa vụ cộng điểm, dòng mời lấy riêng');
}

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-calls-'));
  const c = new Calls(dir, process.env.GV_STORE === 'sqlite' ? new SqlStore(path.join(dir, 'gv.db'), (await import('../lib/sqlite.mjs')).WasmDatabaseSync) : undefined);
  const owned = new Set(['hoa', 'minh', 'lan']);
  const d = c.build('a', { day: today, orders, owned, quota: 50 });
  assert.deepEqual(d.items.map((x) => x.id), ['hoa', 'lan']);
  assert.throws(() => c.result('a', today, 'hoa', { result: 'co_don', note: 'ok' }), /ít nhất một câu/);
  assert.throws(() => c.result('a', today, 'hoa', { result: 'xx', note: 'khách lấy 2 tủ' }), /Chọn kết quả/);
  assert.throws(() => c.result('a', today, 'hoa', { result: 'chua_can', note: 'khách còn hàng nhiều' }), /lý do/);
  assert.throws(() => c.result('a', today, 'hoa', { result: 'chua_can', why: 'gia_cao', note: 'nơi khác rẻ hơn' }), /giá/);
  let x = c.result('a', today, 'hoa', { result: 'khong_nghe', note: 'gọi 2 lần không nghe máy' });
  assert.equal(x.status, 'retry'); assert.equal(x.done, false);
  x = c.result('a', today, 'hoa', { result: 'hen_lay', follow: '2027-01-02', product: 'GR-RT234', note: 'hẹn đầu tháng lấy 2 tủ' });
  assert.equal(x.done, true); assert.equal(x.status, 'later');
  // dựng lại trong ngày không nhân đôi, không đảo thứ tự
  const d2 = c.build('a', { day: today, orders, owned });
  assert.deepEqual(d2.items.map((i) => i.id), ['hoa', 'lan']);
  assert.equal(d2.items[0].note, 'hẹn đầu tháng lấy 2 tủ');
  // khách có đơn trong ngày (dán thêm) thì tự gạch
  const more = [...orders, o('lan', today, [['Máy sấy Electrolux EDV804', 1, 7300000]])];
  const d3 = c.build('a', { day: today, orders: more, owned });
  assert.equal(d3.items.find((i) => i.id === 'lan').auto, 'Đã có đơn');
  // khách chuyển sang người khác giữa ngày: dòng tự gạch, ghi rõ
  const d3b = c.build('b', { day: today, orders, owned: new Set(['hoa', 'lan']) });
  const d3c = c.build('b', { day: today, orders, owned: new Set(['hoa']) });
  assert.equal(d3c.items.find((i) => i.id === 'lan').auto, 'Khách đã chuyển người giữ'); void d3b;
  // hôm sau: việc chưa xong sang hôm sau; đến 02/01 thì hẹn lấy quay lại
  const d4 = c.build('a', { day: '2026-12-31', orders, owned });
  assert.ok(!d4.items.some((i) => i.id === 'hoa' && i.carry), 'chưa tới ngày hẹn');
  const d5 = c.build('a', { day: '2027-01-02', orders, owned });
  const hoa = d5.items.find((i) => i.id === 'hoa');
  assert.match(hoa.carry, /Hẹn lấy ngày 02\/01\/2027: GR-RT234/);
  assert.equal(d5.items[0].id, 'hoa', 'việc hẹn lên đầu');
  assert.equal(c.summary(c.getDay('a', today)).hen_lay, 1);
  assert.ok(c.log('a').hoa.length === 2);
  c.st.close?.(); fs.rmSync(dir, { recursive: true, force: true });
  console.log('✓ dựng việc, note bắt buộc, gọi lại một lần, hẹn quay lại đúng ngày, có đơn trong ngày tự gạch');
}

{
  const f = byProduct(orders, 'GR-RT234', today);
  assert.deepEqual(f.map((x) => x.key), ['hoa', 'minh']);
  assert.equal(f[0].overdue, true);
  const k = byCustomer(orders, 'hoa', today, new Set(['lan']));
  assert.equal(k.items[0].times, 6);
  assert.equal(k.months.length, 3);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  console.log('✓ lọc theo sản phẩm và theo khách');
}

// 0.51.0: bảng đội chỉ đếm kết quả ghi trong ngày (việc chuyển từ hôm trước mang lịch sử cũ)
{
  const CT = Calls;
  const ct = new CT(fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-sum-')));
  const d = { day: '2027-01-02', items: [{ id: 'a', history: [{ day: '2027-01-01', at: 1, result: 'khong_nghe' }] }, { id: 'b', done: true, history: [{ day: '2027-01-01', at: 2, result: 'khong_nghe' }, { day: '2027-01-02', at: 50, result: 'co_don' }, { day: '2027-01-02', at: 90, result: 'hen_lay' }] }] };
  const s = ct.summary(d);
  assert.equal(s.called, 1); assert.equal(s.khong_nghe, 0); assert.equal(s.co_don, 1); assert.equal(s.hen_lay, 1); assert.equal(s.first, 50); assert.equal(s.last, 90); assert.equal(s.done, 1);
  console.log('✓ summary chỉ đếm trong ngày');
}
