// Vùng phụ trách + thời tiết theo tỉnh (0.35.0)
// 63 tỉnh, thành cũ (trước khi sáp nhập năm 2025), mỗi tỉnh lấy tọa độ tỉnh lỵ cũ.
// Máy chủ thu dự báo vài lần mỗi ngày cho đúng các tỉnh đang được gán, lưu lại, rồi mọi người xem bản đã lưu:
// không gọi nguồn thời tiết mỗi lần ai đó mở app, không tốn tiền AI.
// Nguồn mặc định: MET Norway (api.met.no, Viện Khí tượng Na Uy, dữ liệu mở CC BY 4.0, dùng được cho doanh nghiệp,
// cần User-Agent có tên ứng dụng và cách liên hệ). Nguồn thay thế: Open-Meteo (miễn phí chỉ cho việc phi thương mại).
import fs from 'node:fs';
import path from 'node:path';

// [mã, tên, tỉnh lỵ, vĩ độ, kinh độ, vùng]
const RAW = [
  // Đồng bằng sông Hồng
  ['ha-noi', 'Hà Nội', 'Hoàn Kiếm', 21.028, 105.854, 'dbsh'],
  ['hai-phong', 'Hải Phòng', 'Hồng Bàng', 20.845, 106.688, 'dbsh'],
  ['vinh-phuc', 'Vĩnh Phúc', 'Vĩnh Yên', 21.309, 105.605, 'dbsh'],
  ['bac-ninh', 'Bắc Ninh', 'Bắc Ninh', 21.186, 106.076, 'dbsh'],
  ['hai-duong', 'Hải Dương', 'Hải Dương', 20.938, 106.331, 'dbsh'],
  ['hung-yen', 'Hưng Yên', 'Hưng Yên', 20.646, 106.051, 'dbsh'],
  ['thai-binh', 'Thái Bình', 'Thái Bình', 20.450, 106.342, 'dbsh'],
  ['ha-nam', 'Hà Nam', 'Phủ Lý', 20.541, 105.914, 'dbsh'],
  ['nam-dinh', 'Nam Định', 'Nam Định', 20.420, 106.168, 'dbsh'],
  ['ninh-binh', 'Ninh Bình', 'Ninh Bình', 20.251, 105.975, 'dbsh'],
  // Đông Bắc
  ['quang-ninh', 'Quảng Ninh', 'Hạ Long', 20.951, 107.080, 'db'],
  ['ha-giang', 'Hà Giang', 'Hà Giang', 22.823, 104.984, 'db'],
  ['cao-bang', 'Cao Bằng', 'Cao Bằng', 22.666, 106.258, 'db'],
  ['bac-kan', 'Bắc Kạn', 'Bắc Kạn', 22.147, 105.835, 'db'],
  ['tuyen-quang', 'Tuyên Quang', 'Tuyên Quang', 21.823, 105.214, 'db'],
  ['lang-son', 'Lạng Sơn', 'Lạng Sơn', 21.853, 106.761, 'db'],
  ['thai-nguyen', 'Thái Nguyên', 'Thái Nguyên', 21.594, 105.848, 'db'],
  ['phu-tho', 'Phú Thọ', 'Việt Trì', 21.322, 105.402, 'db'],
  ['bac-giang', 'Bắc Giang', 'Bắc Giang', 21.273, 106.194, 'db'],
  // Tây Bắc
  ['lao-cai', 'Lào Cai', 'Lào Cai', 22.486, 103.970, 'tb'],
  ['yen-bai', 'Yên Bái', 'Yên Bái', 21.722, 104.911, 'tb'],
  ['dien-bien', 'Điện Biên', 'Điện Biên Phủ', 21.386, 103.023, 'tb'],
  ['hoa-binh', 'Hòa Bình', 'Hòa Bình', 20.817, 105.338, 'tb'],
  ['lai-chau', 'Lai Châu', 'Lai Châu', 22.396, 103.458, 'tb'],
  ['son-la', 'Sơn La', 'Sơn La', 21.327, 103.914, 'tb'],
  // Bắc Trung Bộ
  ['thanh-hoa', 'Thanh Hóa', 'Thanh Hóa', 19.807, 105.776, 'btb'],
  ['nghe-an', 'Nghệ An', 'Vinh', 18.679, 105.681, 'btb'],
  ['ha-tinh', 'Hà Tĩnh', 'Hà Tĩnh', 18.343, 105.906, 'btb'],
  ['quang-binh', 'Quảng Bình', 'Đồng Hới', 17.468, 106.622, 'btb'],
  ['quang-tri', 'Quảng Trị', 'Đông Hà', 16.816, 107.100, 'btb'],
  ['thua-thien-hue', 'Thừa Thiên Huế', 'Huế', 16.464, 107.586, 'btb'],
  // Nam Trung Bộ
  ['da-nang', 'Đà Nẵng', 'Hải Châu', 16.054, 108.202, 'ntb'],
  ['quang-nam', 'Quảng Nam', 'Tam Kỳ', 15.573, 108.474, 'ntb'],
  ['quang-ngai', 'Quảng Ngãi', 'Quảng Ngãi', 15.120, 108.792, 'ntb'],
  ['binh-dinh', 'Bình Định', 'Quy Nhơn', 13.776, 109.224, 'ntb'],
  ['phu-yen', 'Phú Yên', 'Tuy Hòa', 13.096, 109.293, 'ntb'],
  ['khanh-hoa', 'Khánh Hòa', 'Nha Trang', 12.239, 109.197, 'ntb'],
  ['ninh-thuan', 'Ninh Thuận', 'Phan Rang - Tháp Chàm', 11.565, 108.988, 'ntb'],
  ['binh-thuan', 'Bình Thuận', 'Phan Thiết', 10.928, 108.102, 'ntb'],
  // Tây Nguyên
  ['kon-tum', 'Kon Tum', 'Kon Tum', 14.350, 108.000, 'tn'],
  ['gia-lai', 'Gia Lai', 'Pleiku', 13.983, 108.000, 'tn'],
  ['dak-lak', 'Đắk Lắk', 'Buôn Ma Thuột', 12.667, 108.038, 'tn'],
  ['dak-nong', 'Đắk Nông', 'Gia Nghĩa', 12.004, 107.688, 'tn'],
  ['lam-dong', 'Lâm Đồng', 'Đà Lạt', 11.940, 108.458, 'tn'],
  // Đông Nam Bộ
  ['ho-chi-minh', 'TP Hồ Chí Minh', 'Quận 1', 10.776, 106.701, 'dnb'],
  ['binh-duong', 'Bình Dương', 'Thủ Dầu Một', 10.980, 106.651, 'dnb'],
  ['binh-phuoc', 'Bình Phước', 'Đồng Xoài', 11.535, 106.883, 'dnb'],
  ['tay-ninh', 'Tây Ninh', 'Tây Ninh', 11.310, 106.098, 'dnb'],
  ['dong-nai', 'Đồng Nai', 'Biên Hòa', 10.957, 106.843, 'dnb'],
  ['ba-ria-vung-tau', 'Bà Rịa - Vũng Tàu', 'Bà Rịa', 10.496, 107.169, 'dnb'],
  // Đồng bằng sông Cửu Long
  ['long-an', 'Long An', 'Tân An', 10.535, 106.413, 'dbscl'],
  ['tien-giang', 'Tiền Giang', 'Mỹ Tho', 10.360, 106.360, 'dbscl'],
  ['ben-tre', 'Bến Tre', 'Bến Tre', 10.241, 106.376, 'dbscl'],
  ['tra-vinh', 'Trà Vinh', 'Trà Vinh', 9.935, 106.345, 'dbscl'],
  ['vinh-long', 'Vĩnh Long', 'Vĩnh Long', 10.253, 105.972, 'dbscl'],
  ['dong-thap', 'Đồng Tháp', 'Cao Lãnh', 10.460, 105.633, 'dbscl'],
  ['an-giang', 'An Giang', 'Long Xuyên', 10.386, 105.435, 'dbscl'],
  ['kien-giang', 'Kiên Giang', 'Rạch Giá', 10.012, 105.081, 'dbscl'],
  ['can-tho', 'Cần Thơ', 'Ninh Kiều', 10.034, 105.788, 'dbscl'],
  ['hau-giang', 'Hậu Giang', 'Vị Thanh', 9.784, 105.470, 'dbscl'],
  ['soc-trang', 'Sóc Trăng', 'Sóc Trăng', 9.603, 105.980, 'dbscl'],
  ['bac-lieu', 'Bạc Liêu', 'Bạc Liêu', 9.285, 105.724, 'dbscl'],
  ['ca-mau', 'Cà Mau', 'Cà Mau', 9.177, 105.150, 'dbscl'],
];
export const REGIONS = [
  ['dbsh', 'Đồng bằng sông Hồng', 'Bắc'], ['db', 'Đông Bắc', 'Bắc'], ['tb', 'Tây Bắc', 'Bắc'],
  ['btb', 'Bắc Trung Bộ', 'Trung'], ['ntb', 'Nam Trung Bộ', 'Trung'], ['tn', 'Tây Nguyên', 'Trung'],
  ['dnb', 'Đông Nam Bộ', 'Nam'], ['dbscl', 'Đồng bằng sông Cửu Long', 'Nam'],
].map(([k, name, mien]) => ({ k, name, mien }));
export const PROVINCES = RAW.map(([code, name, seat, lat, lon, region]) => ({ code, name, seat, lat, lon, region }));
export const PROVINCE = Object.fromEntries(PROVINCES.map((p) => [p.code, p]));
const ORDER = Object.fromEntries(PROVINCES.map((p, i) => [p.code, i]));
// Giữ đúng các mã có trong danh sách, bỏ trùng, xếp theo thứ tự Bắc → Nam
export const cleanCodes = (list) => [...new Set((Array.isArray(list) ? list : String(list || '').split(/[\s,;]+/)).map((x) => String(x || '').trim().toLowerCase()).filter((c) => PROVINCE[c]))].sort((a, b) => ORDER[a] - ORDER[b]);

export const SOURCES = {
  metno: { name: 'MET Norway', credit: 'Dữ liệu: Viện Khí tượng Na Uy (MET Norway), giấy phép CC BY 4.0', link: 'https://www.met.no/' },
  openmeteo: { name: 'Open-Meteo', credit: 'Dữ liệu: Open-Meteo.com, giấy phép CC BY 4.0', link: 'https://open-meteo.com/' },
};
export const DEFAULTS = {
  on: true, source: 'metno', timesPerDay: 4, contact: '',
  hints: true, hotC: 35, coldC: 15, rainMm: 5, rainDays: 3,
  tips: { nong: 'điều hòa, quạt', ret: 'máy sưởi, bình nóng lạnh', mua: 'máy sấy quần áo, máy hút ẩm' },
};
const TZ_MS = 7 * 3600000; // giờ Việt Nam, không đổi giờ theo mùa
export const vnDay = (ms) => new Date(ms + TZ_MS).toISOString().slice(0, 10);
const vnHour = (ms) => new Date(ms + TZ_MS).getUTCHours();
const r1 = (x) => (x == null || !Number.isFinite(+x) ? null : Math.round(+x * 10) / 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Loại trời gọn cho giao diện: nang, may, suong, mua, muato, dong
function kindOfMet(sym) {
  const s = String(sym || '');
  if (/thunder/.test(s)) return 'dong';
  if (/heavyrain|heavysleet/.test(s)) return 'muato';
  if (/rain|sleet|snow/.test(s)) return 'mua';
  if (/fog/.test(s)) return 'suong';
  if (/clearsky|fair/.test(s)) return 'nang';
  return 'may';
}
function kindOfWmo(c) {
  c = +c;
  if (c >= 95) return 'dong';
  if (c === 65 || c === 82 || c === 67) return 'muato';
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 86) || (c >= 71 && c <= 77)) return 'mua';
  if (c === 45 || c === 48) return 'suong';
  if (c <= 1) return 'nang';
  return 'may';
}
const RANK = { nang: 0, may: 1, suong: 2, mua: 3, muato: 4, dong: 5 };
function dayKind(d) {
  if (d.rain >= 20) return d.k.includes('dong') ? 'dong' : 'muato';
  if (d.k.includes('dong') && d.rain >= 1) return 'dong';
  if (d.rain >= 2) return 'mua';
  const day = d.kDay.length ? d.kDay : d.k;
  if (!day.length) return 'may';
  const n = day.filter((k) => k === 'nang').length;
  if (n * 2 >= day.length) return 'nang';
  if (day.filter((k) => k === 'suong').length * 2 > day.length) return 'suong';
  return day.some((k) => RANK[k] >= 3) && d.rain >= 0.5 ? 'mua' : 'may';
}

// MET Norway Locationforecast 2.0 (complete): chuỗi theo giờ ~2,5 ngày đầu, rồi 6 giờ một mốc
export function parseMet(json) {
  const ts = json?.properties?.timeseries;
  if (!Array.isArray(ts) || !ts.length) throw Error('Dữ liệu MET Norway không đúng dạng');
  const days = new Map();
  const get = (t) => { const k = vnDay(t); if (!days.has(k)) days.set(k, { d: k, temps: [], rain: 0, pop: null, k: [], kDay: [] }); return days.get(k); };
  let hourlyEnd = 0;
  for (const it of ts) { const t = Date.parse(it.time); if (it.data?.next_1_hours) hourlyEnd = Math.max(hourlyEnd, t + 3600000); }
  for (const it of ts) {
    const t = Date.parse(it.time); if (!Number.isFinite(t)) continue;
    const dd = it.data || {}, inst = dd.instant?.details || {};
    const d = get(t), h = vnHour(t);
    const per = dd.next_1_hours || (t >= hourlyEnd ? dd.next_6_hours : null);
    if (Number.isFinite(inst.air_temperature) && (dd.next_1_hours || t >= hourlyEnd)) d.temps.push(inst.air_temperature);
    if (!per) continue;
    const det = per.details || {};
    if (Number.isFinite(det.precipitation_amount)) d.rain += det.precipitation_amount;
    if (Number.isFinite(det.probability_of_precipitation)) d.pop = Math.max(d.pop ?? 0, det.probability_of_precipitation);
    if (Number.isFinite(det.air_temperature_max)) d.temps.push(det.air_temperature_max);
    if (Number.isFinite(det.air_temperature_min)) d.temps.push(det.air_temperature_min);
    const k = kindOfMet(per.summary?.symbol_code);
    d.k.push(k);
    if (dd.next_1_hours ? h >= 7 && h <= 18 : h >= 6 && h <= 13) d.kDay.push(k); // ban ngày: theo giờ 7–18h, hoặc mốc 6 giờ bắt đầu 7h / 13h
  }
  const first = ts[0], fi = first.data?.instant?.details || {};
  const now = { t: r1(fi.air_temperature), kind: kindOfMet((first.data?.next_1_hours || first.data?.next_6_hours)?.summary?.symbol_code), hum: r1(fi.relative_humidity) };
  const out = [...days.values()].filter((d) => d.temps.length).map((d) => ({ d: d.d, tmax: r1(Math.max(...d.temps)), tmin: r1(Math.min(...d.temps)), rain: r1(d.rain), pop: d.pop == null ? null : Math.round(d.pop), kind: dayKind(d) }));
  return { now, days: out.slice(0, 8), updated: json?.properties?.meta?.updated_at || null };
}
// Open-Meteo: một lần gọi cho nhiều tỉnh, trả mảng theo đúng thứ tự tọa độ (một tỉnh thì trả một đối tượng)
export function parseOpenMeteo(json) {
  const one = (j) => {
    const dl = j?.daily; if (!dl || !Array.isArray(dl.time)) throw Error('Dữ liệu Open-Meteo không đúng dạng');
    const days = dl.time.map((d, i) => ({ d, tmax: r1(dl.temperature_2m_max?.[i]), tmin: r1(dl.temperature_2m_min?.[i]), rain: r1(dl.precipitation_sum?.[i] ?? 0), pop: dl.precipitation_probability_max?.[i] ?? null, kind: kindOfWmo(dl.weather_code?.[i]) }))
      .filter((x) => x.tmax != null && x.tmin != null);
    const c = j.current || {};
    return { now: { t: r1(c.temperature_2m), kind: c.weather_code == null ? null : kindOfWmo(c.weather_code), hum: r1(c.relative_humidity_2m) }, days: days.slice(0, 8), updated: null };
  };
  return Array.isArray(json) ? json.map(one) : [one(json)];
}
export function metUrl(p, base = 'https://api.met.no') { return `${base}/weatherapi/locationforecast/2.0/complete?lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}`; }
export function openMeteoUrl(list, base = 'https://api.open-meteo.com') {
  const q = new URLSearchParams({
    latitude: list.map((p) => p.lat.toFixed(3)).join(','), longitude: list.map((p) => p.lon.toFixed(3)).join(','),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max',
    current: 'temperature_2m,weather_code,relative_humidity_2m', timezone: 'Asia/Bangkok', forecast_days: '7',
  });
  return `${base}/v1/forecast?${q}`;
}

// Gợi ý bán hàng theo thời tiết: chỉ dựa vào dự báo 5 ngày tới, không dựa vào tồn hay số bán.
// Theo cách Trung tâm Dự báo KTTV quốc gia gọi: nắng nóng khi cao nhất từ 35°C; rét đậm khi nhiệt độ trung bình ngày từ 15°C trở xuống.
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
export const dayLabel = (d, today) => {
  if (d === today) return 'hôm nay';
  const t = Date.parse(d + 'T00:00:00Z');
  if (vnDay(Date.parse(today + 'T00:00:00Z') - TZ_MS + 86400000) === d) return 'mai';
  return `${WD[new Date(t).getUTCDay()]} ${d.slice(8, 10)}/${d.slice(5, 7)}`;
};
export function provinceHint(entry, cfg, today) {
  const days = (entry?.days || []).filter((d) => d.d >= today).slice(0, 5);
  if (days.length < 2) return [];
  const out = [];
  const hot = days.filter((d) => d.tmax >= cfg.hotC), cold = days.filter((d) => (d.tmax + d.tmin) / 2 <= cfg.coldC), wet = days.filter((d) => d.rain >= cfg.rainMm);
  if (hot.length >= 2) out.push({ type: 'nong', n: hot.length, peak: Math.max(...hot.map((d) => d.tmax)), from: hot[0].d });
  if (cold.length >= 2) out.push({ type: 'ret', n: cold.length, peak: Math.min(...cold.map((d) => d.tmin)), from: cold[0].d });
  if (wet.length >= cfg.rainDays) out.push({ type: 'mua', n: wet.length, peak: Math.max(...wet.map((d) => d.rain)), from: wet[0].d });
  return out;
}
// Gộp gợi ý của nhiều tỉnh thành tối đa ba câu (nóng / rét / mưa)
export function salesHints(entries, cfg, today) {
  const by = { nong: [], ret: [], mua: [] };
  for (const e of entries) for (const h of provinceHint(e, cfg, today)) by[h.type].push({ ...h, code: e.code, name: PROVINCE[e.code]?.name || e.code });
  const names = (l) => (l.length > 3 ? `${l.slice(0, 3).map((x) => x.name).join(', ')} và ${l.length - 3} tỉnh khác` : l.map((x) => x.name).join(', '));
  const when = (l) => { const ds = [...new Set(l.map((x) => x.from))]; return ds.length === 1 ? `từ ${dayLabel(ds[0], today)}` : 'trong 5 ngày tới'; };
  const out = [];
  if (by.nong.length) { const l = by.nong, mx = Math.max(...l.map((x) => x.peak)); out.push({ type: 'nong', codes: l.map((x) => x.code), text: `Nắng nóng ở ${names(l)} ${when(l)}, cao nhất ${Math.round(mx)}°C`, tip: cfg.tips.nong ? `Hợp để gọi đại lý chào ${cfg.tips.nong}.` : '' }); }
  if (by.ret.length) { const l = by.ret, mn = Math.min(...l.map((x) => x.peak)); out.push({ type: 'ret', codes: l.map((x) => x.code), text: `Rét đậm ở ${names(l)} ${when(l)}, thấp nhất ${Math.round(mn)}°C`, tip: cfg.tips.ret ? `Hợp để gọi đại lý chào ${cfg.tips.ret}.` : '' }); }
  if (by.mua.length) { const l = by.mua, n = Math.max(...l.map((x) => x.n)); out.push({ type: 'mua', codes: l.map((x) => x.code), text: `Mưa nhiều ngày ở ${names(l)}, đến ${n} trong 5 ngày tới`, tip: cfg.tips.mua ? `Hợp để gọi đại lý chào ${cfg.tips.mua}.` : '' }); }
  return out;
}

export class Weather {
  constructor(dir) {
    this.dir = dir; fs.mkdirSync(dir, { recursive: true });
    this.cfgFile = path.join(dir, 'config.json'); this.dataFile = path.join(dir, 'latest.json'); this.histFile = path.join(dir, 'history.jsonl');
    this.running = null;
  }
  read(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }
  write(f, o) { fs.writeFileSync(f + '.tmp', JSON.stringify(o), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); }
  config() { const c = this.read(this.cfgFile, {}); return { ...DEFAULTS, ...c, tips: { ...DEFAULTS.tips, ...(c.tips || {}) } }; }
  saveConfig(p) {
    const c = { ...this.read(this.cfgFile, {}) };
    const num = (v, lo, hi, d) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
    if ('on' in p) c.on = !!p.on;
    if ('hints' in p) c.hints = !!p.hints;
    if ('source' in p) { if (!SOURCES[p.source]) throw Object.assign(Error('Nguồn thời tiết không đúng'), { code: 400 }); c.source = p.source; }
    if ('timesPerDay' in p) c.timesPerDay = Math.round(num(p.timesPerDay, 1, 8, 4));
    if ('contact' in p) { const v = String(p.contact || '').trim().slice(0, 120); if (v && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v)) throw Object.assign(Error('Email liên hệ không đúng'), { code: 400 }); c.contact = v; }
    if ('hotC' in p) c.hotC = num(p.hotC, 25, 45, 35);
    if ('coldC' in p) c.coldC = num(p.coldC, 0, 25, 15);
    if ('rainMm' in p) c.rainMm = num(p.rainMm, 0.5, 100, 5);
    if ('rainDays' in p) c.rainDays = Math.round(num(p.rainDays, 2, 5, 3));
    if (p.tips && typeof p.tips === 'object') { c.tips = { ...(c.tips || {}) }; for (const k of ['nong', 'ret', 'mua']) if (k in p.tips) c.tips[k] = String(p.tips[k] || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 120); }
    this.write(this.cfgFile, c); return this.config();
  }
  data() { return this.read(this.dataFile, { at: 0, items: {} }); }
  // Số giờ giữa hai lượt thu: MET Norway yêu cầu không hỏi lại cùng một điểm ngoài Bắc Âu dày hơn 3 giờ một lần
  gapMs(c = this.config()) { return Math.max(3, 24 / c.timesPerDay) * 3600000; }
  // Tỉnh nào cần thu: chưa có, hoặc đã đến lượt. Tỉnh vừa lỗi thì 30 phút sau mới thử lại.
  due(codes, now = Date.now(), c = this.config()) {
    const d = this.data(), gap = this.gapMs(c);
    return cleanCodes(codes).filter((k) => { const e = d.items[k]; if (!e) return true; if (e.src !== c.source && e.ok) return true; const last = Math.max(e.at || 0, e.triedAt || 0); return now - last >= (e.ok === false && !e.days ? 1800000 : gap); });
  }
  history(n = 10) { try { return fs.readFileSync(this.histFile, 'utf8').split('\n').filter(Boolean).slice(-n).map((l) => JSON.parse(l)).reverse(); } catch { return []; } }
  // fetchJson(url, {userAgent}) → JSON (ném lỗi nếu hỏng)
  async run({ codes, fetchJson, userAgent, by = 'tự động', now = () => Date.now(), wait = sleep, log = () => {}, base }) {
    if (this.running) return this.running;
    this.running = this._run({ codes, fetchJson, userAgent, by, now, wait, log, base }).finally(() => { this.running = null; });
    return this.running;
  }
  async _run({ codes, fetchJson, userAgent, by, now, wait, log, base }) {
    const c = this.config(), t0 = now(), list = cleanCodes(codes).map((k) => PROVINCE[k]);
    const res = []; // [code, parsed | Error]
    if (!list.length) return { at: t0, n: 0, ok: 0 };
    if (c.source === 'openmeteo') {
      for (let i = 0; i < list.length; i += 50) {
        const part = list.slice(i, i + 50);
        try { const arr = parseOpenMeteo(await fetchJson(openMeteoUrl(part, base), { userAgent })); part.forEach((p, j) => res.push([p.code, arr[j] || Error('Thiếu dữ liệu tỉnh này')])); }
        catch (e) { part.forEach((p) => res.push([p.code, e])); }
      }
    } else {
      for (let i = 0; i < list.length; i++) {
        if (i) await wait(800); // từng tỉnh một, nghỉ giữa các lượt
        const p = list[i];
        try { res.push([p.code, parseMet(await fetchJson(metUrl(p, base), { userAgent }))]); } catch (e) { res.push([p.code, e]); }
      }
    }
    const d = this.data(), at = now();
    let ok = 0; const errs = [];
    for (const [code, r] of res) {
      const old = d.items[code];
      if (r instanceof Error) { errs.push(`${PROVINCE[code].name}: ${r.message}`); d.items[code] = { ...(old || { code }), code, ok: false, error: String(r.message).slice(0, 200), triedAt: at }; continue; }
      ok++; d.items[code] = { code, ok: true, at, src: c.source, now: r.now, days: r.days, updated: r.updated };
    }
    d.at = at; this.write(this.dataFile, d);
    const rec = { at, ms: at - t0, by, src: c.source, n: res.length, ok, errors: errs.slice(0, 10) };
    fs.appendFileSync(this.histFile, JSON.stringify(rec) + '\n');
    if (errs.length) log(`thời tiết: ${errs.length}/${res.length} tỉnh lỗi, ví dụ ${errs[0]}`);
    return rec;
  }
  // Bỏ dữ liệu các tỉnh không còn ai được gán (giữ tệp gọn)
  prune(keep) {
    const d = this.data(), k = new Set(cleanCodes(keep)); let ch = false;
    for (const c of Object.keys(d.items)) if (!k.has(c)) { delete d.items[c]; ch = true; }
    if (ch) this.write(this.dataFile, d);
  }
}
// Bản cho một người xem: chỉ các tỉnh của người đó, ngày từ hôm nay
export function viewFor(codes, w, cfg, now = Date.now()) {
  const today = vnDay(now), d = w.data();
  const list = cleanCodes(codes).map((code) => {
    const p = PROVINCE[code], e = d.items[code];
    const days = (e?.days || []).filter((x) => x.d >= today).slice(0, 7);
    return { code, name: p.name, seat: p.seat, region: p.region, at: e?.at || null, stale: !e?.at || now - e.at > 26 * 3600000, now: e?.at && now - e.at < 6 * 3600000 ? e.now : null, days };
  });
  const have = list.filter((x) => x.days.length);
  return {
    today, list, at: have.length ? Math.max(...have.map((x) => x.at)) : null,
    hints: cfg.hints ? salesHints(have.map((x) => ({ code: x.code, days: x.days })), cfg, today) : [],
    credit: SOURCES[cfg.source]?.credit || '', creditLink: SOURCES[cfg.source]?.link || '',
  };
}
