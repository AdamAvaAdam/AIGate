// 0.42.0: trang Quản trị gom 12 mục thành 5 nhóm; nút về trang trò chuyện đứng cố định, không luật CSS chung nào xóa được nền nút.
// Kiểm tĩnh (không cần trình duyệt): đọc index.html, style.css, app.js.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');

// 1) 0.42.1: nút quay lại có chỗ riêng ở hàng trên cùng của khung đầu (không đứng đè lên hàng nhóm như 0.42.0)
const adm = html.slice(html.indexOf('<section id="v-admin"'), html.indexOf('<div class="admin-body">', html.indexOf('<section id="v-admin"')));
const back = adm.indexOf('id="btn-back"'), top = adm.indexOf('<div class="ad-top">'), grp = adm.indexOf('<nav class="ad-groups"');
assert.ok(back > 0 && top > 0 && grp > 0, 'có nút quay lại, hàng trên cùng, hàng nhóm');
assert.ok(top < back && back < grp, 'nút quay lại nằm trong hàng trên cùng, trước hàng nhóm');
assert.ok(!/ad-back-sp/.test(adm), 'không còn chỗ trống giả cho nút đứng đè');

// 2) Đủ 12 mục, mỗi mục thuộc đúng nhóm đã thống nhất; 5 nhóm có biểu tượng
const want = {
  't-dash': 'g-dash',
  't-users': 'g-people', 't-org': 'g-people', 't-zalo': 'g-people', 't-calls': 'g-people',
  't-kb': 'g-data', 't-stock': 'g-data', 't-wx': 'g-data',
  't-market': 'g-market', 't-promo': 'g-market',
  't-usage': 'g-sys', 't-key': 'g-sys', 't-sys': 'g-sys',
};
const tabs = [...adm.matchAll(/<button data-tab="([^"]+)" data-grp="([^"]+)"/g)].map((m) => [m[1], m[2]]);
assert.deepEqual(Object.fromEntries(tabs), want);
assert.equal(tabs.length, 13); // 0.45.0 thêm Giao việc
const groups = [...adm.matchAll(/<button type="button" data-grp="([^"]+)"><svg/g)].map((m) => m[1]);
assert.deepEqual(groups, ['g-dash', 'g-people', 'g-data', 'g-market', 'g-sys']);
// mỗi mục có khung nội dung tương ứng
for (const t of Object.keys(want)) assert.ok(html.includes(`id="${t}"`), 'có khung ' + t);
// vai trò nào cũng chỉ thấy mục có trong TABS_FOR (máy chủ chặn y như cũ)
const tf = js.match(/const TABS_FOR = (\{[^\n]+\});/)[1];
const TABS_FOR = Function(`return ${tf}`)();
for (const list of Object.values(TABS_FOR)) for (const t of list) assert.ok(want[t], 'mục ' + t + ' có nhóm');

// 3) CSS: luật của nút quay lại thắng mọi luật .btn chung về nền (lỗi 0.34–0.41: "#v-admin .btn{background:transparent}" viết sau xóa nền)
const spec = (sel) => {
  const s = sel.replace(/:not\(([^)]*)\)/g, ' $1 ').replace(/::?[a-z-]+(\([^)]*\))?/g, (m) => (m.startsWith('::') ? ' x ' : ' .p '));
  return [(s.match(/#[\w-]+/g) || []).length, (s.match(/\.[\w-]+|\[[^\]]+\]/g) || []).length, (s.replace(/[#.][\w-]+|\[[^\]]+\]/g, ' ').match(/(^|[\s>+~])[a-z][\w-]*/gi) || []).length];
};
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const rules = []; // [selector, body, index], bỏ qua các luật trong @media (chỉ đổi kích thước)
let cssTop = css.replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length)).replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, (m) => ' '.repeat(m.length));
for (const m of cssTop.matchAll(/([^{}]+)\{([^{}]*)\}/g)) for (const sel of m[1].split(',')) rules.push([sel.trim(), m[2], m.index]);
const mine = rules.find(([s, b]) => s === '#v-admin .btn.ad-back' && /background:var\(--accent\)/.test(b));
assert.ok(mine, 'nút quay lại có nền màu nhấn');
assert.doesNotMatch(mine[1], /position:fixed/, 'nút không đứng đè (nằm trong hàng của khung đầu)');
const headRule = rules.find(([s, b]) => s === '#v-admin .admin-head' && /position:fixed/.test(b));
assert.ok(headRule, 'khung đầu cố định với màn hình, cuộn vẫn thấy nút');
assert.ok(rules.some(([s, b]) => s === '#v-admin' && /padding-top:var\(--adm-hh/.test(b)), 'phần dưới chừa chỗ cho khung đầu');
assert.match(js, /--adm-hh/);
// mọi luật có thể chạm nút (chứa .btn hoặc .ad-back, không loại .ad-back) mà đặt background: phải yếu hơn, hoặc ngang mà viết trước
const touches = (s) => /(^|\s)(#v-admin\s+)?\.btn(?![\w-])(?!\.(primary|block))(?!:disabled)/.test(s) && !/:hover|:not\(\.ad-back\)/.test(s);
for (const [s, b, i] of rules) {
  if (s === mine[0] || !/(^|;)\s*background(-color)?:/.test(b) || !touches(s)) continue;
  const c = cmp(spec(s), spec(mine[0]));
  assert.ok(c < 0 || (c === 0 && i < mine[2]), `luật "${s}" không được đè nền nút quay lại`);
}

// 4) Nhớ mục mở lần trước
assert.match(js, /const ADM_NAV = 'aig-adm-nav'/);
assert.match(js, /admLoad\(\)\.tab/);
console.log('v042 OK');
