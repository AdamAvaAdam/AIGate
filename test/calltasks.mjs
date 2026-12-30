// Việc gọi hàng (0.45.0): chấm điểm theo nhịp lấy hàng, câu gợi ý kiểu Zalo AI, 50 việc/người,
// note bắt buộc có kết quả và một câu, Không nghe gọi lại một lần, Hẹn lấy quay lại đúng ngày, việc chưa xong sang hôm sau.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { SqlStore } from '../lib/gvstore.mjs';
import { profiles, score, reason, Calls, byProduct, byCustomer, addDays } from '../lib/calltasks.mjs';

const today = '2026-12-30';
const o = (cKey, date, items, staff = 'A') => ({ so: cKey + date, date, cust: 'Điện máy ' + cKey, cKey, staff, sKey: staff, lines: items.map(([name, qty, net]) => ({ pKey: name.toLowerCase().replace(/[^a-z0-9]/g, ''), name, qty, net, free: !net, outdoor: false })), net: items.reduce((a, x) => a + x[2], 0), qty: 0 });
const orders = [];
// "hoa": 12 ngày lấy một lần, nay 18 ngày chưa lấy → quá nhịp
for (const d of ['2026-10-10', '2026-10-22', '2026-11-03', '2026-11-15', '2026-11-27', '2026-12-12']) orders.push(o('hoa', d, [['Tủ lạnh Toshiba GR-RT234', 2, 8700000], ['Máy giặt Panasonic NA-F90', 1, 5250000]]));
// "minh": vừa lấy hôm qua → không vào
for (const d of ['2026-11-01', '2026-11-20', '2026-12-29']) orders.push(o('minh', d, [['Tủ lạnh Toshiba GR-RT234', 1, 4350000]]));
// "lan": 20 ngày một lần, mới 8 ngày → chưa tới nhịp
for (const d of ['2026-10-20', '2026-11-10', '2026-12-01', '2026-12-22']) orders.push(o('lan', d, [['Máy sấy Electrolux EDV804', 1, 7300000]]));
orders.sort((a, b) => (a.date < b.date ? -1 : 1));

{
  const pf = profiles(orders, today);
  const hoa = pf.get('hoa'); hoa.today = 0;
  assert.equal(hoa.cadence, 12);
  assert.equal(hoa.since, 18);
  const r = reason(hoa);
  assert.match(r, /Đã 18 ngày không nhập hàng, thường 12 ngày lấy một lần\./);
  assert.match(r, /hay lấy Tủ lạnh Toshiba GR-RT234 \(6 lần\)/);
  assert.match(r, /Mời lấy/);
  assert.equal(score(pf.get('minh'), []), null, 'vừa có đơn 1 ngày trước');
  assert.ok(score(hoa, []) > score(pf.get('lan'), []), 'quá nhịp đứng trên chưa tới nhịp');
  assert.equal(score(hoa, [{ result: 'ngung_ban', day: '2026-12-01' }]), null, 'ngừng bán thì bỏ');
  console.log('✓ nhịp lấy hàng, câu gợi ý, điểm: quá nhịp lên trước, vừa có đơn và ngừng bán thì bỏ');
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
