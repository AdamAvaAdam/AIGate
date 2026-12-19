// Kho kiến thức công ty: điều đã duyệt (từ 👎 sửa sai, AI đề xuất, quản trị nhập) + tài liệu gốc (chia đoạn).
// Tìm theo từ khóa không dấu, ưu tiên từ hiếm; chỉ trả đoạn liên quan để AI đọc kèm câu hỏi.
import fs from 'node:fs';
import path from 'node:path';

const loose = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set('cua va la co cho khong duoc nay khi thi voi cac nhung mot em anh chi giup nhe a oi gi nao the nhu ve de tu den trong ngoai bi da dang se rat lai con nua hay hoac neu vi nen ma o tai ra vao len xuong lam viec cai nhieu it moi tung bao gio sao the nao hom nay ngay thang nam'.split(' '));
const words = (s) => [...new Set(loose(s).split(' ').filter((w) => w.length >= 2 && !STOP.has(w)))];
export const SCOPE_ALL = 'Toàn công ty';

// Chia tài liệu thành đoạn ~1.400 ký tự theo đoạn văn, giữ tiêu đề gần nhất làm ngữ cảnh
export function chunkText(text, size = 1400) {
  const paras = String(text || '').replace(/\r/g, '').split(/\n{2,}|\n(?=#|\d+[.)]\s|[-•]\s)/).map((p) => p.trim()).filter(Boolean);
  const out = []; let cur = ''; let head = '';
  for (const p of paras) {
    if (/^#{1,6}\s|^[A-ZĐ0-9][^a-z]{3,80}$/.test(p) && p.length < 120) head = p.replace(/^#+\s*/, '');
    if ((cur + '\n' + p).length > size && cur) { out.push(cur); cur = head && !p.startsWith(head) ? `(${head})\n${p}` : p; }
    else cur = cur ? cur + '\n' + p : p;
    while (cur.length > size * 1.6) { out.push(cur.slice(0, size)); cur = cur.slice(size); }
  }
  if (cur) out.push(cur);
  return out;
}

export class Knowledge {
  constructor(dir) { this.dir = dir; fs.mkdirSync(path.join(dir, 'docs'), { recursive: true }); this.file = path.join(dir, 'items.json'); }
  items() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return []; } }
  saveItems(list) { fs.writeFileSync(this.file + '.tmp', JSON.stringify(list)); fs.renameSync(this.file + '.tmp', this.file); }
  add(it) {
    const list = this.items();
    const text = String(it.text || '').trim().slice(0, 1500);
    if (!text) throw Error('Nội dung trống');
    const dup = list.find((x) => x.status !== 'tu_choi' && loose(x.text) === loose(text));
    if (dup) return dup;
    const item = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, scope: it.scope || SCOPE_ALL, status: it.status || 'cho_duyet', src: it.src || {}, at: Date.now() };
    list.push(item); this.saveItems(list.slice(-5000)); return item;
  }
  update(id, patch) {
    const list = this.items(); const x = list.find((y) => y.id === id); if (!x) return null;
    for (const k of ['text', 'scope', 'status']) if (patch[k] !== undefined) x[k] = String(patch[k]).slice(0, 1500);
    if (patch.by) { x.by = patch.by; x.reviewed = Date.now(); }
    this.saveItems(list); return x;
  }
  // Đổi tên bộ phận: chuyển phạm vi các điều kiến thức và tài liệu gốc của bộ phận cũ sang tên mới. same(scope) → true nếu là bộ phận cũ
  renameScope(same, to) {
    let n = 0;
    const list = this.items(); for (const x of list) if (x.scope !== SCOPE_ALL && same(x.scope)) { x.scope = to; n++; }
    if (n) this.saveItems(list);
    const dir = path.join(this.dir, 'docs');
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      const fp = path.join(dir, f);
      try { const d = JSON.parse(fs.readFileSync(fp, 'utf8')); if (d.scope !== SCOPE_ALL && same(d.scope)) { d.scope = to; fs.writeFileSync(fp + '.tmp', JSON.stringify(d)); fs.renameSync(fp + '.tmp', fp); n++; } } catch {}
    }
    return n;
  }
  remove(id) { const list = this.items(); const n = list.filter((x) => x.id !== id); this.saveItems(n); return n.length !== list.length; }

  docs() { return fs.readdirSync(path.join(this.dir, 'docs')).filter((f) => f.endsWith('.json')).map((f) => { try { const d = JSON.parse(fs.readFileSync(path.join(this.dir, 'docs', f), 'utf8')); return { id: d.id, name: d.name, scope: d.scope, at: d.at, by: d.by, chunks: d.chunks.length, chars: d.chunks.reduce((a, c) => a + c.length, 0) }; } catch { return null; } }).filter(Boolean).sort((a, b) => b.at - a.at); }
  addDoc({ name, scope, text, by }) {
    const chunks = chunkText(text);
    if (!chunks.length) throw Error('Tài liệu không có chữ');
    const d = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: String(name).slice(0, 120), scope: scope || SCOPE_ALL, chunks, at: Date.now(), by };
    fs.writeFileSync(path.join(this.dir, 'docs', d.id + '.json'), JSON.stringify(d));
    return { id: d.id, name: d.name, chunks: chunks.length };
  }
  // Đọc lần lượt mọi đoạn tài liệu gốc (dùng để biết mã hàng nào đã có trong danh mục)
  // canSee (0.27.0): chỉ tài liệu trong phạm vi người hỏi được xem
  eachDocChunk(fn, canSee) {
    for (const f of fs.readdirSync(path.join(this.dir, 'docs'))) {
      if (!f.endsWith('.json')) continue;
      try { const d = JSON.parse(fs.readFileSync(path.join(this.dir, 'docs', f), 'utf8')); if (canSee && !canSee(d.scope)) continue; for (const c of d.chunks) fn(c); } catch {}
    }
  }
  removeDoc(id) { const f = path.join(this.dir, 'docs', String(id).replace(/[^a-z0-9]/gi, '') + '.json'); if (!fs.existsSync(f)) return false; fs.unlinkSync(f); return true; }

  // Tìm điều đã duyệt + đoạn tài liệu trong phạm vi được phép (toàn công ty + bộ phận của người hỏi)
  // 0.28.0: toàn bộ tài liệu gốc trong phạm vi được xem, theo thứ tự cố định (để AI đọc cả danh mục và
  // máy chủ AI giữ được bộ nhớ đệm: cùng tài liệu thì chữ gửi đi giống hệt từng ký tự)
  catalogDocs(canSee) {
    const out = [];
    for (const f of fs.readdirSync(path.join(this.dir, 'docs')).filter((x) => x.endsWith('.json')).sort()) {
      try { const d = JSON.parse(fs.readFileSync(path.join(this.dir, 'docs', f), 'utf8')); if (canSee && !canSee(d.scope)) continue; out.push({ id: d.id, name: d.name, scope: d.scope, at: d.at, chunks: d.chunks }); } catch {}
    }
    return out;
  }

  // skipDocs (0.28.0): AI đã có cả tài liệu gốc thì chỉ tìm trong điều đã duyệt
  search(query, { canSee = (sc) => loose(sc) === loose(SCOPE_ALL), n = 8, minScore = 0, skipDocs = false } = {}) {
    const q = words(query);
    if (!q.length) return [];
    const pool = [];
    for (const x of this.items()) if (x.status === 'da_duyet' && canSee(x.scope)) pool.push({ kind: 'kien_thuc', id: x.id, text: x.text, nguon: 'Kiến thức đã duyệt' + (x.scope !== SCOPE_ALL ? ` (${x.scope})` : '') });
    for (const f of skipDocs ? [] : fs.readdirSync(path.join(this.dir, 'docs'))) {
      if (!f.endsWith('.json')) continue;
      let d; try { d = JSON.parse(fs.readFileSync(path.join(this.dir, 'docs', f), 'utf8')); } catch { continue; }
      if (!canSee(d.scope)) continue;
      d.chunks.forEach((c, i) => pool.push({ kind: 'tai_lieu', id: d.id + '#' + i, text: c, nguon: `Tài liệu "${d.name}", đoạn ${i + 1}/${d.chunks.length}` }));
    }
    if (!pool.length) return [];
    const docWords = pool.map((p) => new Set(loose(p.text).split(' ')));
    const df = Object.fromEntries(q.map((w) => [w, docWords.filter((s) => s.has(w) || [...s].some((x) => x.length > 3 && x.startsWith(w))).length]));
    const N = pool.length;
    const scored = pool.map((p, i) => {
      let s = 0, hit = 0;
      for (const w of q) { const has = docWords[i].has(w); if (has) { hit++; s += Math.log(1 + N / (1 + df[w])); } }
      // thưởng khi khớp cả cụm 2 từ liền nhau
      const lt = ' ' + loose(p.text) + ' ';
      for (let k = 0; k + 1 < q.length; k++) if (lt.includes(` ${q[k]} ${q[k + 1]} `)) s += 1;
      return { ...p, score: hit ? s * (hit / q.length + 0.5) : 0 };
    }).filter((p) => p.score > minScore).sort((a, b) => b.score - a.score);
    return scored.slice(0, n).map(({ kind, id, text, nguon, score }) => ({ kind, id, text, nguon, score: Math.round(score * 100) / 100 }));
  }
}
