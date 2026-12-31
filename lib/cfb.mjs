// 0.49.0: đọc file "Compound File" của Office đời cũ (.xls, .doc, .ppt 97–2003), chỉ dùng thư viện có sẵn của Node.
// Trả về Map tên luồng (stream) → Buffer, chỉ các luồng ở thư mục gốc (đủ cho Workbook/Book, WordDocument, 0Table/1Table).
const FREE = 0xffffffff, END = 0xfffffffe;

export function isCfb(buf) {
  return buf.length >= 512 && buf.readUInt32LE(0) === 0xe011cfd0 && buf.readUInt32LE(4) === 0xe11ab1a1;
}

export function readCfb(buf) {
  if (!isCfb(buf)) throw new Error('Không phải file Office đời cũ hợp lệ');
  const ssz = 1 << buf.readUInt16LE(0x1e);
  const msz = 1 << buf.readUInt16LE(0x20);
  const nFat = buf.readUInt32LE(0x2c);
  const dirStart = buf.readUInt32LE(0x30);
  const cutoff = buf.readUInt32LE(0x38) || 4096;
  const miniFatStart = buf.readUInt32LE(0x3c);
  let difatNext = buf.readUInt32LE(0x44);
  const nDifat = buf.readUInt32LE(0x48);
  if (ssz !== 512 && ssz !== 4096) throw new Error('Cỡ sector lạ');
  const sec = (id) => {
    const off = (id + 1) * ssz;
    if (off + ssz > buf.length + ssz) throw new Error('File bị hỏng (sector ngoài file)');
    return buf.subarray(off, Math.min(off + ssz, buf.length));
  };
  // Danh sách sector chứa bảng FAT
  const fatSecs = [];
  for (let i = 0; i < 109 && fatSecs.length < nFat; i++) { const v = buf.readUInt32LE(0x4c + i * 4); if (v !== FREE) fatSecs.push(v); }
  for (let k = 0; k < nDifat && difatNext !== END && difatNext !== FREE && fatSecs.length < nFat; k++) {
    const s = sec(difatNext);
    for (let i = 0; i < ssz / 4 - 1 && fatSecs.length < nFat; i++) { const v = s.readUInt32LE(i * 4); if (v !== FREE) fatSecs.push(v); }
    difatNext = s.readUInt32LE(ssz - 4);
  }
  const fat = [];
  for (const id of fatSecs) { const s = sec(id); for (let i = 0; i + 4 <= s.length; i += 4) fat.push(s.readUInt32LE(i)); }
  const chain = (start, table, limit) => {
    const out = [];
    let id = start;
    const seen = new Set();
    while (id !== END && id !== FREE && id < table.length && out.length < limit) {
      if (seen.has(id)) throw new Error('File bị hỏng (vòng lặp sector)');
      seen.add(id); out.push(id); id = table[id];
    }
    return out;
  };
  const readChain = (start, size) => {
    const ids = chain(start, fat, Math.ceil((size || buf.length) / ssz) + 1);
    const b = Buffer.concat(ids.map(sec));
    return size !== undefined ? b.subarray(0, size) : b;
  };
  const dir = readChain(dirStart);
  const entries = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nlen = dir.readUInt16LE(o + 0x40);
    const type = dir[o + 0x42];
    if (!type) { entries.push(null); continue; }
    const name = dir.subarray(o, o + Math.max(0, nlen - 2)).toString('utf16le');
    entries.push({ name, type, left: dir.readUInt32LE(o + 0x44), right: dir.readUInt32LE(o + 0x48), child: dir.readUInt32LE(o + 0x4c), start: dir.readUInt32LE(o + 0x74), size: dir.readUInt32LE(o + 0x78) });
  }
  const root = entries[0];
  if (!root || root.type !== 5) throw new Error('File bị hỏng (thiếu thư mục gốc)');
  const ministream = root.size ? readChain(root.start, root.size) : Buffer.alloc(0);
  const miniFat = [];
  if (miniFatStart !== END && miniFatStart !== FREE) { const b = readChain(miniFatStart); for (let i = 0; i + 4 <= b.length; i += 4) miniFat.push(b.readUInt32LE(i)); }
  const readMini = (start, size) => {
    const ids = chain(start, miniFat, Math.ceil(size / msz) + 1);
    return Buffer.concat(ids.map((id) => ministream.subarray(id * msz, id * msz + msz))).subarray(0, size);
  };
  // Duyệt cây con của thư mục gốc
  const out = new Map();
  const stack = [root.child];
  const seen = new Set();
  while (stack.length) {
    const i = stack.pop();
    if (i === FREE || i >= entries.length || seen.has(i)) continue;
    seen.add(i);
    const e = entries[i];
    if (!e) continue;
    stack.push(e.left, e.right);
    if (e.type === 2) out.set(e.name, e.size < cutoff ? readMini(e.start, e.size) : readChain(e.start, e.size));
  }
  return out;
}
