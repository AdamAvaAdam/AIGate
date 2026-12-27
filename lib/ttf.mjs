// Đọc phông TrueType (.ttf) và cắt bớt (subset) chỉ giữ các chữ đã dùng, để nhúng vào PDF.
// Giữ nguyên số hiệu chữ (glyph id) nên PDF dùng CIDToGIDMap /Identity; các chữ không dùng để trống.

export function loadFont(buf) {
  const u16 = (o) => buf.readUInt16BE(o), i16 = (o) => buf.readInt16BE(o), u32 = (o) => buf.readUInt32BE(o);
  const tables = {};
  const n = u16(4);
  for (let i = 0; i < n; i++) {
    const o = 12 + 16 * i;
    tables[buf.toString('latin1', o, o + 4)] = { off: u32(o + 8), len: u32(o + 12) };
  }
  for (const t of ['head', 'hhea', 'maxp', 'hmtx', 'loca', 'glyf', 'cmap']) if (!tables[t]) throw Error('Phông thiếu bảng ' + t);
  const head = tables.head.off, hhea = tables.hhea.off;
  const upm = u16(head + 18);
  const locFmt = i16(head + 50);
  const bbox = [i16(head + 36), i16(head + 38), i16(head + 40), i16(head + 42)];
  const numGlyphs = u16(tables.maxp.off + 4);
  const nh = u16(hhea + 34);
  let ascent = i16(hhea + 4), descent = i16(hhea + 6), capHeight = Math.round(ascent * 0.7);
  if (tables['OS/2'] && tables['OS/2'].len >= 90) {
    const os2 = tables['OS/2'].off;
    if (u16(os2) >= 2) capHeight = i16(os2 + 88);
  }
  const italicAngle = tables.post ? buf.readInt32BE(tables.post.off + 4) / 65536 : 0;
  const loca = new Array(numGlyphs + 1);
  for (let g = 0; g <= numGlyphs; g++) loca[g] = locFmt ? u32(tables.loca.off + 4 * g) : u16(tables.loca.off + 2 * g) * 2;
  const adv = (g) => u16(tables.hmtx.off + 4 * Math.min(g, nh - 1));

  // cmap: ưu tiên (3,10) định dạng 12, rồi (3,1)/(0,x) định dạng 4
  const cm = tables.cmap.off;
  let sub4 = -1, sub12 = -1;
  for (let i = 0, k = u16(cm + 2); i < k; i++) {
    const pid = u16(cm + 4 + 8 * i), eid = u16(cm + 6 + 8 * i), off = cm + u32(cm + 8 + 8 * i);
    const fmt = u16(off);
    if (fmt === 12 && (pid === 3 || pid === 0)) sub12 = off;
    if (fmt === 4 && ((pid === 3 && eid === 1) || pid === 0) && sub4 < 0) sub4 = off;
  }
  const cache = new Map();
  function gidOf(cp) {
    if (cache.has(cp)) return cache.get(cp);
    let g = 0;
    if (sub12 >= 0) {
      const ng = u32(sub12 + 12);
      let lo = 0, hi = ng - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1, o = sub12 + 16 + 12 * mid;
        const s = u32(o), e = u32(o + 4);
        if (cp < s) hi = mid - 1; else if (cp > e) lo = mid + 1; else { g = u32(o + 8) + cp - s; break; }
      }
    } else if (sub4 >= 0 && cp <= 0xffff) {
      const segX2 = u16(sub4 + 6), ends = sub4 + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ros = deltas + segX2;
      for (let i = 0; i < segX2; i += 2) {
        if (u16(ends + i) < cp) continue;
        const st = u16(starts + i);
        if (st > cp) break;
        const d = u16(deltas + i), ro = u16(ros + i);
        if (!ro) g = (cp + d) & 0xffff;
        else { const gg = u16(ros + i + ro + 2 * (cp - st)); g = gg ? (gg + d) & 0xffff : 0; }
        break;
      }
    }
    if (g >= numGlyphs) g = 0;
    cache.set(cp, g);
    return g;
  }

  // Chữ ghép (composite) cần cả các chữ thành phần
  function components(g) {
    const s = tables.glyf.off + loca[g], e = tables.glyf.off + loca[g + 1];
    if (e - s < 10 || i16(s) >= 0) return [];
    const out = [];
    let p = s + 10, flags;
    do {
      flags = u16(p); out.push(u16(p + 2)); p += 4;
      p += flags & 1 ? 4 : 2;
      if (flags & 8) p += 2; else if (flags & 0x40) p += 4; else if (flags & 0x80) p += 8;
    } while (flags & 0x20 && p < e);
    return out;
  }

  function subset(used) {
    const keep = new Set([0, ...used]);
    const stack = [...keep];
    while (stack.length) for (const c of components(stack.pop())) if (c < numGlyphs && !keep.has(c)) { keep.add(c); stack.push(c); }
    const parts = [];
    const newLoca = Buffer.alloc(4 * (numGlyphs + 1));
    let pos = 0;
    for (let g = 0; g < numGlyphs; g++) {
      newLoca.writeUInt32BE(pos, 4 * g);
      if (!keep.has(g)) continue;
      const d = buf.subarray(tables.glyf.off + loca[g], tables.glyf.off + loca[g + 1]);
      parts.push(d); pos += d.length;
      const pad = (4 - (d.length % 4)) % 4;
      if (pad) { parts.push(Buffer.alloc(pad)); pos += pad; }
    }
    newLoca.writeUInt32BE(pos, 4 * numGlyphs);
    const glyf = Buffer.concat(parts);
    const headT = Buffer.from(buf.subarray(head, head + tables.head.len));
    headT.writeUInt32BE(0, 8); // checkSumAdjustment
    headT.writeInt16BE(1, 50); // loca dạng dài
    const out = { head: headT, hhea: buf.subarray(hhea, hhea + tables.hhea.len), maxp: buf.subarray(tables.maxp.off, tables.maxp.off + tables.maxp.len),
      hmtx: buf.subarray(tables.hmtx.off, tables.hmtx.off + tables.hmtx.len), loca: newLoca, glyf };
    for (const t of ['cvt ', 'fpgm', 'prep', 'OS/2']) if (tables[t]) out[t] = buf.subarray(tables[t].off, tables[t].off + tables[t].len);
    if (tables.post) { const p = Buffer.from(buf.subarray(tables.post.off, tables.post.off + 32)); p.writeUInt32BE(0x00030000, 0); out.post = p; }
    return buildSfnt(out);
  }

  return { upm, bbox, ascent, descent, capHeight, italicAngle, numGlyphs, gidOf, adv, subset };
}

function checksum(b) {
  let s = 0;
  const p = Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  for (let i = 0; i < p.length; i += 4) s = (s + p.readUInt32BE(i)) >>> 0;
  return s;
}
function buildSfnt(tables) {
  const tags = Object.keys(tables).sort();
  const n = tags.length;
  let es = 0; while ((1 << (es + 1)) <= n) es++;
  const hdr = Buffer.alloc(12 + 16 * n);
  hdr.writeUInt32BE(0x00010000, 0); hdr.writeUInt16BE(n, 4);
  hdr.writeUInt16BE((1 << es) * 16, 6); hdr.writeUInt16BE(es, 8); hdr.writeUInt16BE(n * 16 - (1 << es) * 16, 10);
  const bodies = [];
  let off = hdr.length;
  tags.forEach((t, i) => {
    const d = tables[t];
    const o = 12 + 16 * i;
    hdr.write(t, o, 4, 'latin1');
    hdr.writeUInt32BE(checksum(d), o + 4); hdr.writeUInt32BE(off, o + 8); hdr.writeUInt32BE(d.length, o + 12);
    const pad = (4 - (d.length % 4)) % 4;
    bodies.push(d, Buffer.alloc(pad)); off += d.length + pad;
  });
  return Buffer.concat([hdr, ...bodies]);
}
