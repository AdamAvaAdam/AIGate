// Kiểm tra nối giao diện không cần trình duyệt: mọi nút trong Quản trị → Giao việc và trang Việc hôm nay đều có hàm bấm,
// mọi ô lọc đều được đọc, mọi hàm sl…/ca… được gọi đều có định nghĩa. (0.46.1: sót nút "Giao khách đã tick" và ô tìm khách.)
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');

// Lấy phần HTML của một khối theo id, đếm thẻ div/section lồng nhau
function block(id) {
  const i = html.indexOf(`id="${id}"`); assert.ok(i > 0, 'không thấy khối ' + id);
  const start = html.lastIndexOf('<', i), tag = html.slice(start + 1).match(/^\w+/)[0];
  const re = new RegExp(`<${tag}\\b|</${tag}>`, 'g'); re.lastIndex = start; let depth = 0, m;
  while ((m = re.exec(html))) { depth += m[0].startsWith('</') ? -1 : 1; if (!depth) return html.slice(start, re.lastIndex); }
  throw Error('khối không đóng: ' + id);
}

const problems = [];
for (const sec of ['t-calls', 'v-calls']) {
  const part = block(sec);
  for (const m of part.matchAll(/<(button|select|input|textarea)\b[^>]*\bid="([\w-]+)"/g)) {
    const [, tag, id] = m;
    const used = js.includes(`'#${id}'`) || js.includes(`"#${id}"`);
    if (!used) { problems.push(`${sec}: #${id} không được app.js dùng tới`); continue; }
    if (tag === 'button' && !new RegExp(`['"]#${id}['"]\\)\\.(onclick|addEventListener)`).test(js)) problems.push(`${sec}: nút #${id} chưa có hàm bấm`);
  }
}
const BUILTIN = new Set(['toLowerCase', 'toUpperCase', 'toLocaleLowerCase', 'toLocaleUpperCase', 'setPointerCapture', 'releasePointerCapture']);
// Nút Việc hôm nay ở đầu khung chat (0.47.1)
if (!/['"]#gv-head['"]\)\.onclick/.test(js) || !html.includes('id="gv-head"')) problems.push('nút #gv-head ở đầu khung chat chưa có hoặc chưa có hàm bấm');
const called = new Set([...js.matchAll(/(?<![.\w])((?:sl|ca)[A-Z]\w*|\w+(?:Sl|Ca)[A-Z]?\w*)\s*\(/g)].map((m) => m[1]).filter((f) => !BUILTIN.has(f)));
for (const f of called) if (!new RegExp(`(function\\s+${f}\\b|\\b(const|let|var)\\s+${f}\\s*=|\\b${f}\\s*=\\s*(async\\s*)?\\()`).test(js)) problems.push(`hàm ${f} được gọi nhưng chưa định nghĩa`);
assert.deepEqual(problems, [], problems.join('\n'));
console.log(`✓ nối giao diện Giao việc: đủ hàm bấm cho các nút, ô lọc được đọc, ${called.size} hàm sl…/ca… đều có định nghĩa`);
