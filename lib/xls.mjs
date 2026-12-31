// 0.49.0: đọc file Excel đời cũ .xls (BIFF8, Excel 97–2003; Bravo hay xuất kiểu này), chỉ dùng thư viện có sẵn của Node.
// Trả về [{name, rows}] giống readXlsx: ô là chuỗi; ngày theo định dạng ô thì đổi ra dd/mm/yyyy; công thức lấy kết quả đã lưu.
import { readCfb } from './cfb.mjs';

const pad = (x) => String(x).padStart(2, '0');
function serialDate(n, d1904) {
  const d = new Date(Math.round((n + (d1904 ? 1462 : 0) - 25569) * 86400000));
  if (isNaN(d)) return String(n);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}
const numStr = (n) => (Number.isFinite(n) ? String(+n.toPrecision(15)) : String(n));
function rk(v) {
  let n;
  if (v & 2) n = v >> 2; // số nguyên 30 bit có dấu
  else { const b = Buffer.alloc(8); b.writeUInt32LE(0, 0); b.writeUInt32LE((v & 0xfffffffc) >>> 0, 4); n = b.readDoubleLE(0); }
  return v & 1 ? n / 100 : n;
}

// Đọc chuỗi Unicode của BIFF8, xuyên qua các bản ghi CONTINUE (đầu mỗi phần tiếp có 1 byte cờ cho phần chữ còn lại)
class Reader {
  constructor(chunks) { this.chunks = chunks; this.ci = 0; this.p = 0; }
  get cur() { return this.chunks[this.ci]; }
  next() { this.ci++; this.p = 0; }
  ensure() { while (this.cur && this.p >= this.cur.length) this.next(); if (!this.cur) throw new Error('hết dữ liệu'); }
  u8() { this.ensure(); return this.cur[this.p++]; }
  u16() { return this.u8() | (this.u8() << 8); }
  u32() { return (this.u16() | (this.u16() << 16)) >>> 0; }
  skip(n) { while (n > 0) { this.ensure(); const k = Math.min(n, this.cur.length - this.p); this.p += k; n -= k; } }
  chars(cch, high) {
    let s = '';
    while (cch > 0) {
      if (this.cur && this.p >= this.cur.length) { this.next(); if (!this.cur) break; high = this.cur[this.p++] & 1; continue; }
      if (!this.cur) break;
      const avail = this.cur.length - this.p;
      const take = Math.min(cch, high ? Math.floor(avail / 2) : avail);
      if (take <= 0) { this.p = this.cur.length; continue; }
      s += high ? this.cur.toString('utf16le', this.p, this.p + take * 2) : this.cur.toString('latin1', this.p, this.p + take);
      this.p += take * (high ? 2 : 1); cch -= take;
    }
    return s;
  }
  ustr(cchBytes = 2) {
    const cch = cchBytes === 1 ? this.u8() : this.u16();
    const fl = this.u8();
    const runs = fl & 8 ? this.u16() : 0;
    const ext = fl & 4 ? this.u32() : 0;
    const s = this.chars(cch, fl & 1);
    if (runs) this.skip(runs * 4);
    if (ext) this.skip(ext);
    return s;
  }
}

function records(wb, start = 0) {
  const out = [];
  let p = start;
  while (p + 4 <= wb.length) {
    const type = wb.readUInt16LE(p), len = wb.readUInt16LE(p + 2);
    out.push({ type, data: wb.subarray(p + 4, p + 4 + len), at: p });
    p += 4 + len;
    if (type === 0x000a && start) break; // EOF của một sheet
  }
  return out;
}
// Gom bản ghi và các CONTINUE (0x3C) ngay sau nó
function withCont(recs, i) {
  const chunks = [recs[i].data];
  let j = i + 1;
  while (j < recs.length && recs[j].type === 0x003c) chunks.push(recs[j++].data);
  return { chunks, next: j };
}

const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

export function readXls(buf) {
  const streams = readCfb(buf);
  const wb = streams.get('Workbook') || streams.get('Book');
  if (!wb) throw new Error('Không thấy dữ liệu bảng tính trong file .xls');
  const g = records(wb);
  if (!g.length || g[0].type !== 0x0809) throw new Error('File .xls không đúng định dạng');
  if (wb.length >= 8 && wb.readUInt16LE(4) !== 0x0600) throw new Error('File .xls đời quá cũ (trước Excel 97): mở bằng Excel rồi lưu lại thành .xlsx');
  const sheets = [], sst = [], fmts = new Map(), xfFmt = [];
  let d1904 = false;
  for (let i = 0; i < g.length; i++) {
    const r = g[i];
    if (r.type === 0x000a) break; // hết phần chung của sổ
    if (r.type === 0x002f) throw Object.assign(new Error('File .xls có mật khẩu: mở bằng Excel, bỏ mật khẩu rồi gửi lại.'), { code: 400 });
    if (r.type === 0x0022 && r.data.length >= 2) d1904 = r.data.readUInt16LE(0) === 1;
    if (r.type === 0x0085 && r.data.length >= 8) {
      const pos = r.data.readUInt32LE(0), kind = r.data[5];
      const rd = new Reader([r.data.subarray(6)]);
      let name = 'Sheet';
      try { name = rd.ustr(1); } catch {}
      if (kind === 0) sheets.push({ name, pos });
    }
    if (r.type === 0x041e) { try { const rd = new Reader([r.data]); const id = rd.u16(); fmts.set(id, rd.ustr(2)); } catch {} }
    if (r.type === 0x00e0 && r.data.length >= 4) xfFmt.push(r.data.readUInt16LE(2));
    if (r.type === 0x00fc) {
      const { chunks } = withCont(g, i);
      const rd = new Reader(chunks);
      try { rd.u32(); const n = rd.u32(); for (let k = 0; k < n; k++) sst.push(rd.ustr(2)); } catch {}
    }
  }
  const isDateFmt = (id) => {
    if (BUILTIN_DATE.has(id)) return true;
    const f = fmts.get(id);
    return !!f && /[dy]/i.test(f.replace(/\[[^\]]*\]|"[^"]*"|\\./g, ''));
  };
  const dateXf = xfFmt.map(isDateFmt);
  const num = (n, xf) => (dateXf[xf] ? serialDate(n, d1904) : numStr(n));

  return sheets.map(({ name, pos }) => {
    const rows = [];
    const set = (r, c, v) => { (rows[r] ||= [])[c] = v; };
    const recs = records(wb, pos);
    let pendingStr = null;
    for (let i = 0; i < recs.length; i++) {
      const { type, data: d } = recs[i];
      try {
        if (type === 0x00fd && d.length >= 10) set(d.readUInt16LE(0), d.readUInt16LE(2), sst[d.readUInt32LE(6)] ?? '');
        else if (type === 0x0203 && d.length >= 14) set(d.readUInt16LE(0), d.readUInt16LE(2), num(d.readDoubleLE(6), d.readUInt16LE(4)));
        else if (type === 0x027e && d.length >= 10) set(d.readUInt16LE(0), d.readUInt16LE(2), num(rk(d.readInt32LE(6)), d.readUInt16LE(4)));
        else if (type === 0x00bd && d.length >= 6) {
          const r = d.readUInt16LE(0); let c = d.readUInt16LE(2);
          for (let o = 4; o + 6 <= d.length - 2; o += 6, c++) set(r, c, num(rk(d.readInt32LE(o + 2)), d.readUInt16LE(o)));
        } else if (type === 0x0204 && d.length >= 9) { const { chunks } = withCont(recs, i); chunks[0] = chunks[0].subarray(6); set(d.readUInt16LE(0), d.readUInt16LE(2), new Reader(chunks).ustr(2)); }
        else if (type === 0x0205 && d.length >= 8) set(d.readUInt16LE(0), d.readUInt16LE(2), d[7] ? '#LỖI' : d[6] ? 'TRUE' : 'FALSE');
        else if (type === 0x0006 && d.length >= 14) {
          const r = d.readUInt16LE(0), c = d.readUInt16LE(2), xf = d.readUInt16LE(4);
          if (d.readUInt16LE(12) === 0xffff) {
            const t = d[6];
            if (t === 0) pendingStr = [r, c];
            else if (t === 1) set(r, c, d[8] ? 'TRUE' : 'FALSE');
            else if (t === 2) set(r, c, '#LỖI');
            else set(r, c, '');
          } else set(r, c, num(d.readDoubleLE(6), xf));
        } else if (type === 0x0207 && pendingStr) { const { chunks } = withCont(recs, i); set(pendingStr[0], pendingStr[1], new Reader(chunks).ustr(2)); pendingStr = null; }
      } catch {}
    }
    const out = [];
    for (let r = 0; r < rows.length; r++) { const row = rows[r] || []; for (let c = 0; c < row.length; c++) if (row[c] === undefined) row[c] = ''; out.push(row); }
    return { name, rows: out };
  });
}
