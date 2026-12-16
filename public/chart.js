// Vẽ biểu đồ từ khối ```bieudo {json}``` của AI: SVG thuần, không thư viện ngoài.
// Nạp trước app.js; app.js gọi window.AigChart.svg(spec) và AigChart.png(svgEl, tên).
(function () {
  const PALETTE = ['#0a6aa8', '#e08a1e', '#2a9d8f', '#c0392b', '#7d5ba6', '#d4a017', '#b5838d', '#6c757d'];
  const W = 640, H = 360;
  const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => (v === null || v === undefined || v === '' || !isFinite(+v) ? null : +v);
  const full = (v) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('vi-VN') : (+v.toFixed(2)).toLocaleString('vi-VN'));
  function short(v) {
    const a = Math.abs(v);
    if (a >= 1e9) return +(v / 1e9).toFixed(a >= 1e10 ? 0 : 1) + ' tỷ';
    if (a >= 1e6) return +(v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + ' tr';
    if (a >= 1e4) return +(v / 1e3).toFixed(0) + 'k';
    return (+v.toFixed(2)).toLocaleString('vi-VN');
  }
  function niceTicks(min, max, n = 5) {
    if (min === max) { max = min + (min === 0 ? 1 : Math.abs(min) * 0.5); }
    const span = max - min, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || 10 * mag;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = [];
    for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(10));
    return out;
  }
  const cut = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

  function normalize(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const loai = ['cot', 'duong', 'tron', 'cot_ngang', 'cot_chong'].includes(s.loai) ? s.loai : 'cot';
    let nhan = Array.isArray(s.nhan) ? s.nhan.slice(0, 60).map((x) => String(x ?? '')) : [];
    let chuoi = Array.isArray(s.chuoi) ? s.chuoi : (Array.isArray(s.so) ? [{ ten: s.ten || '', so: s.so }] : []);
    chuoi = chuoi.slice(0, 8).map((c, i) => ({ ten: String(c?.ten ?? `Chuỗi ${i + 1}`), so: (Array.isArray(c?.so) ? c.so : []).slice(0, nhan.length || 60).map(num) }));
    if (!nhan.length && chuoi[0]) nhan = chuoi[0].so.map((_, i) => String(i + 1));
    chuoi.forEach((c) => { while (c.so.length < nhan.length) c.so.push(null); });
    if (!nhan.length || !chuoi.length || !chuoi.some((c) => c.so.some((v) => v !== null))) return null;
    return { tieu_de: String(s.tieu_de || ''), loai, nhan, chuoi, don_vi: String(s.don_vi || '') };
  }

  function legend(chuoi, y) {
    if (chuoi.length < 2) return '';
    let x = 60, out = '';
    chuoi.forEach((c, i) => {
      const label = cut(c.ten, 22);
      out += `<rect x="${x}" y="${y - 9}" width="11" height="11" rx="2" fill="${PALETTE[i % 8]}"/><text x="${x + 16}" y="${y}" font-size="12" fill="#444">${e(label)}</text>`;
      x += 30 + label.length * 6.6;
    });
    return out;
  }

  function axesChart(s) {
    const horiz = s.loai === 'cot_ngang', stacked = s.loai === 'cot_chong', line = s.loai === 'duong';
    const top = (s.tieu_de ? 44 : 18) + (s.don_vi ? 14 : 0), bottomLegend = s.chuoi.length > 1 ? 26 : 0;
    const n = s.nhan.length;
    const longest = Math.max(...s.nhan.map((x) => x.length));
    const rot = !horiz && n > 6 && longest > 4;
    const left = horiz ? Math.min(170, 14 + Math.min(longest, 24) * 6.4) : 64;
    const bottom = (horiz ? 28 : rot ? 70 : 34) + bottomLegend;
    const pw = W - left - 20, ph = H - top - bottom;
    let vals = [];
    if (stacked) for (let i = 0; i < n; i++) { let p = 0, q = 0; s.chuoi.forEach((c) => { const v = c.so[i] || 0; if (v >= 0) p += v; else q += v; }); vals.push(p, q); }
    else s.chuoi.forEach((c) => c.so.forEach((v) => v !== null && vals.push(v)));
    let min = Math.min(0, ...vals), max = Math.max(0, ...vals);
    if (line && vals.length) { const lo = Math.min(...vals), hi = Math.max(...vals); if (lo > 0 && lo > (hi - lo) * 1.5) min = lo - (hi - lo) * 0.2; }
    const ticks = niceTicks(min, max);
    const t0 = ticks[0], t1 = ticks[ticks.length - 1];
    const scale = (v) => (v - t0) / (t1 - t0);
    let g = '';
    // lưới + nhãn trục số
    ticks.forEach((t) => {
      if (horiz) { const x = left + scale(t) * pw; g += `<line x1="${x}" y1="${top}" x2="${x}" y2="${top + ph}" stroke="#e5e5e5"/><text x="${x}" y="${top + ph + 16}" font-size="11" fill="#666" text-anchor="middle">${e(short(t))}</text>`; }
      else { const y = top + ph - scale(t) * ph; g += `<line x1="${left}" y1="${y}" x2="${left + pw}" y2="${y}" stroke="#e5e5e5"/><text x="${left - 6}" y="${y + 4}" font-size="11" fill="#666" text-anchor="end">${e(short(t))}</text>`; }
    });
    const zero = horiz ? left + scale(Math.max(t0, Math.min(0, t1))) * pw : top + ph - scale(Math.max(t0, Math.min(0, t1))) * ph;
    g += horiz ? `<line x1="${zero}" y1="${top}" x2="${zero}" y2="${top + ph}" stroke="#999"/>` : `<line x1="${left}" y1="${zero}" x2="${left + pw}" y2="${zero}" stroke="#999"/>`;
    const band = (horiz ? ph : pw) / n;
    const showVals = n * (stacked || line ? 1 : s.chuoi.length) <= 14;
    // nhãn nhóm
    s.nhan.forEach((lb, i) => {
      const c = (i + 0.5) * band;
      if (horiz) g += `<text x="${left - 6}" y="${top + c + 4}" font-size="11" fill="#444" text-anchor="end">${e(cut(lb, 26))}<title>${e(lb)}</title></text>`;
      else if (rot) g += `<text transform="translate(${left + c},${top + ph + 12}) rotate(-35)" font-size="11" fill="#444" text-anchor="end">${e(cut(lb, 16))}<title>${e(lb)}</title></text>`;
      else if (n <= 16 || i % Math.ceil(n / 16) === 0) g += `<text x="${left + c}" y="${top + ph + 16}" font-size="11" fill="#444" text-anchor="middle">${e(cut(lb, Math.max(4, Math.floor(band / 6.5))))}<title>${e(lb)}</title></text>`;
    });
    if (line) {
      s.chuoi.forEach((c, k) => {
        const col = PALETTE[k % 8];
        let d = '', pen = false;
        c.so.forEach((v, i) => {
          if (v === null) { pen = false; return; }
          const x = left + (i + 0.5) * band, y = top + ph - scale(v) * ph;
          d += (pen ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1) + ' '; pen = true;
        });
        g += `<path d="${d}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/>`;
        c.so.forEach((v, i) => {
          if (v === null) return;
          const x = left + (i + 0.5) * band, y = top + ph - scale(v) * ph;
          g += `<circle cx="${x}" cy="${y}" r="3.5" fill="${col}"><title>${e(s.nhan[i])} · ${e(c.ten)}: ${e(full(v))}${e(s.don_vi ? ' ' + s.don_vi : '')}</title></circle>`;
          if (showVals && s.chuoi.length === 1) g += `<text x="${x}" y="${y - 8}" font-size="10.5" fill="#333" text-anchor="middle">${e(short(v))}</text>`;
        });
      });
    } else {
      const groups = stacked ? 1 : s.chuoi.length;
      const bw = Math.max(2, Math.min(48, (band * 0.72) / groups));
      s.nhan.forEach((lb, i) => {
        let pos = 0, neg = 0;
        s.chuoi.forEach((c, k) => {
          const v = c.so[i]; if (v === null) return;
          const col = PALETTE[k % 8];
          let a, b;
          if (stacked) { if (v >= 0) { a = pos; b = pos + v; pos = b; } else { a = neg; b = neg + v; neg = b; } } else { a = 0; b = v; }
          const off = stacked ? -bw / 2 : -(groups * bw) / 2 + k * bw;
          const c0 = (i + 0.5) * band + off;
          const tip = `<title>${e(lb)} · ${e(c.ten)}: ${e(full(v))}${e(s.don_vi ? ' ' + s.don_vi : '')}</title>`;
          if (horiz) {
            const x1 = left + scale(Math.min(a, b)) * pw, x2 = left + scale(Math.max(a, b)) * pw;
            g += `<rect x="${x1}" y="${top + c0}" width="${Math.max(1, x2 - x1)}" height="${bw - 1}" fill="${col}">${tip}</rect>`;
            if (showVals && !stacked) g += `<text x="${(v >= 0 ? x2 + 4 : x1 - 4)}" y="${top + c0 + bw / 2 + 4}" font-size="10.5" fill="#333" text-anchor="${v >= 0 ? 'start' : 'end'}">${e(short(v))}</text>`;
          } else {
            const y1 = top + ph - scale(Math.max(a, b)) * ph, y2 = top + ph - scale(Math.min(a, b)) * ph;
            g += `<rect x="${left + c0}" y="${y1}" width="${bw - 1}" height="${Math.max(1, y2 - y1)}" fill="${col}">${tip}</rect>`;
            if (showVals && !stacked) g += `<text x="${left + c0 + bw / 2}" y="${v >= 0 ? y1 - 4 : y2 + 12}" font-size="10.5" fill="#333" text-anchor="middle">${e(short(v))}</text>`;
          }
        });
      });
    }
    g += legend(s.chuoi, H - 8);
    return g;
  }

  function pieChart(s) {
    const c = s.chuoi[0];
    let items = s.nhan.map((lb, i) => ({ lb, v: c.so[i] })).filter((x) => x.v !== null && x.v > 0);
    if (items.length > 8) { const rest = items.slice(7).reduce((a, x) => a + x.v, 0); items = items.slice(0, 7).concat([{ lb: 'Khác', v: rest }]); }
    const total = items.reduce((a, x) => a + x.v, 0);
    if (!total) return '';
    const cx = 190, cy = (s.tieu_de ? 44 : 18) + (H - (s.tieu_de ? 44 : 18) - 14) / 2, r = Math.min(130, (H - (s.tieu_de ? 44 : 18) - 24) / 2);
    let a0 = -Math.PI / 2, g = '';
    items.forEach((x, i) => {
      const frac = x.v / total, a1 = a0 + frac * 2 * Math.PI, col = PALETTE[i % 8];
      const tip = `<title>${e(x.lb)}: ${e(full(x.v))}${e(s.don_vi ? ' ' + s.don_vi : '')} (${(frac * 100).toFixed(1)}%)</title>`;
      if (frac >= 0.9999) g += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}">${tip}</circle>`;
      else {
        const large = a1 - a0 > Math.PI ? 1 : 0;
        g += `<path d="M${cx} ${cy} L${(cx + r * Math.cos(a0)).toFixed(2)} ${(cy + r * Math.sin(a0)).toFixed(2)} A${r} ${r} 0 ${large} 1 ${(cx + r * Math.cos(a1)).toFixed(2)} ${(cy + r * Math.sin(a1)).toFixed(2)} Z" fill="${col}" stroke="#fff" stroke-width="1.5">${tip}</path>`;
      }
      if (frac >= 0.05) { const am = (a0 + a1) / 2; g += `<text x="${cx + r * 0.65 * Math.cos(am)}" y="${cy + r * 0.65 * Math.sin(am) + 4}" font-size="12" font-weight="600" fill="#fff" text-anchor="middle">${Math.round(frac * 100)}%</text>`; }
      a0 = a1;
    });
    const ly0 = cy - (items.length * 24) / 2 + 12;
    items.forEach((x, i) => {
      const y = ly0 + i * 24;
      g += `<rect x="350" y="${y - 10}" width="12" height="12" rx="2" fill="${PALETTE[i % 8]}"/><text x="368" y="${y}" font-size="12" fill="#333">${e(cut(x.lb, 24))}<tspan fill="#777"> · ${e(short(x.v))} (${(x.v / total * 100).toFixed(1).replace('.', ',')}%)</tspan><title>${e(x.lb)}</title></text>`;
    });
    return g;
  }

  function svg(raw) {
    const s = normalize(raw);
    if (!s) return null;
    const body = s.loai === 'tron' ? pieChart(s) : axesChart(s);
    if (!body) return null;
    const title = s.tieu_de ? `<text x="${W / 2}" y="26" font-size="16" font-weight="600" fill="#222" text-anchor="middle">${e(cut(s.tieu_de, 70))}</text>` : '';
    const unit = s.don_vi && s.loai !== 'tron' ? `<text x="8" y="${s.tieu_de ? 40 : 14}" font-size="11" fill="#777">Đơn vị: ${e(cut(s.don_vi, 20))}</text>` : '';
    return { title: s.tieu_de, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Be Vietnam Pro, Segoe UI, Roboto, Arial, sans-serif" role="img" aria-label="${e(s.tieu_de || 'Biểu đồ')}"><rect width="${W}" height="${H}" fill="#fff"/>${title}${unit}${body}</svg>` };
  }

  // SVG → PNG (độ phân giải gấp đôi) rồi tải về
  function png(svgEl, name) {
    const xml = new XMLSerializer().serializeToString(svgEl);
    const img = new Image();
    img.onload = () => {
      const k = 2, cv = document.createElement('canvas');
      cv.width = W * k; cv.height = H * k;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
      cv.toBlob((b) => {
        if (!b) return;
        const a = document.createElement('a'); a.href = URL.createObjectURL(b);
        a.download = (String(name || 'bieu-do').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'bieu-do') + '.png';
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }, 'image/png');
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
  }

  const api = { svg, png, normalize };
  if (typeof window !== 'undefined') window.AigChart = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
