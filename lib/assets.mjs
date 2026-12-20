// Sổ tài sản công ty: danh mục thiết bị, cấp phát / thu hồi kèm biên bản, nhập từ Excel.
// Lưu một file JSON (vài trăm thiết bị là nhẹ), ghi kiểu thay-thế-nguyên-file để không hỏng khi mất điện.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const TYPES = { LT: 'Laptop', PC: 'Máy tính bàn', MH: 'Màn hình', MI: 'Máy in', DT: 'Điện thoại', MB: 'Máy tính bảng', TB: 'Thiết bị mạng', SI: 'Sim số', KH: 'Khác' };
export const STATUS = { trong_kho: 'Chưa giao', cho_xac_nhan: 'Chờ xác nhận', dang_dung: 'Đang dùng', dang_sua: 'Đang sửa', hong: 'Hỏng', mat: 'Thất lạc', thanh_ly: 'Đã thanh lý' };
// Trường người dùng nhập (theo thứ tự cột của file mẫu Excel)
export const FIELDS = [
  ['type', 'Loại'], ['name', 'Tên thiết bị'], ['brand', 'Hãng'], ['model', 'Model'], ['serial', 'Số serial'], ['spec', 'Cấu hình'],
  ['buyDate', 'Ngày mua'], ['price', 'Giá mua (đ)'], ['supplier', 'Nhà cung cấp'], ['invoiceNo', 'Số hóa đơn'], ['warrantyUntil', 'Bảo hành đến'],
  ['location', 'Vị trí'], ['dept', 'Bộ phận'], ['holder', 'Người giữ (tên đăng nhập)'], ['status', 'Tình trạng'], ['note', 'Ghi chú'],
  ['imei', 'IMEI'], ['sim', 'Số SIM'],
  ['phoneNo', 'Số thuê bao'], ['carrier', 'Nhà mạng'], ['plan', 'Gói cước'], ['simOwner', 'Đứng tên thuê bao'],
  ['id', 'Mã tài sản (để trống = tự cấp)'],
];
const LABEL = Object.fromEntries(FIELDS);
// Sim số: nhà mạng viết thống nhất, số thuê bao chỉ giữ chữ số (đầu 0)
export const CARRIERS = ['Viettel', 'Vinaphone', 'MobiFone', 'Vietnamobile', 'Gmobile', 'iTel', 'Wintel', 'Local', 'Reddi'];
export function carrierName(v) {
  const t = String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!t) return '';
  const hit = CARRIERS.find((c) => t === c.toLowerCase() || (t.length >= 4 && c.toLowerCase().startsWith(t)));
  if (hit) return hit;
  if (/^(vina|vnp|vinafone)/.test(t)) return 'Vinaphone';
  if (/^(mobi|mobiphone)/.test(t)) return 'MobiFone';
  if (/^(viettel|vtel)/.test(t)) return 'Viettel';
  return null;
}
// '0869 587 793', '+84 869587793', '84869587793' → '0869587793'. '' nếu trống, null nếu không phải số điện thoại
export function phoneNumber(v) {
  const raw = String(v ?? '').trim();
  if (!raw) return '';
  let d = raw.replace(/[\s.\-()]/g, '');
  if (!/^\+?\d+$/.test(d)) return null;
  d = d.replace(/^\+/, '');
  if (/^84\d{9}$/.test(d)) d = '0' + d.slice(2);
  else if (/^[1-9]\d{8}$/.test(d)) d = '0' + d;
  return /^0\d{9,10}$/.test(d) ? d : null;
}
export const showPhone = (p) => (/^0\d{9}$/.test(p || '') ? `${p.slice(0, 4)} ${p.slice(4, 7)} ${p.slice(7)}` : p || '');
// Tình trạng khi kiểm kê (nhân viên tự đánh giá)
export const COND = { tot: 'Tốt, dùng bình thường', loi: 'Dùng được, có lỗi nhỏ', hong: 'Hỏng, không dùng được' };
const PHOTO_RE = /^KK-\d{4}-\d{4}-[a-f0-9]{8}\.(jpg|png|webp)$/;
export const MONEY_FIELDS = ['price', 'invoiceNo', 'supplier'];
// Lời cam kết người nhận phải đọc và đồng ý trước khi xác nhận đã nhận máy. Quản trị sửa được trong mục Tài sản.
export const DEFAULT_PLEDGE = `CAM KẾT TRÁCH NHIỆM KHI NHẬN THIẾT BỊ
Tôi đã nhận đủ các thiết bị ghi trong biên bản, đúng tình trạng đã ghi, và cam kết:
1. Giữ gìn thiết bị cẩn thận, không tự ý tháo, sửa, thay linh kiện.
2. Chỉ dùng thiết bị cho công việc của công ty, không cho người ngoài mượn, không cầm cố, bán hay đổi.
3. Báo ngay cho người quản lý tài sản khi thiết bị hỏng, mất hoặc có dấu hiệu bất thường.
4. Không tự giao thiết bị cho người khác. Muốn chuyển thì gửi yêu cầu để quản trị duyệt.
5. Bàn giao lại đầy đủ, kèm phụ kiện, khi nghỉ việc, chuyển công việc hoặc khi công ty yêu cầu.
6. Nếu thiết bị hỏng hoặc mất do lỗi của tôi, tôi chịu trách nhiệm theo quy định của công ty.`;
const cleanText = (s, n) => String(s ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[\t ]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);

const loose = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const clean = (s, n = 200) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function typeCode(v) {
  const t = loose(v);
  if (!t) return '';
  if (TYPES[t.toUpperCase()]) return t.toUpperCase();
  if (/laptop|notebook|macbook|xach tay/.test(t)) return 'LT';
  if (/may in|printer|photo|scan/.test(t)) return 'MI';
  if (/man hinh|monitor/.test(t)) return 'MH';
  if (/ipad|tablet|may tinh bang/.test(t)) return 'MB';
  if (/^(sim|esim)\b|sim so|sim card|simcard|thue bao|^so dien thoai|^sdt$/.test(t)) return 'SI';
  if (/dien thoai|phone|iphone|smartphone|^dt$/.test(t)) return 'DT';
  if (/may tinh ban|pc|case|desktop|may tinh|^mt$|cay/.test(t)) return 'PC';
  if (/router|switch|wifi|modem|mang|camera|dau ghi/.test(t)) return 'TB';
  return 'KH';
}
export function statusCode(v) {
  const t = loose(v);
  if (!t) return '';
  if (STATUS[t.replace(/ /g, '_')]) return t.replace(/ /g, '_');
  if (/thanh ly|ban thanh ly|huy/.test(t)) return 'thanh_ly';
  if (/mat|that lac/.test(t)) return 'mat';
  if (/dang sua|bao hanh|gui sua/.test(t)) return 'dang_sua';
  if (/hong|loi|chet/.test(t)) return 'hong';
  if (/dang dung|su dung|tot|binh thuong/.test(t)) return 'dang_dung';
  if (/chua giao|trong kho|du phong|chua dung|moi/.test(t)) return 'trong_kho';
  return null;
}
// Ngày: dd/mm/yyyy, d-m-yy, yyyy-mm-dd, hoặc số ngày của Excel → yyyy-mm-dd ('' nếu trống, null nếu sai)
export function parseDay(v) {
  if (v === null || v === undefined || String(v).trim() === '') return '';
  if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(String(v).trim())) {
    const n = Math.floor(+v); if (n < 20000 || n > 80000) return null;
    return new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  let y, mo, d;
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s))) [d, mo, y] = [+m[1], +m[2], +m[3] < 100 ? 2000 + +m[3] : +m[3]];
  else if ((m = /^(\d{1,2})[/.-](\d{4})$/.exec(s))) [d, mo, y] = [1, +m[1], +m[2]];
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || y < 1990 || y > 2100) return null;
  return dt.toISOString().slice(0, 10);
}
export function parseMoney(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  if (typeof v === 'number') return Math.round(v);
  let s = String(v).toLowerCase().replace(/\s|đ|vnd|vnđ/g, '');
  let mult = 1;
  if (/(tr|trieu)$/.test(s)) { mult = 1e6; s = s.replace(/(tr|trieu)$/, '').replace(',', '.'); }
  else s = s.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
  const n = +s;
  return isFinite(n) && n >= 0 ? Math.round(n * mult) : NaN;
}
export const viDay = (d) => (d ? d.split('-').reverse().join('/') : '');

export class Assets {
  constructor(dir) {
    this.file = path.join(dir, 'assets.json');
    fs.mkdirSync(dir, { recursive: true });
  }
  load() {
    const empty = () => ({ seq: {}, bbSeq: {}, ycSeq: {}, items: [], handovers: [], requests: [], pledge: null, pledgeOld: [], kkRounds: [], kkSeq: {}, kkRoundSeq: {}, counts: [] });
    try { const d = JSON.parse(fs.readFileSync(this.file, 'utf8')); return { ...empty(), ...d }; } catch { return empty(); }
  }
  save(d) {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(d), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
  all() { return this.load().items; }
  // Đổi tên bộ phận trên các máy (lịch sử và biên bản cũ giữ nguyên tên lúc lập)
  renameDept(same, to) { const d = this.load(); let n = 0; for (const x of d.items) if (x.dept && same(x.dept)) { x.dept = to; n++; } if (n) this.save(d); return n; }
  get(id) { const k = String(id || '').trim().toUpperCase(); return this.load().items.find((x) => x.id === k) || null; }
  heldBy(u) { return this.load().items.filter((x) => x.holder === u && x.status !== 'thanh_ly'); }
  handovers() { return this.load().handovers; }
  handover(id) { return this.load().handovers.find((h) => h.id === id) || null; }
  requests() { return this.load().requests; }

  // Lời cam kết đang dùng {v, text, at, by}. v tăng mỗi lần sửa; biên bản lưu đúng bản người nhận đã đồng ý.
  pledge(d = this.load()) { return d.pledge || { v: 1, text: DEFAULT_PLEDGE, at: null, by: null }; }
  setPledge(text, by, at = Date.now()) {
    const t = cleanText(text, 4000);
    if (t.length < 20) throw Error('Lời cam kết quá ngắn');
    const d = this.load();
    const cur = this.pledge(d);
    if (t === cur.text) return cur;
    d.pledgeOld.push(cur);
    d.pledge = { v: cur.v + 1, text: t, at, by };
    this.save(d);
    return d.pledge;
  }

  // Chuẩn hóa dữ liệu nhập (một máy). Trả {fields, errors}
  normalize(input, { partial = false } = {}) {
    const f = {}, errors = [];
    const has = (k) => input[k] !== undefined;
    if (has('type') || !partial) { f.type = typeCode(input.type); if (!f.type) errors.push('Thiếu loại thiết bị'); }
    if (has('name') || !partial) { f.name = clean(input.name, 120); if (!f.name) errors.push('Thiếu tên thiết bị'); }
    for (const k of ['brand', 'model', 'serial', 'location', 'dept', 'supplier', 'invoiceNo', 'imei', 'sim']) if (has(k)) f[k] = clean(input[k], 80);
    for (const k of ['spec', 'note']) if (has(k)) f[k] = clean(input[k], 500);
    for (const k of ['plan', 'simOwner']) if (has(k)) f[k] = clean(input[k], 120);
    if (has('phoneNo')) { const ph = phoneNumber(input.phoneNo); if (ph === null) errors.push(`Số thuê bao không đúng: "${clean(input.phoneNo, 20)}" (vd 0869587793)`); else f.phoneNo = ph; }
    if (has('carrier')) { const c = carrierName(input.carrier); f.carrier = c === null ? clean(input.carrier, 40) : c; }
    for (const k of ['buyDate', 'warrantyUntil']) if (has(k)) { const d = parseDay(input[k]); if (d === null) errors.push(`${LABEL[k]} không đúng dạng ngày (dd/mm/yyyy): "${clean(input[k], 20)}"`); else f[k] = d; }
    if (has('price')) { const p = parseMoney(input.price); if (Number.isNaN(p)) errors.push(`Giá mua không phải số: "${clean(input.price, 20)}"`); else f.price = p; }
    if (has('status') && String(input.status ?? '').trim()) { const s = statusCode(input.status); if (s === 'cho_xac_nhan') errors.push('"Chờ xác nhận" do biên bản tự đặt, không chọn tay'); else if (!s) errors.push(`Tình trạng không rõ: "${clean(input.status, 30)}" (dùng: ${Object.entries(STATUS).filter(([k]) => k !== 'cho_xac_nhan').map(([, v]) => v).join(', ')})`); else f.status = s; }
    return { fields: f, errors };
  }

  nextId(d, type) {
    for (;;) {
      d.seq[type] = (d.seq[type] || 0) + 1;
      const id = `VT-${type}-${String(d.seq[type]).padStart(4, '0')}`;
      if (!d.items.some((x) => x.id === id)) return id;
    }
  }
  static validId(id) { return /^[A-Z0-9][A-Z0-9-]{2,23}$/.test(id); }
  // Một số thuê bao chỉ ghi ở một tài sản còn dùng (không tính máy đã thanh lý)
  static phoneClash(list, ph, exceptId = null) { return ph ? list.find((x) => x.phoneNo === ph && x.id !== exceptId && x.status !== 'thanh_ly') || null : null; }

  // Thêm máy mới. holder (tên đăng nhập) nếu có thì ghi nhận đang giữ, không lập biên bản.
  create(input, by, at = Date.now()) {
    const { fields, errors } = this.normalize(input);
    if (errors.length) throw Error(errors.join('; '));
    const d = this.load();
    let id = String(input.id || '').trim().toUpperCase();
    if (id) {
      if (!Assets.validId(id)) throw Error(`Mã tài sản "${id}" chỉ gồm chữ không dấu, số, gạch ngang (3–24 ký tự)`);
      if (d.items.some((x) => x.id === id)) throw Error(`Mã ${id} đã có`);
    } else id = this.nextId(d, fields.type);
    const clash = Assets.phoneClash(d.items, fields.phoneNo);
    if (clash) throw Error(`Số thuê bao ${fields.phoneNo} đã ghi ở ${clash.id}`);
    const holder = clean(input.holder, 30).toLowerCase() || null;
    if (holder && ['trong_kho', 'thanh_ly'].includes(fields.status)) throw Error(`Máy đang do ${holder} giữ thì không thể là "${STATUS[fields.status]}"`);
    const item = { id, ...fields, status: fields.status || (holder ? 'dang_dung' : 'trong_kho'), holder, holderSince: holder ? at : null, created: at, updated: at, history: [{ at, by, act: 'tao', text: `Thêm vào danh mục${holder ? `, đang do ${holder} giữ` : ''}` }] };
    d.items.push(item);
    this.save(d);
    return item;
  }
  update(id, input, by, at = Date.now()) {
    const d = this.load();
    const x = d.items.find((y) => y.id === String(id).toUpperCase());
    if (!x) throw Error('Không thấy tài sản ' + id);
    const { fields, errors } = this.normalize(input, { partial: true });
    if (errors.length) throw Error(errors.join('; '));
    if (x.pending && fields.status && fields.status !== x.status) throw Error(`Máy đang chờ xác nhận biên bản ${x.pending} — chưa đổi tình trạng được`);
    if (x.holder && ['trong_kho', 'thanh_ly'].includes(fields.status)) throw Error(`Máy đang do ${x.holder} giữ — thu hồi trước`);
    const clash = Assets.phoneClash(d.items, fields.phoneNo, x.id);
    if (clash) throw Error(`Số thuê bao ${fields.phoneNo} đã ghi ở ${clash.id}`);
    const ch = [];
    const show = (k, v) => (k === 'phoneNo' ? showPhone(v) : k === 'type' ? TYPES[v] : k === 'status' ? STATUS[v] : ['buyDate', 'warrantyUntil'].includes(k) ? viDay(v) : k === 'price' ? (v === null || v === undefined || v === '' ? '' : (+v).toLocaleString('vi-VN') + 'đ') : v) || '(trống)';
    for (const [k, v] of Object.entries(fields)) if ((x[k] ?? '') !== (v ?? '')) { ch.push(`${LABEL[k].replace(/ \(.*\)$/, '')}: ${show(k, x[k])} → ${show(k, v)}`); x[k] = v; }
    if (!ch.length) return x;
    x.updated = at;
    x.history.push({ at, by, act: 'sua', text: 'Sửa ' + ch.join('; ') });
    this.save(d);
    return x;
  }

  // Cấp phát (giao) hoặc thu hồi nhiều máy một lần → một biên bản, CHỜ người nhận/trả xác nhận trên tài khoản của họ.
  // Quản trị lập = bên công ty đã xác nhận. Nhân viên bấm xác nhận thì mới tính là đã nhận (bắt đầu chịu trách nhiệm) / đã trả.
  // {kind:'giao'|'thu', ids, user:{u,name,dept}, by:{u,name,dept}, day:'yyyy-mm-dd', condition, after (trạng thái sau thu hồi), note}
  // Bàn giao (giao) thêm được:
  //   newItems: [{type,name,brand,model,serial,imei,phoneNo,carrier,plan,simOwner,spec,note,kem}] — tài sản chưa có trong sổ, thêm vào sổ và đưa luôn vào biên bản
  //   notes: {mã: 'kèm sạc, ốp lưng'} — ghi riêng từng tài sản trên biên bản
  //   máy đã ghi người nhận đang giữ mà chưa có biên bản giao nào (vd nhập Excel có cột Người giữ) → lập biên bản để họ xác nhận và đồng ý cam kết
  handoverDo({ kind, ids, user, by, day, condition = '', after = 'trong_kho', note = '', newItems = [], notes = {} }, at = Date.now()) {
    if (!['giao', 'thu'].includes(kind)) throw Error('Loại biên bản không đúng');
    const list = [...new Set((ids || []).map((s) => String(s).toUpperCase()))];
    const adds = kind === 'giao' && Array.isArray(newItems) ? newItems.filter((x) => x && Object.entries(x).some(([k, v]) => k !== 'type' && String(v ?? '').trim())) : [];
    if (!list.length && !adds.length) throw Error('Chưa chọn máy nào');
    if (adds.length > 20) throw Error('Tối đa 20 tài sản mới mỗi biên bản');
    if (list.length + adds.length > 50) throw Error('Tối đa 50 máy mỗi biên bản');
    if (!user?.u) throw Error(kind === 'giao' ? 'Chưa chọn người nhận' : 'Không rõ người trả máy');
    if (kind === 'thu' && (!STATUS[after] || ['dang_dung', 'cho_xac_nhan'].includes(after))) throw Error('Trạng thái sau thu hồi không đúng');
    const d = this.load();
    const items = list.map((id) => d.items.find((x) => x.id === id) || Error(`Không thấy máy ${id}`));
    const bad = items.find((x) => x instanceof Error); if (bad) throw bad;
    const nm = user.name || user.u;
    for (const x of items) {
      if (x.pending) throw Error(`${x.id} đang chờ xác nhận biên bản ${x.pending} — chờ xác nhận xong hoặc hủy biên bản đó trước`);
      if (kind === 'giao') {
        if (x.status === 'thanh_ly') throw Error(`${x.id} đã thanh lý`);
        if (x.holder && x.holder !== user.u) throw Error(`${x.id} đang do ${x.holder} giữ — thu hồi trước rồi mới giao người khác`);
        if (x.holder === user.u) { const bb = this.#givenBy(d, x); if (bb) throw Error(`${x.id} đã giao cho ${nm} theo biên bản ${bb}`); }
      } else if (x.holder !== user.u) throw Error(`${x.id} không do ${nm} giữ`);
    }
    // Tài sản mới: kiểm tra hết rồi mới thêm, để một dòng sai thì không thêm dòng nào
    const NEW_KEYS = ['type', 'name', 'brand', 'model', 'serial', 'imei', 'sim', 'phoneNo', 'carrier', 'plan', 'simOwner', 'spec', 'note'];
    const made = adds.map((inp, i) => {
      const pick = {}; for (const k of NEW_KEYS) if (inp[k] !== undefined && String(inp[k]).trim() !== '') pick[k] = inp[k];
      if (typeCode(pick.type) === 'SI' && !pick.name) pick.name = ['Sim', carrierName(pick.carrier) || clean(pick.carrier, 40), showPhone(phoneNumber(pick.phoneNo) || '')].filter(Boolean).join(' ');
      const { fields, errors } = this.normalize(pick);
      if (errors.length) throw Error(`Tài sản mới thứ ${i + 1}: ${errors.join('; ')}`);
      return { fields, kem: clean(inp.kem, 200) };
    });
    for (const [i, m] of made.entries()) {
      const clash = Assets.phoneClash(d.items, m.fields.phoneNo) || (m.fields.phoneNo && made.slice(0, i).find((y) => y.fields.phoneNo === m.fields.phoneNo) ? { id: 'một dòng mới khác' } : null);
      if (clash) throw Error(`Tài sản mới thứ ${i + 1}: số thuê bao ${m.fields.phoneNo} đã ghi ở ${clash.id}`);
    }
    const kem = {};
    for (const [k, v] of Object.entries(notes && typeof notes === 'object' ? notes : {})) { const t = clean(v, 200); if (t) kem[String(k).toUpperCase()] = t; }
    for (const m of made) {
      const id = this.nextId(d, m.fields.type);
      const x = { id, ...m.fields, status: 'trong_kho', holder: null, holderSince: null, created: at, updated: at, history: [{ at, by: by.u, act: 'tao', text: 'Thêm vào danh mục lúc lập biên bản bàn giao' }] };
      d.items.push(x); items.push(x);
      if (m.kem) kem[id] = m.kem;
    }
    const rec = this.#newRec(d, { kind, items, user, by, day, condition, note, after, kem }, at);
    const no = rec.id;
    for (const x of items) {
      // Giao: máy nằm ở chỗ người nhận nhưng "Chờ xác nhận". Thu: máy vẫn tính ở chỗ người trả cho tới khi họ xác nhận.
      const had = kind === 'giao' && x.holder === user.u;
      if (kind === 'giao') { x.holder = user.u; if (!had) x.holderSince = null; x.status = 'cho_xac_nhan'; if (user.dept && (!had || !x.dept)) x.dept = clean(user.dept, 80); }
      x.pending = no;
      x.updated = at;
      x.history.push({ at, by: by.u, act: kind, bb: no, text: kind === 'giao' ? (had ? `Lập biên bản ${no} cho máy ${nm} đang giữ (trước đây chưa có biên bản) — chờ ${nm} xác nhận và đồng ý cam kết` : `Lập biên bản ${no} cấp phát cho ${nm}${user.dept ? ' (' + user.dept + ')' : ''} — chờ người nhận xác nhận`) : `Lập biên bản ${no} thu hồi từ ${nm}${rec.condition ? '; tình trạng: ' + rec.condition : ''} — chờ người trả xác nhận` });
    }
    d.handovers.push(rec);
    this.save(d);
    return rec;
  }
  // Biên bản giao (đã xác nhận) gần nhất cho người đang giữ máy, nếu có
  #givenBy(d, x) {
    for (let i = d.handovers.length - 1; i >= 0; i--) {
      const h = d.handovers[i];
      if (!h.items.some((y) => y.id === x.id)) continue;
      if ((h.state || 'da_xac_nhan') !== 'da_xac_nhan') continue;
      return h.kind === 'giao' && h.user.u === x.holder ? h.id : null;
    }
    return null;
  }

  #newRec(d, { kind, items, user, by, day, condition = '', note = '', after = 'trong_kho', kem = {} }, at) {
    const day2 = /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? day : new Date(at + 7 * 3600000).toISOString().slice(0, 10);
    const year = day2.slice(0, 4);
    d.bbSeq[year] = (d.bbSeq[year] || 0) + 1;
    const no = `${kind === 'giao' ? 'BG' : 'TH'}-${year}-${String(d.bbSeq[year]).padStart(4, '0')}`;
    return {
      id: no, kind, day: day2, at, state: 'cho_xac_nhan', condition: clean(condition, 200), note: clean(note, 500), after: kind === 'thu' ? after : undefined,
      user: { u: user.u, name: clean(user.name, 60), dept: clean(user.dept, 60) }, by: { u: by.u, name: clean(by.name, 60), dept: clean(by.dept, 60) },
      items: items.map((x) => ({ id: x.id, name: x.name, type: x.type, brand: x.brand || '', model: x.model || '', serial: x.serial || '', imei: x.imei || '', spec: x.spec || '',
        ...(x.phoneNo ? { phoneNo: x.phoneNo } : {}), ...(x.carrier ? { carrier: x.carrier } : {}), ...(x.plan ? { plan: x.plan } : {}), ...(kem[x.id] ? { kem: kem[x.id] } : {}),
        prev: { status: x.status, dept: x.dept || '', ...(x.holder ? { holder: x.holder, since: x.holderSince || null } : {}) } })),
    };
  }

  // Chuyển máy A → B một lần bấm. Ghi thành hai biên bản đi cặp: thu hồi từ A (về kho) và bàn giao cho B.
  // Hai bên xác nhận theo thứ tự nào cũng được; đủ cả hai thì mới có hiệu lực. Chưa đủ thì máy vẫn tính ở chỗ A.
  // Một bên báo "Không đúng" (hoặc quản trị hủy) → cả cặp mất hiệu lực, máy ở nguyên chỗ A, quản trị được báo.
  transferDo({ ids, from, to, by, day, condition = '', note = '', reqId = null }, at = Date.now()) {
    const list = [...new Set((ids || []).map((s) => String(s).toUpperCase()))];
    if (!list.length) throw Error('Chưa chọn máy nào');
    if (list.length > 50) throw Error('Tối đa 50 máy mỗi lần chuyển');
    if (!from?.u) throw Error('Không rõ người đang giữ máy');
    if (!to?.u) throw Error('Chưa chọn người nhận');
    if (to.u === from.u) throw Error(`Máy đang ở chỗ ${from.name || from.u} rồi`);
    const d = this.load();
    const items = list.map((id) => d.items.find((x) => x.id === id) || Error(`Không thấy máy ${id}`));
    const bad = items.find((x) => x instanceof Error); if (bad) throw bad;
    for (const x of items) {
      if (x.pending) throw Error(`${x.id} đang chờ xác nhận biên bản ${x.pending} — chờ xác nhận xong hoặc hủy biên bản đó trước`);
      if (x.status === 'thanh_ly') throw Error(`${x.id} đã thanh lý`);
      if (x.holder !== from.u) throw Error(`${x.id} không do ${from.name || from.u} giữ`);
    }
    const tr = { from: { u: from.u, name: clean(from.name, 60) }, to: { u: to.u, name: clean(to.name, 60) }, ...(reqId ? { req: reqId } : {}) };
    const th = this.#newRec(d, { kind: 'thu', items, user: from, by, day, condition, note, after: 'trong_kho' }, at);
    const bg = this.#newRec(d, { kind: 'giao', items, user: to, by, day, condition, note }, at);
    th.link = bg.id; bg.link = th.id; th.transfer = tr; bg.transfer = tr;
    for (const x of items) {
      x.pending = th.id; x.pendingTo = { u: to.u, name: tr.to.name, bb: bg.id };
      x.updated = at;
      x.history.push({ at, by: by.u, act: 'chuyen', bb: th.id, text: `Lập chuyển máy từ ${tr.from.name || from.u} sang ${tr.to.name || to.u}${reqId ? ' theo yêu cầu ' + reqId : ''}: ${th.id} (${tr.from.name || from.u} trả về kho) + ${bg.id} (${tr.to.name || to.u} nhận)${th.condition ? '; tình trạng: ' + th.condition : ''} — chờ hai bên xác nhận` });
    }
    d.handovers.push(th, bg);
    this.save(d);
    return { th, bg };
  }
  // Đủ hai bên xác nhận: máy về kho từ A rồi giao B — hai dòng lịch sử, để biết hỏng ở lượt ai giữ
  #finishTransfer(d, th, bg) {
    const at = Math.max(th.confirm?.at || 0, bg.confirm?.at || 0) || Date.now();
    th.state = 'da_xac_nhan'; bg.state = 'da_xac_nhan';
    const A = th.user, B = bg.user;
    for (const ri of bg.items) {
      const x = d.items.find((y) => y.id === ri.id); if (!x) continue;
      x.history.push({ at, by: th.confirm?.u || A.u, act: 'tra', bb: th.id, text: th.confirm?.forced ? `Thu hồi từ ${A.name || A.u} có hiệu lực (${th.id}): ${th.confirm.forced} → về kho` : `${A.name || A.u} xác nhận đã trả (${th.id}) → về kho` });
      x.holder = B.u; x.holderSince = at; x.status = 'dang_dung'; if (B.dept) x.dept = clean(B.dept, 80);
      x.pending = null; x.pendingTo = null; x.updated = at;
      x.history.push({ at, by: B.u, act: 'nhan', bb: bg.id, text: `${B.name || B.u} xác nhận đã nhận (${bg.id})${bg.pledge ? `, đồng ý cam kết bản ${bg.pledge.v}` : ''} — bắt đầu chịu trách nhiệm` });
    }
  }
  // Cặp chuyển máy mất hiệu lực: máy ở nguyên chỗ người đang giữ
  #voidTransfer(d, rec, partner, by, at, text) {
    if (partner && ['cho_xac_nhan', 'cho_ben_kia'].includes(partner.state)) { partner.state = 'huy'; partner.cancel = { at, u: by, reason: text }; }
    for (const ri of rec.items) {
      const x = d.items.find((y) => y.id === ri.id); if (!x || (x.pending !== rec.id && x.pending !== partner?.id)) continue;
      x.pending = null; x.pendingTo = null; x.updated = at;
      x.history.push({ at, by, act: 'huy', bb: rec.id, text });
    }
  }

  // Người nhận (giao) / người trả (thu) trả lời biên bản trên tài khoản của mình
  // ok=true: xác nhận → có hiệu lực; ok=false: báo "Không đúng" kèm lý do → biên bản treo, máy về như trước
  handoverAnswer(id, u, { ok, reason = '', ip = '', ua = '', pledge: pledgeV = null }, at = Date.now()) {
    const d = this.load();
    const rec = d.handovers.find((h) => h.id === id);
    if (!rec) throw Error('Không thấy biên bản ' + id);
    if (rec.user.u !== u) throw Error('Biên bản này không phải của anh/chị');
    if (rec.state === 'cho_ben_kia') throw Error('Anh/chị đã xác nhận rồi, đang chờ người kia xác nhận');
    if (rec.state !== 'cho_xac_nhan') throw Error(rec.state === 'da_xac_nhan' ? 'Biên bản đã được xác nhận rồi' : 'Biên bản này không còn chờ xác nhận');
    const why = clean(reason, 500);
    if (!ok && why.length < 3) throw Error('Ghi rõ chỗ không đúng (vd: thiếu sạc, sai serial, máy vỡ màn hình)');
    const stamp = { at, u, ip: clean(ip, 60), ua: clean(ua, 160) };
    // Nhận máy: phải đọc và đồng ý đúng bản cam kết đang dùng
    if (ok && rec.kind === 'giao') {
      const p = this.pledge(d);
      if (!pledgeV) throw Error('Anh/chị cần đọc và tích đồng ý lời cam kết trách nhiệm trước khi xác nhận');
      if (+pledgeV !== p.v) throw Error('Lời cam kết vừa được cập nhật — tải lại trang để đọc bản mới rồi xác nhận');
      rec.pledge = { v: p.v, text: p.text, at };
    }
    if (rec.link) {
      const partner = d.handovers.find((h) => h.id === rec.link);
      const nm = rec.user.name || u;
      if (ok) {
        rec.state = 'cho_ben_kia'; rec.confirm = stamp;
        if (partner?.state === 'cho_ben_kia') this.#finishTransfer(d, rec.kind === 'thu' ? rec : partner, rec.kind === 'giao' ? rec : partner);
        else for (const ri of rec.items) { const x = d.items.find((y) => y.id === ri.id); if (x) { x.updated = at; x.history.push({ at, by: u, act: rec.kind === 'giao' ? 'nhan' : 'tra', bb: rec.id, text: `${nm} xác nhận ${rec.kind === 'giao' ? 'đã nhận' : 'đã trả'} (${rec.id}) — chờ ${partner?.user.name || 'người kia'} xác nhận` }); } }
      } else {
        rec.state = 'tu_choi'; rec.reject = { ...stamp, reason: why };
        this.#voidTransfer(d, rec, partner, u, at, `${nm} báo biên bản ${rec.id} không đúng: ${why} — chuyển máy không có hiệu lực, máy vẫn ở chỗ ${rec.transfer.from.name || rec.transfer.from.u}`);
      }
      this.save(d);
      return rec;
    }
    if (ok) this.#apply(d, rec, stamp, rec.kind === 'giao' ? `${rec.user.name || u} xác nhận đã nhận (${rec.id})${rec.pledge ? `, đồng ý cam kết bản ${rec.pledge.v}` : ''} — bắt đầu chịu trách nhiệm` : `${rec.user.name || u} xác nhận đã trả (${rec.id}) → ${STATUS[rec.after]}`);
    else {
      rec.state = 'tu_choi'; rec.reject = { ...stamp, reason: why };
      this.#revert(d, rec, u, at, `${rec.user.name || u} báo biên bản ${rec.id} không đúng: ${why}`);
    }
    this.save(d);
    return rec;
  }
  // Người trả đã nghỉ việc (tài khoản khóa, không đăng nhập được): quản trị thu hồi một mình, có hiệu lực ngay
  handoverForce(id, by, reason, at = Date.now()) {
    const d = this.load();
    const rec = d.handovers.find((h) => h.id === id);
    if (!rec || rec.state !== 'cho_xac_nhan' || rec.kind !== 'thu') throw Error('Chỉ áp dụng cho biên bản thu hồi đang chờ');
    if (rec.link) {
      rec.state = 'cho_ben_kia'; rec.confirm = { at, u: by, forced: clean(reason, 200) };
      const partner = d.handovers.find((h) => h.id === rec.link);
      if (partner?.state === 'cho_ben_kia') this.#finishTransfer(d, rec, partner);
      this.save(d);
      return rec;
    }
    this.#apply(d, rec, { at, u: by, forced: clean(reason, 200) }, `Thu hồi có hiệu lực ngay (${rec.id}): ${clean(reason, 200)} → ${STATUS[rec.after]}`);
    this.save(d);
    return rec;
  }
  #apply(d, rec, stamp, text) {
    rec.state = 'da_xac_nhan'; rec.confirm = stamp;
    for (const ri of rec.items) {
      const x = d.items.find((y) => y.id === ri.id); if (!x) continue;
      if (rec.kind === 'giao') { x.holder = rec.user.u; x.status = 'dang_dung'; x.holderSince = ri.prev?.holder === rec.user.u && ri.prev.since ? ri.prev.since : stamp.at; }
      else { x.holder = null; x.holderSince = null; x.status = rec.after; }
      x.pending = null; x.updated = stamp.at;
      x.history.push({ at: stamp.at, by: stamp.u, act: rec.kind === 'giao' ? 'nhan' : 'tra', bb: rec.id, text });
    }
  }
  // Quản trị hủy biên bản đang chờ (lập nhầm)
  handoverCancel(id, by, at = Date.now()) {
    const d = this.load();
    const rec = d.handovers.find((h) => h.id === id);
    if (!rec) throw Error('Không thấy biên bản ' + id);
    if (!['cho_xac_nhan', 'cho_ben_kia'].includes(rec.state)) throw Error('Chỉ hủy được biên bản đang chờ xác nhận');
    if (rec.link) {
      const partner = d.handovers.find((h) => h.id === rec.link);
      rec.state = 'huy'; rec.cancel = { at, u: by };
      this.#voidTransfer(d, rec, partner, by, at, `Hủy chuyển máy ${rec.kind === 'thu' ? rec.id + ' + ' + rec.link : rec.link + ' + ' + rec.id} — máy vẫn ở chỗ ${rec.transfer.from.name || rec.transfer.from.u}`);
      this.save(d);
      return rec;
    }
    rec.state = 'huy'; rec.cancel = { at, u: by };
    this.#revert(d, rec, by, at, `Hủy biên bản ${rec.id}`);
    this.save(d);
    return rec;
  }
  // Quản trị đã xem biên bản bị báo không đúng (để tắt nhắc)
  handoverSeen(id) {
    const d = this.load();
    const rec = d.handovers.find((h) => h.id === id);
    if (!rec) throw Error('Không thấy biên bản ' + id);
    rec.seen = true; this.save(d); return rec;
  }
  #revert(d, rec, by, at, text) {
    for (const ri of rec.items) {
      const x = d.items.find((y) => y.id === ri.id); if (!x || x.pending !== rec.id) continue;
      if (rec.kind === 'giao' && ri.prev?.holder === rec.user.u) { x.holderSince = ri.prev.since ?? null; x.status = ri.prev.status && ri.prev.status !== 'cho_xac_nhan' ? ri.prev.status : 'dang_dung'; x.dept = ri.prev.dept ?? x.dept; } // máy vốn đã ở chỗ họ: giữ nguyên như trước
      else if (rec.kind === 'giao') { x.holder = null; x.holderSince = null; x.status = ri.prev?.status && ri.prev.status !== 'cho_xac_nhan' ? ri.prev.status : 'trong_kho'; x.dept = ri.prev?.dept ?? x.dept; }
      x.pending = null; x.updated = at;
      x.history.push({ at, by, act: 'huy', bb: rec.id, text });
    }
  }

  // Nhân viên đề nghị chuyển máy mình đang giữ sang người khác. Chỉ là đề nghị: quản trị duyệt mới thành biên bản chuyển máy.
  requestCreate({ ids, from, to, note = '' }, at = Date.now()) {
    const list = [...new Set((ids || []).map((s) => String(s).toUpperCase()))];
    if (!list.length) throw Error('Chọn máy muốn chuyển');
    if (list.length > 20) throw Error('Tối đa 20 máy mỗi đề nghị');
    if (!to?.u) throw Error('Chọn người nhận');
    if (to.u === from.u) throw Error('Người nhận phải là người khác');
    const why = clean(note, 300);
    if (why.length < 3) throw Error('Ghi lý do chuyển (vd: đổi ca, chuyển bộ phận, máy để lại cho người thay)');
    const d = this.load();
    for (const id of list) {
      const x = d.items.find((y) => y.id === id);
      if (!x || x.holder !== from.u || x.status === 'thanh_ly') throw Error(`${id} không phải máy anh/chị đang giữ`);
      if (x.pending) throw Error(`${id} đang chờ xác nhận biên bản ${x.pending}`);
      const open = d.requests.find((r) => r.state === 'cho_duyet' && r.ids.includes(id));
      if (open) throw Error(`${id} đã có đề nghị ${open.id} đang chờ duyệt`);
    }
    const year = new Date(at + 7 * 3600000).toISOString().slice(0, 4);
    d.ycSeq[year] = (d.ycSeq[year] || 0) + 1;
    const rq = { id: `YC-${year}-${String(d.ycSeq[year]).padStart(4, '0')}`, at, state: 'cho_duyet', ids: list, note: why,
      from: { u: from.u, name: clean(from.name, 60), dept: clean(from.dept, 60) }, to: { u: to.u, name: clean(to.name, 60), dept: clean(to.dept, 60) } };
    d.requests.push(rq);
    for (const id of list) { const x = d.items.find((y) => y.id === id); x.history.push({ at, by: from.u, act: 'yc', text: `${rq.from.name || from.u} đề nghị chuyển sang ${rq.to.name || to.u} (${rq.id}): ${why}` }); }
    this.save(d);
    return rq;
  }
  // Người đề nghị rút lại khi quản trị chưa duyệt
  requestCancel(id, u, at = Date.now()) {
    const d = this.load();
    const rq = d.requests.find((r) => r.id === id);
    if (!rq || rq.from.u !== u) throw Error('Không thấy đề nghị ' + id);
    if (rq.state !== 'cho_duyet') throw Error('Đề nghị này đã được xử lý');
    rq.state = 'huy'; rq.decided = { at, u };
    this.save(d);
    return rq;
  }
  // Quản trị duyệt (→ lập cặp biên bản chuyển máy, hai bên vẫn phải xác nhận) hoặc từ chối kèm lý do
  requestDecide(id, by, { ok, reason = '', day, condition = '', note = '', to = null }, at = Date.now()) {
    const d0 = this.load();
    const rq = d0.requests.find((r) => r.id === id);
    if (!rq) throw Error('Không thấy đề nghị ' + id);
    if (rq.state !== 'cho_duyet') throw Error('Đề nghị này đã được xử lý');
    if (!ok) {
      const why = clean(reason, 300);
      if (why.length < 3) throw Error('Ghi lý do không duyệt để nhân viên biết');
      rq.state = 'tu_choi'; rq.decided = { at, u: by.u, reason: why };
      for (const rid of rq.ids) { const x = d0.items.find((y) => y.id === rid); if (x) x.history.push({ at, by: by.u, act: 'yc', text: `Không duyệt đề nghị ${rq.id}: ${why}` }); }
      this.save(d0);
      return rq;
    }
    const { th, bg } = this.transferDo({ ids: rq.ids, from: rq.from, to: to || rq.to, by, day, condition, note: clean(note, 400) || `Theo đề nghị ${rq.id}: ${rq.note}`, reqId: rq.id }, at);
    const d = this.load();
    const r2 = d.requests.find((r) => r.id === id);
    r2.state = 'da_duyet'; r2.decided = { at, u: by.u, th: th.id, bg: bg.id };
    this.save(d);
    return r2;
  }

  // ================= Kiểm kê: mỗi người tự khai tài sản đang giữ, quản trị duyệt rồi ghi sổ =================
  // Đợt (kkRounds): quản trị mở cho mọi người hoặc người được chọn. Mỗi người một biên bản KK-năm-số (counts).
  // Trạng thái biên bản: chua_khai → nhap (lưu nháp) → cho_duyet (đã nộp, đã tích cam kết)
  //   → da_duyet (ghi sổ) | tra_lai (quản trị trả lại kèm lý do, nhân viên sửa nộp lại)
  //   | cho_xac_nhan (quản trị sửa nội dung → nhân viên xác nhận lại thì ghi sổ). Đóng đợt: chưa nộp → khong_nop. Bỏ khỏi đợt → huy.
  kkRounds() { return this.load().kkRounds; }
  kkOpen(d = this.load()) { return d.kkRounds.find((r) => r.state === 'mo') || null; }
  kkAll() { return this.load().counts; }
  kkGet(id) { return this.load().counts.find((c) => c.id === id) || null; }
  // Máy sổ đang ghi người này giữ (không tính máy đang chờ biên bản) — phần I của biên bản kiểm kê
  kkHeld(d, u) { return d.items.filter((x) => x.holder === u && x.status !== 'thanh_ly' && !x.pending); }
  #kkNew(d, round, user, by, at) {
    const year = new Date(at + 7 * 3600000).toISOString().slice(0, 4);
    d.kkSeq[year] = (d.kkSeq[year] || 0) + 1;
    const rec = { id: `KK-${year}-${String(d.kkSeq[year]).padStart(4, '0')}`, round: round.id, at, state: 'chua_khai',
      user: { u: user.u, name: clean(user.name, 60), dept: clean(user.dept, 60) }, held: [], lines: [], none: false, seq: 0,
      log: [{ at, u: by.u, text: `${by.name || by.u} mở biên bản trong đợt "${round.name}"` }] };
    d.counts.push(rec);
    return rec;
  }
  kkStart({ name, deadline = '', note = '', users = [], by }, at = Date.now()) {
    const d = this.load();
    const open = this.kkOpen(d);
    if (open) throw Error(`Đợt "${open.name}" đang mở — đóng đợt đó trước`);
    const nm = clean(name, 120);
    if (nm.length < 3) throw Error('Đặt tên đợt kiểm kê (vd: Kiểm kê tài sản cuối năm 2026)');
    const dl = deadline ? parseDay(deadline) : '';
    if (dl === null) throw Error('Hạn nộp không đúng dạng ngày');
    const list = [...new Map((users || []).filter((x) => x?.u).map((x) => [x.u, x])).values()];
    if (!list.length) throw Error('Chọn ít nhất một người phải kiểm kê');
    const year = new Date(at + 7 * 3600000).toISOString().slice(0, 4);
    d.kkRoundSeq[year] = (d.kkRoundSeq[year] || 0) + 1;
    const round = { id: `DK-${year}-${String(d.kkRoundSeq[year]).padStart(2, '0')}`, name: nm, deadline: dl, note: clean(note, 500), at, state: 'mo', by: { u: by.u, name: clean(by.name, 60) } };
    d.kkRounds.push(round);
    for (const x of list) this.#kkNew(d, round, x, by, at);
    this.save(d);
    return round;
  }
  // Thêm người vào đợt đang mở (người mới vào làm, hoặc lúc mở quên chọn)
  kkAdd(users, by, at = Date.now()) {
    const d = this.load();
    const round = this.kkOpen(d);
    if (!round) throw Error('Không có đợt kiểm kê nào đang mở');
    const added = [];
    for (const x of users || []) {
      if (!x?.u) continue;
      const cur = d.counts.find((c) => c.round === round.id && c.user.u === x.u && c.state !== 'huy');
      if (cur) continue;
      added.push(this.#kkNew(d, round, x, by, at).id);
    }
    if (!added.length) throw Error('Những người đã chọn đều đã có trong đợt');
    this.save(d);
    return added;
  }
  // Bỏ một người khỏi đợt (vd không giữ gì, chọn nhầm) — chỉ khi họ chưa nộp
  kkRemove(id, by, at = Date.now()) {
    const d = this.load();
    const rec = d.counts.find((c) => c.id === id);
    if (!rec) throw Error('Không thấy biên bản ' + id);
    if (!['chua_khai', 'nhap', 'tra_lai'].includes(rec.state)) throw Error('Chỉ bỏ được người chưa nộp biên bản');
    rec.state = 'huy'; rec.log.push({ at, u: by.u, text: `${by.name || by.u} bỏ người này khỏi đợt` });
    this.save(d);
    return rec;
  }
  kkClose(by, at = Date.now()) {
    const d = this.load();
    const round = this.kkOpen(d);
    if (!round) throw Error('Không có đợt kiểm kê nào đang mở');
    round.state = 'dong'; round.closed = { at, u: by.u, name: clean(by.name, 60) };
    for (const c of d.counts) if (c.round === round.id && ['chua_khai', 'nhap', 'tra_lai'].includes(c.state)) { c.state = 'khong_nop'; c.log.push({ at, u: by.u, text: 'Đóng đợt khi chưa nộp' }); }
    this.save(d);
    return round;
  }
  // Một dòng tự khai → dữ liệu sạch. strict = lúc nộp (bắt buộc loại + tên)
  static kkLine(x, n) {
    const t = typeCode(x?.type);
    const c = COND[x?.cond] ? x.cond : 'tot';
    const line = { n, type: t || 'KH', name: clean(x?.name, 120), brand: clean(x?.brand, 80), model: clean(x?.model, 80), serial: clean(x?.serial, 80), cond: c, acc: clean(x?.acc, 200), note: clean(x?.note, 300) };
    if (x?.photo && PHOTO_RE.test(String(x.photo))) line.photo = String(x.photo);
    return line;
  }
  // Nhân viên lưu nháp / nộp. held: [{id, ok:true|false, cond, note}]; lines: [{type,name,brand,model,serial,cond,acc,note,photo}]
  kkSave(id, u, { held = [], lines = [], none = false, submit = false, pledge: pledgeV = null, ip = '', ua = '' }, at = Date.now()) {
    const d = this.load();
    const rec = d.counts.find((c) => c.id === id);
    if (!rec || rec.user.u !== u) throw Error('Không thấy biên bản kiểm kê ' + id);
    if (!['chua_khai', 'nhap', 'tra_lai', 'cho_duyet', 'cho_xac_nhan'].includes(rec.state)) throw Error(rec.state === 'da_duyet' ? 'Biên bản đã được duyệt, không sửa được nữa' : 'Biên bản này không còn mở để khai');
    const round = d.kkRounds.find((r) => r.id === rec.round);
    if (round?.state !== 'mo' && rec.state !== 'cho_xac_nhan') throw Error('Đợt kiểm kê đã đóng');
    if (!Array.isArray(lines) || lines.length > 60) throw Error('Tối đa 60 tài sản mỗi biên bản');
    const mine = this.kkHeld(d, u);
    const ans = new Map((Array.isArray(held) ? held : []).map((h) => [String(h?.id || '').toUpperCase(), h]));
    const heldOut = mine.map((x) => {
      const a = ans.get(x.id);
      const ok = a?.ok === true ? true : a?.ok === false ? false : null;
      return { id: x.id, type: x.type, name: x.name, brand: x.brand || '', model: x.model || '', serial: x.serial || '', imei: x.imei || '', ...(x.phoneNo ? { phoneNo: x.phoneNo, carrier: x.carrier || '' } : {}), ok, cond: COND[a?.cond] ? a.cond : 'tot', note: clean(a?.note, 300) };
    });
    // Giữ số dòng ổn định (n) để quản trị sửa đúng dòng, ảnh đi theo dòng
    let seq = rec.seq || 0;
    const outLines = lines.map((x) => {
      const old = Number.isInteger(x?.n) && rec.lines.some((l) => l.n === x.n) ? x.n : ++seq;
      const l = Assets.kkLine(x, old);
      if (l.photo && !l.photo.startsWith(rec.id + '-')) delete l.photo;
      return l;
    }).filter((l) => l.name || l.serial || l.brand || l.model || l.photo || !submit);
    rec.seq = Math.max(seq, ...outLines.map((l) => l.n), 0);
    if (submit) {
      const miss = heldOut.filter((h) => h.ok === null);
      if (miss.length) throw Error(`Chọn "Còn giữ" hoặc "Không còn giữ" cho: ${miss.map((h) => h.id).join(', ')}`);
      const noReason = heldOut.filter((h) => h.ok === false && h.note.length < 3);
      if (noReason.length) throw Error(`Ghi lý do không còn giữ (đã trả ai, mất, hỏng bỏ…) cho: ${noReason.map((h) => h.id).join(', ')}`);
      const bad = outLines.filter((l) => !l.name);
      if (bad.length) throw Error('Mỗi tài sản cần có tên (vd: Laptop Dell, Điện thoại Samsung A15, Máy khoan Bosch)');
      if (!heldOut.length && !outLines.length && none !== true) throw Error('Chưa khai tài sản nào. Nếu anh/chị không giữ tài sản nào của công ty, tích ô "Tôi không giữ tài sản nào của công ty"');
      const p = this.pledge(d);
      if (!pledgeV) throw Error('Anh/chị cần đọc và tích đồng ý lời cam kết trách nhiệm trước khi nộp');
      if (+pledgeV !== p.v) throw Error('Lời cam kết vừa được cập nhật — tải lại trang để đọc bản mới rồi nộp');
      rec.submit = { at, ip: clean(ip, 60), ua: clean(ua, 160), pledge: { v: p.v, text: p.text, at } };
      rec.state = 'cho_duyet';
      rec.returned = null; rec.review = null;
      rec.log.push({ at, u, text: `Nộp biên bản: ${heldOut.length} máy có trong sổ, ${outLines.length} tài sản tự khai thêm${!heldOut.length && !outLines.length ? ' (không giữ tài sản nào)' : ''}; đồng ý cam kết bản ${p.v}` });
    } else {
      if (['cho_duyet', 'cho_xac_nhan'].includes(rec.state)) rec.log.push({ at, u, text: rec.state === 'cho_duyet' ? 'Rút biên bản đã nộp về sửa' : 'Không đồng ý bản quản trị sửa, sửa lại' });
      rec.state = 'nhap';
      if (rec.review) rec.review = null;
    }
    rec.held = heldOut; rec.lines = outLines; rec.none = none === true && !heldOut.length && !outLines.length;
    rec.updated = at;
    this.save(d);
    return rec;
  }
  // Ảnh chụp tài sản (đã thu nhỏ ở điện thoại) — lưu cạnh assets.json
  kkPhoto(id, u, buf, ext) {
    const rec = this.kkGet(id);
    if (!rec || rec.user.u !== u) throw Error('Không thấy biên bản kiểm kê ' + id);
    if (!['chua_khai', 'nhap', 'tra_lai', 'cho_duyet', 'cho_xac_nhan'].includes(rec.state)) throw Error('Biên bản này không còn mở để khai');
    if (!['jpg', 'png', 'webp'].includes(ext)) throw Error('Ảnh phải là JPG, PNG hoặc WebP');
    if (!buf?.length || buf.length > 1.5 * 1024 * 1024) throw Error('Ảnh quá lớn (tối đa 1,5 MB)');
    const dir = path.join(path.dirname(this.file), 'kk-photos');
    fs.mkdirSync(dir, { recursive: true });
    const f = `${rec.id}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(dir, f), buf, { mode: 0o600 });
    return f;
  }
  photoPath(f) { return PHOTO_RE.test(f || '') ? path.join(path.dirname(this.file), 'kk-photos', f) : null; }

  // Quản trị duyệt. lines (tùy chọn) = bản quản trị sửa: sửa chữ, "link" gộp với mã có sẵn trong sổ, "drop" loại dòng kèm lý do.
  // Sửa nội dung (không tính gộp mã) → chờ nhân viên xác nhận lại; không sửa → ghi sổ ngay.
  kkReview(id, by, { ok, reason = '', lines = null }, at = Date.now()) {
    const d = this.load();
    const rec = d.counts.find((c) => c.id === id);
    if (!rec) throw Error('Không thấy biên bản ' + id);
    if (rec.state !== 'cho_duyet') throw Error(rec.state === 'cho_xac_nhan' ? 'Đang chờ nhân viên xác nhận bản đã sửa' : 'Biên bản này không chờ duyệt');
    if (!ok) {
      const why = clean(reason, 500);
      if (why.length < 3) throw Error('Ghi lý do trả lại để nhân viên biết cần sửa gì');
      rec.state = 'tra_lai'; rec.returned = { at, u: by.u, name: clean(by.name, 60), reason: why };
      rec.log.push({ at, u: by.u, text: `${by.name || by.u} trả lại: ${why}` });
      this.save(d);
      return rec;
    }
    const changes = [];
    if (Array.isArray(lines)) {
      const byN = new Map(lines.map((x) => [x?.n, x]));
      const LB = { type: 'loại', name: 'tên', brand: 'hãng', model: 'model', serial: 'serial', cond: 'tình trạng', acc: 'phụ kiện', note: 'ghi chú' };
      const next = rec.lines.map((l) => {
        const x = byN.get(l.n);
        if (!x) return l;
        const nl = { ...Assets.kkLine({ ...x, photo: l.photo }, l.n) };
        if (!nl.name) throw Error(`Dòng ${l.n}: tên tài sản không được để trống`);
        const ch = Object.keys(LB).filter((k) => (l[k] || '') !== (nl[k] || '')).map((k) => `${LB[k]}: ${k === 'type' ? TYPES[l[k]] : k === 'cond' ? COND[l[k]] : l[k] || '(trống)'} → ${k === 'type' ? TYPES[nl[k]] : k === 'cond' ? COND[nl[k]] : nl[k] || '(trống)'}`);
        if (ch.length) changes.push(`${l.name}: sửa ${ch.join('; ')}`);
        const drop = x.drop ? clean(x.drop, 200) : '';
        if (x.drop && drop.length < 3) throw Error(`Dòng "${l.name}": ghi lý do loại khỏi biên bản`);
        if (drop) { nl.drop = drop; if (l.drop !== drop) changes.push(`${l.name}: loại khỏi biên bản (${drop})`); }
        const link = String(x.link || '').trim().toUpperCase();
        if (link) nl.link = link;
        return nl;
      });
      // Kiểm tra gộp mã trước khi đổi gì
      for (const l of next) {
        if (!l.link || l.drop) continue;
        const it = d.items.find((y) => y.id === l.link);
        if (!it) throw Error(`Không có mã ${l.link} trong sổ`);
        if (it.status === 'thanh_ly') throw Error(`${l.link} đã thanh lý`);
        if (it.pending) throw Error(`${l.link} đang chờ biên bản ${it.pending}`);
        if (it.holder && it.holder !== rec.user.u) throw Error(`${l.link} đang ghi ${it.holder} giữ — chuyển máy trước hoặc bỏ gộp`);
        if (next.filter((z) => z.link === l.link && !z.drop).length > 1) throw Error(`Hai dòng cùng gộp vào ${l.link}`);
      }
      rec.lines = next;
    }
    rec.review = { at, u: by.u, name: clean(by.name, 60), changes };
    if (changes.length) {
      rec.state = 'cho_xac_nhan';
      rec.log.push({ at, u: by.u, text: `${by.name || by.u} sửa và chờ nhân viên xác nhận lại: ${changes.join(' | ')}` });
      this.save(d);
      return rec;
    }
    rec.log.push({ at, u: by.u, text: `${by.name || by.u} duyệt` });
    this.#kkRecord(d, rec, at);
    this.save(d);
    return rec;
  }
  // Nhân viên đồng ý bản quản trị đã sửa → ghi sổ
  kkConfirm(id, u, { pledge: pledgeV = null, ip = '', ua = '' }, at = Date.now()) {
    const d = this.load();
    const rec = d.counts.find((c) => c.id === id);
    if (!rec || rec.user.u !== u) throw Error('Không thấy biên bản kiểm kê ' + id);
    if (rec.state !== 'cho_xac_nhan') throw Error('Biên bản này không chờ anh/chị xác nhận');
    const p = this.pledge(d);
    if (!pledgeV) throw Error('Anh/chị cần đọc và tích đồng ý lời cam kết trách nhiệm trước khi xác nhận');
    if (+pledgeV !== p.v) throw Error('Lời cam kết vừa được cập nhật — tải lại trang để đọc bản mới rồi xác nhận');
    rec.submit = { ...(rec.submit || {}), at, ip: clean(ip, 60), ua: clean(ua, 160), pledge: { v: p.v, text: p.text, at }, again: true };
    rec.log.push({ at, u, text: `Xác nhận bản quản trị đã sửa; đồng ý cam kết bản ${p.v}` });
    this.#kkRecord(d, rec, at);
    this.save(d);
    return rec;
  }
  // Ghi sổ: máy cũ còn giữ → ghi lịch sử kiểm kê; báo không còn giữ → đánh dấu để quản trị xử lý; dòng tự khai → thêm vào sổ, người khai giữ
  #kkRecord(d, rec, at) {
    const u = rec.user.u, nm = rec.user.name || u;
    const since = rec.submit?.at || at;
    for (const l of rec.lines) {
      if (!l.link || l.drop) continue;
      const it = d.items.find((y) => y.id === l.link);
      if (!it || it.status === 'thanh_ly' || it.pending || (it.holder && it.holder !== u)) throw Error(`Không gộp được vào ${l.link} (máy đã đổi người giữ hoặc đang chờ biên bản) — sửa lại dòng "${l.name}"`);
    }
    for (const h of rec.held) {
      const x = d.items.find((y) => y.id === h.id);
      if (!x || x.holder !== u) continue;
      x.updated = at;
      if (h.ok) {
        x.lastCount = { kk: rec.id, at };
        if (h.cond === 'hong' && x.status === 'dang_dung') x.status = 'hong';
        x.history.push({ at, by: u, act: 'kiem_ke', bb: rec.id, text: `Kiểm kê ${rec.id}: ${nm} xác nhận còn giữ, ${COND[h.cond].toLowerCase()}${h.note ? ' — ' + h.note : ''}` });
      } else {
        x.countMissing = { kk: rec.id, at, note: h.note };
        x.history.push({ at, by: u, act: 'kiem_ke', bb: rec.id, text: `Kiểm kê ${rec.id}: ${nm} báo KHÔNG còn giữ — ${h.note}` });
      }
    }
    for (const l of rec.lines) {
      if (l.drop) continue;
      const extra = [l.acc ? 'Phụ kiện: ' + l.acc : '', l.note].filter(Boolean).join('. ');
      const st = l.cond === 'hong' ? 'hong' : 'dang_dung';
      if (l.link) {
        const x = d.items.find((y) => y.id === l.link);
        const was = x.holder;
        x.holder = u; x.holderSince = was ? x.holderSince : since; x.status = st === 'hong' ? 'hong' : x.status === 'trong_kho' ? 'dang_dung' : x.status;
        if (!was && rec.user.dept) x.dept = rec.user.dept;
        if (!x.serial && l.serial) x.serial = l.serial;
        if (l.photo && !x.photo) x.photo = l.photo;
        x.lastCount = { kk: rec.id, at }; x.updated = at;
        x.history.push({ at, by: u, act: 'kiem_ke', bb: rec.id, text: `Kiểm kê ${rec.id}: ${nm} khai đang giữ${was ? '' : ' — ghi nhận ' + nm + ' giữ từ ' + viDay(new Date(since + 7 * 3600000).toISOString().slice(0, 10))}, ${COND[l.cond].toLowerCase()}${extra ? '. ' + extra : ''}` });
        l.assetId = x.id;
        continue;
      }
      const id = this.nextId(d, l.type);
      const x = { id, type: l.type, name: l.name, ...(l.brand ? { brand: l.brand } : {}), ...(l.model ? { model: l.model } : {}), ...(l.serial ? { serial: l.serial } : {}), ...(extra ? { note: extra.slice(0, 500) } : {}), ...(rec.user.dept ? { dept: rec.user.dept } : {}), ...(l.photo ? { photo: l.photo } : {}),
        status: st, holder: u, holderSince: since, created: at, updated: at, kk: rec.id, lastCount: { kk: rec.id, at },
        history: [{ at, by: u, act: 'tao', bb: rec.id, text: `Ghi nhận qua kiểm kê ${rec.id}: ${nm} khai đang giữ, ${COND[l.cond].toLowerCase()}${extra ? '. ' + extra : ''}` }] };
      d.items.push(x);
      l.assetId = id;
    }
    rec.state = 'da_duyet';
    rec.approve = { at, u: rec.review?.u || null, name: rec.review?.name || '' };
  }
  // Quản trị đã xử lý máy bị báo "không còn giữ" (thu hồi / chuyển / ghi mất) → tắt nhắc
  kkMissingDone(assetId, by, at = Date.now()) {
    const d = this.load();
    const x = d.items.find((y) => y.id === String(assetId).toUpperCase());
    if (!x?.countMissing) throw Error('Máy này không có báo thiếu khi kiểm kê');
    x.history.push({ at, by, act: 'kiem_ke', bb: x.countMissing.kk, text: 'Quản trị đánh dấu đã xử lý báo không còn giữ' });
    x.countMissing = null; x.updated = at;
    this.save(d);
    return x;
  }

  // Nhập từ bảng (dòng đầu là tiêu đề). dry = chỉ xem trước. Một dòng lỗi thì không nhập dòng nào.
  importRows(rows, { by, dry = true, knownUsers = null } = {}) {
    const keyOf = {};
    for (const [k, label] of FIELDS) keyOf[loose(label)] = k;
    const alias = { 'ten': 'name', 'ten may': 'name', 'thiet bi': 'name', 'serial': 'serial', 'so seri': 'serial', 'gia mua': 'price', 'gia': 'price', 'nguoi giu': 'holder', 'nguoi su dung': 'holder', 'ma': 'id', 'ma tai san': 'id', 'bao hanh': 'warrantyUntil', 'ngay mua': 'buyDate', 'tinh trang': 'status', 'trang thai': 'status', 'vi tri': 'location', 'bo phan': 'dept', 'loai': 'type', 'loai thiet bi': 'type', 'hang': 'brand', 'so hoa don': 'invoiceNo', 'nha cung cap': 'supplier', 'cau hinh': 'spec', 'ghi chu': 'note', 'imei': 'imei', 'sim': 'sim', 'so sim': 'sim', 'model': 'model' };
    const hi = rows.findIndex((r) => (r || []).some((c) => keyOf[loose(c)] || alias[loose(c).replace(/ \(.*$/, '')]));
    if (hi < 0) throw Error('Không thấy dòng tiêu đề (cần có ít nhất cột "Loại" và "Tên thiết bị" như file mẫu)');
    const map = rows[hi].map((c) => { const t = loose(c); return keyOf[t] || alias[t] || alias[t.replace(/ (d|dong|vnd)$/, '')] || alias[t.split(' ').slice(0, 2).join(' ')] || null; });
    if (!map.includes('type') || !map.includes('name')) throw Error('Thiếu cột "Loại" hoặc "Tên thiết bị"');
    const d = this.load();
    const out = [], errors = [];
    const ids = new Set(d.items.map((x) => x.id));
    const seq = { ...d.seq };
    const phones = new Map();
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      if (!r.some((c) => String(c ?? '').trim())) continue;
      const input = {};
      map.forEach((k, j) => { if (k && r[j] !== undefined && r[j] !== null && String(r[j]).trim() !== '') input[k] = r[j]; });
      const { fields, errors: es } = this.normalize(input);
      let id = String(input.id || '').trim().toUpperCase();
      if (id && !Assets.validId(id)) es.push(`Mã "${id}" không hợp lệ`);
      if (id && ids.has(id)) es.push(`Mã ${id} đã có`);
      const holder = clean(input.holder, 30).toLowerCase();
      if (holder && ['trong_kho', 'thanh_ly'].includes(fields.status)) es.push(`Có người giữ thì tình trạng không thể là "${STATUS[fields.status]}"`);
      if (fields.phoneNo) { const c = Assets.phoneClash(d.items, fields.phoneNo) || (phones.has(fields.phoneNo) ? { id: 'dòng ' + phones.get(fields.phoneNo) } : null); if (c) es.push(`Số thuê bao ${fields.phoneNo} đã ghi ở ${c.id}`); else phones.set(fields.phoneNo, i + 1); }
      if (holder && knownUsers && !knownUsers.has(holder)) es.push(`Không có tài khoản "${holder}" (cột Người giữ ghi tên đăng nhập)`);
      if (!es.length && !id) { do { seq[fields.type] = (seq[fields.type] || 0) + 1; id = `VT-${fields.type}-${String(seq[fields.type]).padStart(4, '0')}`; } while (ids.has(id)); }
      if (id) ids.add(id);
      if (es.length) errors.push(`Dòng ${i + 1}: ${es.join('; ')}`);
      else out.push({ ...input, ...fields, id, holder: holder || null, _row: i + 1 });
    }
    if (!out.length && !errors.length) throw Error('File không có dòng thiết bị nào dưới tiêu đề');
    if (dry || errors.length) return { ok: !errors.length, rows: out.map(({ _row, ...x }) => ({ row: _row, id: x.id, type: x.type, name: x.name, serial: x.serial || '', holder: x.holder || '', status: x.status || (x.holder ? 'dang_dung' : 'trong_kho') })), errors };
    const at = Date.now();
    for (const x of out) {
      const { _row, ...input } = x;
      d.items.push({ ...this.normalize(input).fields, id: x.id, status: x.status || (x.holder ? 'dang_dung' : 'trong_kho'), holder: x.holder, holderSince: x.holder ? at : null, created: at, updated: at, history: [{ at, by, act: 'tao', text: `Nhập từ Excel (dòng ${_row})${x.holder ? `, đang do ${x.holder} giữ` : ''}` }] });
    }
    d.seq = seq;
    this.save(d);
    return { ok: true, added: out.length, errors: [] };
  }
}
