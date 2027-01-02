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
  const res = { so_dong_du_lieu: data.length, so_nhom: total, ket_qua: out, cot: header.filter(Boolean) };
  // 0.52.0: nói rõ khi chỉ hiện một phần các nhóm
  if (out.length < total) res.CANH_BAO = `Chỉ hiện ${out.length}/${total} nhóm${spec.sap_xep ? ' (theo thứ tự đã xếp)' : ''}. Cần xem từng dòng thì dùng xem_dong; cần so hai bảng thì dùng doi_chieu.`;
  return res;
}

// ---- 0.52.0: đối chiếu hai bảng theo mã, xem từng trang dòng, giữ kết quả công cụ không bị cắt ngầm ----
const keyNorm = (v) => {
  const n = parseNumber(v);
  if (n !== null && /^[\s\d.,+\-()%đ₫vnd]*$/i.test(String(v ?? ''))) return 'n:' + n;
  return 's:' + norm(v).toUpperCase().replace(/\s+/g, '');
};
function prepTable(t, label) {
  const hr = Math.max(1, +t.dong_tieu_de || 1) - 1;
  const header = (t.rows[hr] || []).map((x) => String(x ?? ''));
  const data = [];
  t.rows.forEach((r, i) => { if (i > hr && r && r.some((c) => String(c ?? '').trim() !== '')) data.push({ r, dong: i + 1 }); });
  const filters = (t.loc || []).map((f) => ({ i: resolveCol(header, f.cot), op: f.phep || '=', v: f.gia_tri }));
  const kept = data.filter((x) => filters.every((f) => match(x.r[f.i], f.op, f.v)));
  return { label, header, all: data.length, data: kept };
}
const pickCols = (tb, cols) => (cols || []).slice(0, 12).map((c) => ({ i: resolveCol(tb.header, c), name: tb.header[resolveCol(tb.header, c)] || String(c) }));
const rowView = (tb, x, cols) => { const o = { dong_excel: x.dong }; for (const c of cols) o[c.name] = x.r[c.i] ?? ''; return o; };
function sameVal(a, b, tol) {
  const x = parseNumber(a), y = parseNumber(b);
  if (x !== null && y !== null) return Math.abs(x - y) <= (+tol || 0) + 1e-9;
  return norm(a) === norm(b);
}
// a, b: { rows, dong_tieu_de?, loc?, ten? }; spec: { khoa:[{cot_a, cot_b}], so_sanh:[{cot_a, cot_b, sai_so?}], hien_a:[cot], hien_b:[cot], xem, tu_dong, so_dong }
export function tableJoin(a, b, spec) {
  const A = prepTable(a, a.ten || 'A'), B = prepTable(b, b.ten || 'B');
  const keys = (spec.khoa || []).slice(0, 4).map((k) => ({ a: resolveCol(A.header, k.cot_a), b: resolveCol(B.header, k.cot_b ?? k.cot_a) }));
  if (!keys.length) throw Error('Chưa chọn cột khóa để ghép (vd khoa: [{cot_a: "Mã vật tư", cot_b: "Mã hàng"}]).');
  const cmps = (spec.so_sanh || []).slice(0, 6).map((k) => ({ a: resolveCol(A.header, k.cot_a), b: resolveCol(B.header, k.cot_b ?? k.cot_a), tol: k.sai_so }));
  const kA = (r) => keys.map((k) => keyNorm(r[k.a])).join('|'), kB = (r) => keys.map((k) => keyNorm(r[k.b])).join('|');
  const emptyKey = (r, side) => keys.every((k) => String(r[side === 'a' ? k.a : k.b] ?? '').trim() === '');
  const idx = new Map();
  let trungB = 0;
  for (const x of B.data) { if (emptyKey(x.r, 'b')) continue; const k = kB(x.r); if (idx.has(k)) { if (idx.get(k).length === 1) trungB++; idx.get(k).push(x); } else idx.set(k, [x]); }
  const seenA = new Map();
  const usedB = new Set();
  const out = { khop: [], lech: [], chi_a: [], khoa_trong_a: 0 };
  const colsA = [...new Map([...keys.map((k) => k.a), ...cmps.map((c) => c.a), ...pickCols(A, spec.hien_a).map((c) => c.i)].map((i) => [i, { i, name: A.header[i] || `Cột ${i + 1}` }])).values()];
  const colsB = [...new Map([...keys.map((k) => k.b), ...cmps.map((c) => c.b), ...pickCols(B, spec.hien_b).map((c) => c.i)].map((i) => [i, { i, name: B.header[i] || `Cột ${i + 1}` }])).values()];
  for (const x of A.data) {
    if (emptyKey(x.r, 'a')) { out.khoa_trong_a++; continue; }
    const k = kA(x.r);
    seenA.set(k, (seenA.get(k) || 0) + 1);
    const cands = idx.get(k) || [];
    if (!cands.length) { out.chi_a.push({ [A.label]: rowView(A, x, colsA) }); continue; }
    cands.forEach((c) => usedB.add(c));
    const ok = cands.find((c) => cmps.every((m) => sameVal(x.r[m.a], c.r[m.b], m.tol)));
    if (ok || !cmps.length) { out.khop.push({ [A.label]: rowView(A, x, colsA), [B.label]: rowView(B, ok || cands[0], colsB) }); continue; }
    const row = { [A.label]: rowView(A, x, colsA), [B.label + (cands.length > 1 ? ` (${cands.length} dòng cùng khóa)` : '')]: cands.slice(0, 5).map((c) => rowView(B, c, colsB)) };
    if (cmps.length) {
      const c0 = cands[0];
      row.chenh = cmps.map((m) => { const p = parseNumber(x.r[m.a]), q = parseNumber(c0.r[m.b]); return { cot: `${A.header[m.a]} − ${B.header[m.b]}`, [A.label]: x.r[m.a] ?? '', [B.label]: c0.r[m.b] ?? '', ...(p !== null && q !== null ? { chenh_lech: Math.round((p - q) * 1e6) / 1e6 } : {}) }; });
    }
    out.lech.push(row);
  }
  const chiB = B.data.filter((x) => !usedB.has(x) && !emptyKey(x.r, 'b')).map((x) => ({ [B.label]: rowView(B, x, colsB) }));
  const trungA = [...seenA.values()].filter((n) => n > 1).length;
  const view = ({ khop: 'khop', lech: 'lech', chi_a: 'chi_a', chi_b: 'chi_b', chi_co_a: 'chi_a', chi_co_b: 'chi_b' })[spec.xem] || 'lech';
  const list = view === 'chi_b' ? chiB : out[view];
  const from = Math.max(0, (+spec.tu_dong || 1) - 1), size = Math.min(100, Math.max(1, +spec.so_dong || 50));
  const page = list.slice(from, from + size);
  const res = {
    tom_tat: {
      [`so_dong_${A.label}`]: A.data.length, [`so_dong_${B.label}`]: B.data.length,
      ...(A.all !== A.data.length ? { [`${A.label}_truoc_khi_loc`]: A.all } : {}), ...(B.all !== B.data.length ? { [`${B.label}_truoc_khi_loc`]: B.all } : {}),
      khop: out.khop.length, lech: out.lech.length, [`chi_co_o_${A.label}`]: out.chi_a.length, [`chi_co_o_${B.label}`]: chiB.length,
      ...(out.khoa_trong_a ? { [`dong_${A.label}_khong_co_khoa`]: out.khoa_trong_a } : {}),
      ...(trungA ? { [`khoa_lap_lai_o_${A.label}`]: trungA } : {}), ...(trungB ? { [`khoa_lap_lai_o_${B.label}`]: trungB } : {}),
    },
    dang_xem: { nhom: view, tu: list.length ? from + 1 : 0, den: from + page.length, tong: list.length },
    dong: page,
  };
  if (from + page.length < list.length) res.con_tiep = `Còn ${list.length - from - page.length} dòng nhóm "${view}" chưa hiện. Gọi lại doi_chieu với tu_dong=${from + page.length + 1} để xem tiếp.`;
  return res;
}
// Xem dòng thô (có lọc, chọn cột), theo trang tối đa 100 dòng; dong_excel là số dòng trong Excel để người dùng đối chiếu
export function tableRows(t, spec) {
  const T = prepTable(t, 'bang');
  const cols = spec.cot && spec.cot.length ? pickCols(T, spec.cot) : T.header.map((h, i) => ({ i, name: h || `Cột ${i + 1}` })).filter((c) => T.data.some((x) => String(x.r[c.i] ?? '').trim() !== '')).slice(0, 30);
  const from = Math.max(0, (+spec.tu_dong || 1) - 1), size = Math.min(100, Math.max(1, +spec.so_dong || 50));
  const page = T.data.slice(from, from + size);
  const res = { tong_so_dong: T.all, ...(T.all !== T.data.length ? { so_dong_sau_loc: T.data.length } : {}), dang_xem: { tu: page.length ? from + 1 : 0, den: from + page.length }, cot: cols.map((c) => c.name), dong: page.map((x) => [x.dong, ...cols.map((c) => x.r[c.i] ?? '')]) };
  res.ghi_chu = 'Mỗi dòng: [số dòng Excel, ...giá trị theo thứ tự "cot"].';
  if (from + page.length < T.data.length) res.con_tiep = `Còn ${T.data.length - from - page.length} dòng chưa hiện. Gọi lại xem_dong với tu_dong=${from + page.length + 1} để xem tiếp.`;
  return res;
}
// Kết quả công cụ quá dài: rút bớt mảng dài nhất và GHI RÕ là đã rút, thay vì cắt chuỗi JSON ngầm như trước
export function fitJson(out, max = 30000) {
  let s = JSON.stringify(out);
  if (s.length <= max) return s;
  if (!out || typeof out !== 'object' || Array.isArray(out)) {
    if (Array.isArray(out)) { let n = out.length; while (n > 1 && JSON.stringify(out.slice(0, n)).length > max - 400) n = Math.floor(n * 0.7); return JSON.stringify({ CANH_BAO: `Kết quả dài quá, chỉ hiện ${n}/${out.length} phần tử đầu. Phần còn lại CHƯA hiện: thu hẹp (lọc) hoặc chia nhỏ rồi gọi lại; không kết luận như đã xem hết.`, ket_qua: out.slice(0, n) }); }
    return JSON.stringify({ CANH_BAO: 'Kết quả dài quá nên bị cắt, phần cuối CHƯA hiện. Thu hẹp yêu cầu rồi gọi lại.', ket_qua_bi_cat: s.slice(0, max - 300) });
  }
  const o = { ...out };
  const arrKey = Object.keys(o).filter((k) => Array.isArray(o[k])).sort((a, b) => JSON.stringify(o[b]).length - JSON.stringify(o[a]).length)[0];
  if (arrKey) {
    const full = o[arrKey]; let n = full.length;
    while (n > 0) { o[arrKey] = full.slice(0, n); o.CANH_BAO = `Kết quả dài quá, "${arrKey}" chỉ hiện ${n}/${full.length} phần tử đầu. Phần còn lại CHƯA hiện: gọi lại với tu_dong/so_dong nhỏ hơn hoặc lọc hẹp hơn; không kết luận như đã xem hết.`; s = JSON.stringify(o); if (s.length <= max || n === 1) break; n = Math.max(1, Math.floor(n * 0.7)); }
    if (s.length <= max) return s;
  }
  return JSON.stringify({ CANH_BAO: 'Kết quả dài quá nên bị cắt, phần cuối CHƯA hiện. Thu hẹp yêu cầu rồi gọi lại.', ket_qua_bi_cat: JSON.stringify(out).slice(0, max - 300) });
}
