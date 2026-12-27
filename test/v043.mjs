// 0.43.0: giao diện kính kiểu liquid glass. Kiểm tĩnh (không cần trình duyệt): index.html, glass.css, server.mjs.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'public/glass.css'), 'utf8');
const srv = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8');

// 1) index.html bật kính và nạp glass.css SAU style.css (để luật kính thắng)
assert.match(html, /<html lang="vi" class="glass">/);
const a = html.indexOf('href="/style.css"'), b = html.indexOf('href="/glass.css"');
assert.ok(a > 0 && b > a, 'glass.css nạp sau style.css');

// 2) Máy chủ phục vụ /glass.css, không lưu đệm (cập nhật là thấy ngay)
assert.match(srv, /p === '\/glass\.css'\) return send\(res, 200, page\('glass\.css'\), \{ 'Content-Type': 'text\/css; charset=utf-8', 'Cache-Control': 'no-store' \}\)/);

// 3) Mọi luật trong glass.css đều nằm dưới html.glass (bỏ class là về giao diện cũ)
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const selectors = [];
const walk = (s) => {
  let i = 0;
  while (i < s.length) {
    const open = s.indexOf('{', i); if (open < 0) break;
    const head = s.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < s.length && depth) { if (s[j] === '{') depth++; else if (s[j] === '}') depth--; j++; }
    const body = s.slice(open + 1, j - 1);
    if (head.startsWith('@media') || head.startsWith('@supports')) walk(body); else if (head) selectors.push(head);
    i = j;
  }
};
walk(noComments);
assert.ok(selectors.length > 50);
for (const sel of selectors) for (const one of sel.split(',')) assert.ok(one.trim().startsWith('html.glass'), 'luật ngoài html.glass: ' + one.trim());

// 4) Chỉ mảng lớn mới làm mờ nền (nhẹ cho Android): thẻ gợi ý, ô số liệu, tin nhắn không có backdrop-filter
const blurred = [];
for (const m of noComments.matchAll(/([^{}]+)\{([^{}]*backdrop-filter:(?!none)[^{}]*)\}/g)) blurred.push(...m[1].split(',').map((x) => x.trim()));
for (const bad of ['.chip', '.dt', '.msg', '.conv', '.rp-item', '.mk-hint']) assert.ok(!blurred.some((s) => s.endsWith(bad) || s.includes(bad + ' ') || s.includes(bad + ':')), 'không làm mờ ' + bad);
assert.ok(blurred.includes('html.glass .side') && blurred.includes('html.glass .composer .box'), 'thanh trái và ô gõ làm mờ');

// 5) Có dự phòng: trình duyệt không làm mờ được, và máy bật giảm độ trong suốt
assert.match(css, /@supports not \(\(-webkit-backdrop-filter:blur\(1px\)\) or \(backdrop-filter:blur\(1px\)\)\)/);
assert.match(css, /@media \(prefers-reduced-transparency:reduce\)/);
// có cả -webkit- cho Safari/iPhone
assert.match(css, /-webkit-backdrop-filter:var\(--blur\)/);

// 6) Quản trị chừa thêm chỗ cho khung đầu cách mép, chữ có quầng để đọc rõ
assert.match(css, /padding-top:calc\(var\(--adm-hh,200px\) \+ 18px\)/);
assert.match(css, /--txt-halo:/);
console.log('v043 OK');
