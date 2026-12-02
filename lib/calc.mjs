// Máy tính chính xác cho AI (không để AI tự nhẩm).
// 1) evalExpr: biểu thức số học an toàn: + - * / ^ %, ngoặc, hàm SUM AVG MIN MAX ROUND ABS.
// 2) tableCalc: lọc → gộp nhóm → cộng/đếm/trung bình/min/max/đếm khác nhau trên TOÀN BỘ bảng (không bị cắt).

export function parseNumber(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = String(v ?? '').trim().replace(/\s/g, '').replace(/(đ|vnđ|vnd|₫)$/i, '');
  if (!s) return null;
  let pct = false;
  if (s.endsWith('%')) { pct = true; s = s.slice(0, -1); }
  if (/^\(.*\)$/.test(s)) s = '-' + s.slice(1, -1); // (1.000) = âm (kiểu kế toán)
  if (/^[-+]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^[-+]?\d+,\d+$/.test(s)) s = s.replace(',', '.');
  if (!/^[-+]?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(s)) return null;
  const n = +s;
  return pct ? n / 100 : n;
}

// ---- biểu thức ----
const FUNCS = {
  SUM: (...a) => a.flat().reduce((x, y) => x + y, 0),
  AVG: (...a) => { const f = a.flat(); return f.length ? f.reduce((x, y) => x + y, 0) / f.length : 0; },
  MIN: (...a) => Math.min(...a.flat()), MAX: (...a) => Math.max(...a.flat()),
  ROUND: (x, d = 0) => { const k = 10 ** d; return Math.round((x + Number.EPSILON * Math.sign(x)) * k) / k; },
  ABS: (x) => Math.abs(x),
};
export function evalExpr(src) {
  const s = String(src || '');
  if (s.length > 2000) throw Error('Biểu thức quá dài');
  const toks = [];
  // Số: 1250000 · 12.5 · 1.250.000 (từ 2 nhóm nghìn) · 10% ; dấu phẩy chỉ dùng tách đối số hàm
  const re = /\s*(\d{1,3}(?:\.\d{3}){2,}%?|\d+(?:\.\d+)?%?|[A-Za-z]+|\*\*|[-+*/^(),%])/y;
  let i = 0;
  while (i < s.length) {
    re.lastIndex = i; const m = re.exec(s);
    if (!m) { if (/\s/.test(s[i])) { i++; continue; } throw Error(`Ký tự không hợp lệ: "${s[i]}"`); }
    toks.push(m[1]); i = re.lastIndex;
  }
  let p = 0;
  const peek = () => toks[p], next = () => toks[p++];
  const expect = (t) => { if (next() !== t) throw Error(`Thiếu "${t}"`); };
  function primary() {
    const t = next();
    if (t === undefined) throw Error('Biểu thức chưa hết');
    if (t === '(') { const v = expr(); expect(')'); return v; }
    if (t === '-') return -factor();
    if (t === '+') return factor();
    if (/^[A-Za-z]+$/.test(t)) {
      const f = FUNCS[t.toUpperCase()]; if (!f) throw Error(`Không có hàm ${t}`);
      expect('('); const args = [];
      if (peek() !== ')') { args.push(expr()); while (peek() === ',') { next(); args.push(expr()); } }
      expect(')'); return f(...args);
    }
    const n = parseNumber(t); if (n === null) throw Error(`Số không hợp lệ: ${t}`); return n;
  }
  function factor() { let v = primary(); while (peek() === '^' || peek() === '**') { next(); v = v ** primary(); } if (peek() === '%') { next(); v /= 100; } return v; }
  function term() { let v = factor(); for (;;) { const t = peek(); if (t === '*') { next(); v *= factor(); } else if (t === '/') { next(); const d = factor(); if (d === 0) throw Error('Chia cho 0'); v /= d; } else return v; } }
  function expr() { let v = term(); for (;;) { const t = peek(); if (t === '+') { next(); v += term(); } else if (t === '-') { next(); v -= term(); } else return v; } }
  const v = expr();
  if (p < toks.length) throw Error(`Thừa "${toks[p]}"`);
  if (!isFinite(v)) throw Error('Kết quả không xác định');
  return Math.round(v * 1e9) / 1e9;
}

// ---- bảng ----
const norm = (s) => String(s ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
function colIndexOf(letters) { let n = 0; for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
function resolveCol(header, key) {
  const k = String(key ?? '').trim();
  const nk = norm(k);
  let i = header.findIndex((h) => norm(h) === nk);
  if (i >= 0) return i;
  if (/^[A-Z]{1,3}$/.test(k)) return colIndexOf(k); // chữ cột Excel (A, B, AA) khi không trùng tên cột
  i = header.findIndex((h) => nk && norm(h).includes(nk));
  if (i < 0) throw Error(`Không thấy cột "${key}". Các cột: ${header.filter(Boolean).slice(0, 30).join(' | ')}`);
  return i;
}
function match(cell, op, val) {
  const a = parseNumber(cell), b = parseNumber(val);
  const s = norm(cell), t = norm(val);
  switch (op) {
    case '=': return a !== null && b !== null ? a === b : s === t;
    case '!=': case '<>': return a !== null && b !== null ? a !== b : s !== t;
    case '>': return a !== null && b !== null && a > b;
    case '>=': return a !== null && b !== null && a >= b;
    case '<': return a !== null && b !== null && a < b;
    case '<=': return a !== null && b !== null && a <= b;
    case 'chua': case 'contains': return s.includes(t);
    case 'khong_chua': return !s.includes(t);
    case 'bat_dau': return s.startsWith(t);
    case 'trong': return String(val).split('|').map(norm).includes(s);
    case 'trong_trong': case 'empty': return s === '';
    case 'khac_trong': case 'notempty': return s !== '';
    default: throw Error(`Phép lọc không hỗ trợ: ${op}`);
  }
}
const AGG = {
  tong: (xs) => xs.reduce((a, b) => a + b, 0), sum: (xs) => xs.reduce((a, b) => a + b, 0),
  dem: (xs, raw) => raw.length, count: (xs, raw) => raw.length,
  dem_so: (xs) => xs.length,
  trung_binh: (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null), avg: (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null),
  nho_nhat: (xs) => (xs.length ? Math.min(...xs) : null), min: (xs) => (xs.length ? Math.min(...xs) : null),
  lon_nhat: (xs) => (xs.length ? Math.max(...xs) : null), max: (xs) => (xs.length ? Math.max(...xs) : null),
  dem_khac_nhau: (xs, raw) => new Set(raw.map(norm).filter(Boolean)).size,
};
// rows: mảng dòng (mảng ô). spec: {dong_tieu_de, loc:[{cot,phep,gia_tri}], nhom_theo:[cot], tinh:[{cot, phep, ten?}], sap_xep?, gioi_han?}
export function tableCalc(rows, spec) {
  const hr = Math.max(1, +spec.dong_tieu_de || 1) - 1;
  const header = (rows[hr] || []).map((x) => String(x ?? ''));
  let data = rows.slice(hr + 1).filter((r) => r && r.some((c) => String(c ?? '').trim() !== ''));
  const filters = (spec.loc || []).map((f) => ({ i: resolveCol(header, f.cot), op: f.phep || '=', v: f.gia_tri }));
  data = data.filter((r) => filters.every((f) => match(r[f.i], f.op, f.v)));
  const groupCols = (spec.nhom_theo || []).map((c) => resolveCol(header, c));
  const calcs = (spec.tinh && spec.tinh.length ? spec.tinh : [{ phep: 'dem' }]).map((c) => {
    const phep = c.phep || 'tong'; if (!AGG[phep]) throw Error(`Phép tính không hỗ trợ: ${phep}`);
    const i = c.cot !== undefined ? resolveCol(header, c.cot) : null;
    return { i, phep, ten: c.ten || `${phep}${i !== null ? ' ' + (header[i] || c.cot) : ''}` };
  });
  const groups = new Map();
  for (const r of data) {
    const key = groupCols.map((i) => String(r[i] ?? '').trim()).join(' ¦ ');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  if (!groups.size && !groupCols.length) groups.set('', []);
  let out = [...groups].map(([key, rs]) => {
    const row = {};
    groupCols.forEach((i, k) => { row[header[i] || `Cột ${i + 1}`] = key.split(' ¦ ')[k]; });
    for (const c of calcs) {
      const raw = c.i === null ? rs.map(() => 'x') : rs.map((r) => r[c.i]);
      const nums = raw.map(parseNumber).filter((x) => x !== null);
      const v = AGG[c.phep](nums, c.i === null ? raw : raw.filter((x) => String(x ?? '').trim() !== ''));
      row[c.ten] = v === null ? null : Math.round(v * 1e6) / 1e6;
    }
    row['(số dòng)'] = rs.length;
    return row;
  });
  if (spec.sap_xep) { const k = spec.sap_xep.cot || calcs[0].ten; const sgn = spec.sap_xep.giam === false ? 1 : -1; out.sort((a, b) => { const x = a[k] ?? -Infinity, y = b[k] ?? -Infinity; return (x > y ? 1 : x < y ? -1 : 0) * sgn; }); }
  const total = out.length;
  out = out.slice(0, Math.min(200, +spec.gioi_han || 200));
  return { so_dong_du_lieu: data.length, so_nhom: total, ket_qua: out, cot: header.filter(Boolean) };
}
