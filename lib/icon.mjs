// Biểu tượng "VT" cho cài lên điện thoại (PWA): tự vẽ ra PNG, không cần file ảnh hay thư viện.
import zlib from 'node:zlib';

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const inPoly = (x, y, poly) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const inRound = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// Chữ "VT" trong hệ tọa độ 0..1 (dày nét, căn giữa)
const GLYPHS = (() => {
  const s = 0.1; // độ dày nét
  const top = 0.33, bot = 0.67;
  // V: từ 0.18 đến 0.50
  const vL = 0.17, vR = 0.5, vM = (vL + vR) / 2;
  const V = [[vL, top], [vL + s * 1.05, top], [vM, bot - s * 1.25], [vR - s * 1.05, top], [vR, top], [vM + s * 0.55, bot], [vM - s * 0.55, bot]];
  // T: từ 0.53 đến 0.84
  const tL = 0.53, tR = 0.84, tM = (tL + tR) / 2;
  const Tbar = [[tL, top], [tR, top], [tR, top + s], [tL, top + s]];
  const Tstem = [[tM - s / 2, top], [tM + s / 2, top], [tM + s / 2, bot], [tM - s / 2, bot]];
  return [V, Tbar, Tstem];
})();

const cache = new Map();
// kind: 'any' (bo góc, nền trong suốt ở góc) | 'maskable' (phủ kín, chữ nhỏ hơn để Android cắt hình tròn vẫn đủ)
export function appIcon(size = 192, kind = 'any') {
  size = Math.max(16, Math.min(1024, Math.round(size)));
  const key = size + kind;
  if (cache.has(key)) return cache.get(key);
  const bg = hex('#0d6b53'), fg = [255, 255, 255];
  const buf = Buffer.alloc(size * size * 4);
  const SS = 4; // khử răng cưa 4x4
  const full = kind === 'maskable';
  const scale = full ? 0.78 : 1; // vùng an toàn của maskable
  const off = (1 - scale) / 2;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let bgCov = 0, fgCov = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const x = (px + (sx + 0.5) / SS) / size, y = (py + (sy + 0.5) / SS) / size;
        const inBg = full || inRound(x, y, 0, 0, 1, 1, 0.22);
        if (!inBg) continue;
        bgCov++;
        const gx = (x - off) / scale, gy = (y - off) / scale;
        if (GLYPHS.some((g) => inPoly(gx, gy, g))) fgCov++;
      }
      const n = SS * SS, i = (py * size + px) * 4;
      if (!bgCov) continue;
      const f = bgCov ? fgCov / bgCov : 0;
      for (let c = 0; c < 3; c++) buf[i + c] = Math.round(bg[c] * (1 - f) + fg[c] * f);
      buf[i + 3] = Math.round((bgCov / n) * 255);
    }
  }
  const png = encodePng(size, size, buf);
  cache.set(key, png);
  return png;
}
