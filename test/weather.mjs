// Kiểm thử vùng phụ trách + thời tiết (0.35.0): danh sách 63 tỉnh cũ, đọc dự báo MET Norway và Open-Meteo,
// câu gợi ý bán hàng theo thời tiết, gán tỉnh theo người và theo bộ phận, mỗi người chỉ thấy tỉnh của mình,
// máy chủ chỉ thu đúng các tỉnh đang được gán và không thu lại dày hơn mức cho phép.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { PROVINCES, PROVINCE, REGIONS, cleanCodes, parseMet, parseOpenMeteo, salesHints, provinceHint, DEFAULTS, Weather, viewFor, vnDay, metUrl, openMeteoUrl } from '../lib/weather.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

// ---------- 1) danh sách tỉnh ----------
{
  assert.equal(PROVINCES.length, 63, '63 tỉnh, thành cũ');
  assert.equal(new Set(PROVINCES.map((p) => p.code)).size, 63, 'mã không trùng');
  assert.equal(new Set(PROVINCES.map((p) => p.name)).size, 63, 'tên không trùng');
  for (const p of PROVINCES) {
    assert.ok(p.lat > 8.4 && p.lat < 23.4 && p.lon > 102.1 && p.lon < 109.5, `${p.name} nằm trong Việt Nam`);
    assert.ok(REGIONS.some((r) => r.k === p.region), p.name);
  }
  const by = (k) => PROVINCES.filter((p) => p.region === k).length;
  assert.equal(by('dbsh') + by('db') + by('tb'), 25, 'miền Bắc 25 tỉnh');
  assert.equal(by('btb') + by('ntb') + by('tn'), 19, 'miền Trung 19 tỉnh');
  assert.equal(by('dnb') + by('dbscl'), 19, 'miền Nam 19 tỉnh');
  assert.equal(PROVINCE['nam-dinh'].name, 'Nam Định'); assert.equal(PROVINCE['ha-giang'].seat, 'Hà Giang');
  assert.deepEqual(cleanCodes(['son-la', 'hung-yen', 'xx', 'HUNG-YEN', 'ha-noi']), ['ha-noi', 'hung-yen', 'son-la'], 'bỏ mã lạ, bỏ trùng, xếp Bắc → Nam');
  assert.match(metUrl(PROVINCE['hung-yen']), /lat=20\.646&lon=106\.051$/);
  assert.match(openMeteoUrl([PROVINCE['ha-noi'], PROVINCE['hung-yen']]), /latitude=21\.028%2C20\.646/);
}

// ---------- 2) đọc dự báo ----------
// Dựng chuỗi MET Norway: 3 ngày đầu theo giờ, rồi 6 giờ một mốc (giờ UTC; Việt Nam = UTC+7)
function metSample({ start = Date.UTC(2026, 11, 19, 17), hours = 60, sixes = 12, temp = (h) => 20 + 6 * Math.sin(((h - 8) / 24) * 2 * Math.PI), rain = () => 0, sym = () => 'clearsky_day' } = {}) {
  const ts = [];
  for (let i = 0; i < hours; i++) {
    const t = start + i * 3600000, h = new Date(t + 7 * 3600000).getUTCHours();
    ts.push({ time: new Date(t).toISOString().replace('.000', ''), data: { instant: { details: { air_temperature: +temp(h, t).toFixed(1), relative_humidity: 80 } }, next_1_hours: { summary: { symbol_code: sym(h, t) }, details: { precipitation_amount: rain(h, t), probability_of_precipitation: rain(h, t) ? 80 : 5 } }, next_6_hours: { summary: { symbol_code: sym(h, t) }, details: { precipitation_amount: 6 * rain(h, t) } } } });
  }
  let t = start + hours * 3600000; t -= t % (6 * 3600000);
  for (let i = 0; i < sixes; i++, t += 6 * 3600000) {
    const h = new Date(t + 7 * 3600000).getUTCHours();
    ts.push({ time: new Date(t).toISOString().replace('.000', ''), data: { instant: { details: { air_temperature: +temp(h, t).toFixed(1) } }, next_6_hours: { summary: { symbol_code: sym(h, t) }, details: { air_temperature_max: +(temp(h, t) + 2).toFixed(1), air_temperature_min: +(temp(h, t) - 2).toFixed(1), precipitation_amount: 6 * rain(h, t), probability_of_precipitation: rain(h, t) ? 70 : 10 } } } });
  }
  return { type: 'Feature', properties: { meta: { updated_at: '2026-12-19T16:00:00Z' }, timeseries: ts } };
}
{
  const r = parseMet(metSample());
  assert.equal(r.days[0].d, '2026-12-20', 'giờ UTC đổi sang ngày Việt Nam');
  assert.ok(r.days.length >= 5, 'đủ 5 ngày trở lên');
  assert.ok(Math.abs(r.days[0].tmax - 26) < 0.6 && Math.abs(r.days[0].tmin - 14) < 0.6, JSON.stringify(r.days[0]));
  assert.equal(r.days[0].kind, 'nang'); assert.equal(r.days[0].rain, 0);
  assert.equal(r.now.t != null, true); assert.equal(r.updated, '2026-12-19T16:00:00Z');
  // mưa: mỗi giờ 1 mm từ 13h đến 18h giờ VN, và theo mốc 6 giờ không bị cộng đôi
  const wet = parseMet(metSample({ rain: (h) => (h >= 13 && h <= 18 ? 1 : 0), sym: (h) => (h >= 13 && h <= 18 ? 'rain' : 'cloudy') }));
  assert.equal(wet.days[0].rain, 6, 'mưa theo giờ cộng đúng, không cộng thêm mốc 6 giờ chồng lên');
  assert.equal(wet.days[0].kind, 'mua'); assert.equal(wet.days[0].pop, 80);
  const thunder = parseMet(metSample({ rain: (h) => (h === 15 ? 25 : 0), sym: (h) => (h === 15 ? 'heavyrainandthunder' : 'cloudy') }));
  assert.equal(thunder.days[0].kind, 'dong');
  assert.throws(() => parseMet({ properties: {} }), /không đúng dạng/);

  const om = parseOpenMeteo([{ current: { temperature_2m: 21.4, weather_code: 3, relative_humidity_2m: 77 }, daily: { time: ['2026-12-20', '2026-12-21'], weather_code: [61, 0], temperature_2m_max: [24.2, 26], temperature_2m_min: [15.1, 16], precipitation_sum: [7.5, 0], precipitation_probability_max: [90, 5] } },
    { daily: { time: ['2026-12-20'], weather_code: [95], temperature_2m_max: [30], temperature_2m_min: [22], precipitation_sum: [12], precipitation_probability_max: [70] } }]);
  assert.equal(om.length, 2);
  assert.deepEqual(om[0].days[0], { d: '2026-12-20', tmax: 24.2, tmin: 15.1, rain: 7.5, pop: 90, kind: 'mua' });
  assert.equal(om[0].days[1].kind, 'nang'); assert.equal(om[1].days[0].kind, 'dong'); assert.equal(om[0].now.t, 21.4);
  assert.equal(parseOpenMeteo({ daily: { time: ['2026-12-20'], weather_code: [2], temperature_2m_max: [20], temperature_2m_min: [10], precipitation_sum: [0] } }).length, 1, 'một tỉnh trả một đối tượng');
}

// ---------- 3) câu gợi ý bán hàng ----------
{
  const mk = (code, arr) => ({ code, days: arr.map(([tmax, tmin, rain], i) => ({ d: `2026-12-${String(20 + i).padStart(2, '0')}`, tmax, tmin, rain, kind: rain >= 2 ? 'mua' : 'nang' })) });
  const cfg = { ...DEFAULTS };
  const hot = mk('hung-yen', [[33, 26, 0], [36, 27, 0], [37.4, 28, 0], [35, 27, 0], [30, 25, 0]]);
  assert.deepEqual(provinceHint(hot, cfg, '2026-12-20').map((h) => [h.type, h.n, h.peak, h.from]), [['nong', 3, 37.4, '2026-12-21']]);
  const one = mk('ha-noi', [[36, 26, 0], [30, 25, 0], [30, 25, 0], [30, 25, 0], [30, 25, 0]]);
  assert.equal(provinceHint(one, cfg, '2026-12-20').length, 0, 'một ngày nóng chưa đủ');
  const cold = mk('son-la', [[18, 9, 0], [17, 8, 0], [20, 12, 0], [22, 14, 0], [22, 15, 0]]);
  assert.equal(provinceHint(mk('hung-yen', [[20, 13, 0], [19, 12, 0], [19, 13, 0]]), cfg, '2026-12-20').length, 0, 'đêm 12–13°C mà ngày 19–20°C (trung bình trên 15°C) chưa phải rét đậm');
  const wet = mk('nam-dinh', [[24, 18, 8], [23, 18, 12], [24, 19, 0.2], [22, 18, 6], [23, 18, 1]]);
  const dry2 = mk('thai-binh', [[24, 18, 8], [23, 18, 12], [24, 19, 0], [22, 18, 0], [23, 18, 0]]);
  const hs = salesHints([hot, cold, wet, dry2], cfg, '2026-12-20');
  assert.deepEqual(hs.map((h) => h.type), ['nong', 'ret', 'mua']);
  assert.match(hs[0].text, /Hưng Yên từ mai, cao nhất 37°C/); assert.match(hs[0].tip, /điều hòa, quạt/);
  assert.match(hs[1].text, /^Rét đậm ở Sơn La.*thấp nhất 8°C/); assert.match(hs[1].tip, /máy sưởi/);
  assert.deepEqual(hs[2].codes, ['nam-dinh'], 'hai ngày mưa chưa tính là mưa kéo dài'); assert.match(hs[2].tip, /máy sấy/);
  const many = salesHints(['ha-noi', 'hai-phong', 'bac-ninh', 'hai-duong', 'hung-yen'].map((c) => mk(c, [[36, 27, 0], [36, 27, 0], [30, 25, 0]])), cfg, '2026-12-20');
  assert.match(many[0].text, /Hà Nội, Hải Phòng, Bắc Ninh và 2 tỉnh khác từ hôm nay/);
  assert.match(salesHints([hot, mk('hai-duong', [[36, 27, 0], [36, 27, 0], [30, 25, 0]])], cfg, '2026-12-20')[0].text, /Hưng Yên, Hải Dương trong 5 ngày tới/, 'mỗi tỉnh bắt đầu một ngày thì không ghi một ngày chung');
  assert.equal(salesHints([hot], { ...cfg, tips: { ...cfg.tips, nong: '' } }, '2026-12-20')[0].tip, '', 'bỏ trống ô hàng thì chỉ báo thời tiết');
  assert.equal(provinceHint(hot, cfg, '2026-12-24').length, 0, 'ngày đã qua không tính');
}

// ---------- 4) lưu, chọn tỉnh cần thu, xem theo người ----------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-wx-'));
  const w = new Weather(dir);
  assert.equal(w.config().source, 'metno', 'mặc định MET Norway (dùng được cho doanh nghiệp)');
  assert.throws(() => w.saveConfig({ source: 'abc' }), /Nguồn/);
  assert.throws(() => w.saveConfig({ contact: 'khong phai email' }), /Email/);
  assert.equal(w.saveConfig({ timesPerDay: 12 }).timesPerDay, 8);
  w.saveConfig({ timesPerDay: 8 });
  assert.equal(w.gapMs(), 3 * 3600000, 'không bao giờ dày hơn 3 giờ một lần');
  const calls = [];
  const fj = async (url, o) => { calls.push([url, o.userAgent]); if (/lat=21\.327/.test(url)) throw Error('Nguồn thời tiết trả lỗi 500'); return metSample(); };
  let t = Date.UTC(2026, 11, 19, 23);
  const rec = await w.run({ codes: ['hung-yen', 'son-la', 'xx'], fetchJson: fj, userAgent: 'AIGate/test', wait: async () => {}, now: () => t });
  assert.equal(rec.n, 2); assert.equal(rec.ok, 1); assert.match(rec.errors[0], /Sơn La/);
  assert.ok(calls.every(([, ua]) => ua === 'AIGate/test'));
  assert.deepEqual(w.due(['hung-yen', 'son-la'], t + 60000), [], 'vừa thu xong, tỉnh lỗi chờ 30 phút mới thử lại');
  assert.deepEqual(w.due(['hung-yen', 'son-la'], t + 31 * 60000), ['son-la']);
  assert.deepEqual(w.due(['hung-yen', 'son-la', 'ha-noi'], t + 3 * 3600000 + 1), ['ha-noi', 'hung-yen', 'son-la']);
  const v = viewFor(['hung-yen', 'son-la'], w, w.config(), t + 3600000);
  assert.equal(v.today, vnDay(t)); assert.equal(v.list.length, 2);
  assert.ok(v.list[0].days.length >= 4 && v.list[0].days[0].d === '2026-12-20');
  assert.equal(v.list[1].days.length, 0, 'tỉnh lỗi chưa có dữ liệu');
  assert.match(v.credit, /MET Norway/);
  w.prune(['son-la']);
  assert.deepEqual(Object.keys(w.data().items), ['son-la'], 'bỏ dữ liệu tỉnh không còn ai được gán');
}

// ---------- 5) máy chủ: gán tỉnh, thu, mỗi người chỉ thấy tỉnh của mình ----------
const T0 = Date.parse(vnDay(Date.now()) + 'T00:00:00Z') - 7 * 3600000; // nửa đêm hôm nay giờ Việt Nam
const DAYS = Array.from({ length: 7 }, (_, i) => vnDay(T0 + i * 86400000 + 3600000));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-wxs-'));
let hits = [];
const src = http.createServer((req, res) => {
  hits.push({ url: req.url, ua: req.headers['user-agent'] || '' });
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/weatherapi/locationforecast/2.0/complete') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(metSample({ start: T0, temp: (h) => (+u.searchParams.get('lat') > 21 ? 30 + 7 * Math.sin(((h - 8) / 24) * 2 * Math.PI) : 22) }))); }
  if (u.pathname === '/v1/forecast') {
    const n = u.searchParams.get('latitude').split(',').length;
    const one = { current: { temperature_2m: 20, weather_code: 3 }, daily: { time: DAYS, weather_code: [61, 61, 63, 61, 3, 3, 3], temperature_2m_max: [22, 22, 22, 22, 22, 22, 22], temperature_2m_min: [17, 17, 17, 17, 17, 17, 17], precipitation_sum: [8, 9, 10, 7, 0, 0, 0], precipitation_probability_max: [90, 90, 90, 90, 10, 10, 10] } };
    res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(n === 1 ? one : Array(n).fill(one)));
  }
  res.writeHead(404); res.end('{}');
}).listen(0);
await new Promise((r) => src.once('listening', r));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5699', DATA_DIR: tmp, WEATHER_TEST_BASE: `http://127.0.0.1:${src.address().port}`, WEATHER_TICK_MS: '600000', WEATHER_FIRST_MS: '600000', MARKET_TICK_MS: '600000' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, tok) {
  const r = await fetch('http://127.0.0.1:5699' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : { cookie }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && !tok) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
const until = async (fn, ms = 8000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw Error('hết giờ chờ'); await new Promise((r) => setTimeout(r, 150)); } };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/org', { act: 'dept-add', name: 'Bán hàng' });
  await call('/api/admin/org', { act: 'dept-add', name: 'Kho' });
  await call('/api/admin/users/bulk', { items: [{ u: 'nv1', name: 'Trần Văn Nam', dept: 'Kho', createIfMissing: true }, { u: 'bh1', name: 'Lê Thị Hoa', dept: 'Bán hàng', createIfMissing: true }, { u: 'bh2', name: 'Phạm Minh', dept: 'Bán hàng', createIfMissing: true }] });
  const tok = {}; for (const x of ['nv1', 'bh1', 'bh2']) tok[x] = (await call('/api/admin/as', { u: x })).j.token;

  let r = await call('/api/admin/weather');
  assert.equal(r.status, 200); assert.equal(r.j.provinces.length, 63); assert.equal(r.j.inUse, 0); assert.equal(r.j.config.source, 'metno');
  assert.equal((await call('/api/admin/weather', undefined, tok.nv1)).status, 403, 'nhân viên không vào quản trị');
  assert.equal((await call('/api/admin/weather/assign', { kind: 'user', key: 'nv1', codes: ['ha-noi'] }, tok.bh1)).status, 403, 'nhân viên không tự gán');
  r = await call('/api/weather', undefined, tok.bh1);
  assert.deepEqual(r.j, { on: true, list: [] }, 'chưa gán tỉnh thì không có ô thời tiết');
  assert.equal((await call('/api/admin/weather/run', {})).status, 400, 'chưa gán ai thì chưa có gì để thu');

  // gán theo bộ phận + riêng từng người
  r = await call('/api/admin/weather/assign', { kind: 'dept', key: 'ban hang', codes: ['hung-yen', 'nam-dinh', 'khong-co'] });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.deepEqual(r.j.view.depts.find((d) => d.name === 'Bán hàng').codes, ['hung-yen', 'nam-dinh']);
  r = await call('/api/admin/weather/assign', { kind: 'user', key: 'bh2', codes: ['son-la', 'hung-yen'] });
  assert.deepEqual(r.j.view.users.find((x) => x.u === 'bh2').own, ['hung-yen', 'son-la']);
  assert.equal((await call('/api/admin/weather/assign', { kind: 'dept', key: 'Không có', codes: ['ha-noi'] })).status, 400);
  assert.equal((await call('/api/admin/weather/assign', { kind: 'user', key: 'ai-day', codes: ['ha-noi'] })).status, 400);

  // gán xong máy chủ tự thu các tỉnh mới, đúng ba tỉnh, có User-Agent nhận diện
  await until(async () => { const x = (await call('/api/admin/weather')).j; return !x.running && x.have === 3 ? x : null; });
  const metHits = hits.filter((h) => h.url.startsWith('/weatherapi/'));
  assert.equal(metHits.length, 3, JSON.stringify(hits.map((h) => h.url)));
  assert.ok(metHits.every((h) => /^AIGate\/\d+\.\d+\.\d+ /.test(h.ua)), metHits[0].ua);

  r = await call('/api/weather', undefined, tok.bh1);
  assert.deepEqual(r.j.list.map((x) => x.name), ['Hưng Yên', 'Nam Định'], 'nhân viên bán hàng thấy tỉnh của bộ phận');
  assert.ok(r.j.list[0].days.length >= 4);
  r = await call('/api/weather', undefined, tok.bh2);
  assert.deepEqual(r.j.list.map((x) => x.code), ['hung-yen', 'nam-dinh', 'son-la'], 'riêng + bộ phận, không trùng');
  assert.ok(r.j.hints.some((h) => h.type === 'nong' && h.codes.includes('son-la')), 'Sơn La (vĩ độ > 21 ở máy giả) nóng: có câu chào điều hòa, quạt');
  r = await call('/api/weather', undefined, tok.nv1);
  assert.deepEqual(r.j.list, [], 'người kho không có tỉnh nào');

  // thu ngay khi vừa thu: không gọi lại (giữ đúng mức MET Norway cho phép)
  hits = [];
  r = await call('/api/admin/weather/run', {});
  assert.equal(r.j.started, false); assert.equal(r.j.fresh, true); assert.equal(hits.length, 0);

  // đổi tên bộ phận: tỉnh đi theo
  r = await call('/api/admin/org', { act: 'dept-rename', from: 'Bán hàng', to: 'Kinh doanh' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  r = await call('/api/weather', undefined, tok.bh1);
  assert.deepEqual(r.j.list.map((x) => x.code), ['hung-yen', 'nam-dinh'], 'đổi tên bộ phận vẫn giữ tỉnh');

  // bỏ gán: dữ liệu tỉnh không còn ai dùng được dọn
  await call('/api/admin/weather/assign', { kind: 'user', key: 'bh2', codes: [] });
  r = await call('/api/admin/weather');
  assert.equal(r.j.inUse, 2); assert.equal(r.j.users.find((x) => x.u === 'bh2').own.length, 0);

  // đổi nguồn sang Open-Meteo: một lần gọi cho mọi tỉnh
  hits = [];
  r = await call('/api/admin/weather', { source: 'openmeteo', hints: true, rainDays: 3, rainMm: 5, tips: { mua: 'máy sấy quần áo' } });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  await until(async () => { const x = (await call('/api/admin/weather')).j; return !x.running && x.history[0]?.src === 'openmeteo' ? x : null; });
  assert.equal(hits.filter((h) => h.url.startsWith('/v1/forecast')).length, 1, 'Open-Meteo gọi một lần cho mọi tỉnh');
  r = await call('/api/weather', undefined, tok.bh1);
  assert.match(r.j.credit, /Open-Meteo/);
  const mua = r.j.hints.find((h) => h.type === 'mua');
  assert.ok(mua && /máy sấy quần áo/.test(mua.tip), JSON.stringify(r.j.hints));

  // tắt
  await call('/api/admin/weather', { on: false });
  assert.deepEqual((await call('/api/weather', undefined, tok.bh1)).j, { on: false });
  console.log('weather OK');
} finally {
  srv.kill(); src.close();
}
