// Tìm khách (0.27.0): ô tìm trong Sổ tay khách tìm theo từng chữ (không cần liền, không cần dấu) và theo số điện thoại
// bất kể cách viết (dấu cách, chấm, +84); công cụ tra_khach của AI cũng tìm được theo số điện thoại.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Customers } from '../lib/customers.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-custsearch-'));

// --- tìm trên giao diện: lấy đúng hàm custMatch trong public/app.js ---
const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const looseSrc = /const looseJs = [^\n]+/.exec(app)[0];
const fnSrc = /function custMatch\([\s\S]*?\n}\n/.exec(app)[0];
const CU = { fields: [['khu_vuc', 'Khu vực'], ['lien_he', 'Người liên hệ, số điện thoại'], ['hay_lay', 'Hay lấy hàng gì']] };
const custMatch = new Function('CU', `${looseSrc}\n${fnSrc}\nreturn custMatch;`)(CU);
const c1 = { name: 'Điện máy Bình Minh', khu_vuc: 'Diễn Châu, Nghệ An', lien_he: 'Chị Hoa 0912 345 678', hay_lay: 'tủ đông 2 cánh', log: [{ at: 1, text: 'Hẹn thứ Sáu chốt đơn máy giặt' }] };
const c2 = { name: 'Cửa hàng Hòa Phát', lien_he: 'anh Tùng 0988.111.222', log: [] };
const hit = (q) => [c1, c2].filter((c) => custMatch(c, q)).map((c) => c.name);
assert.deepEqual(hit('binh minh'), ['Điện máy Bình Minh'], 'không dấu');
assert.deepEqual(hit('Bình Minh Diễn Châu'), ['Điện máy Bình Minh'], 'nhiều chữ, không cần liền nhau');
assert.deepEqual(hit('0912345678'), ['Điện máy Bình Minh'], 'số gõ liền khớp số có dấu cách');
assert.deepEqual(hit('0912 345 678'), ['Điện máy Bình Minh']);
assert.deepEqual(hit('+84 912 345 678'), ['Điện máy Bình Minh'], '+84');
assert.deepEqual(hit('0988111222'), ['Cửa hàng Hòa Phát'], 'số có dấu chấm');
assert.deepEqual(hit('345678'), ['Điện máy Bình Minh'], 'đuôi số');
assert.deepEqual(hit('may giat'), ['Điện máy Bình Minh'], 'tìm trong nhật ký');
assert.deepEqual(hit('tủ đông 2 cánh'), ['Điện máy Bình Minh'], 'chữ số ngắn vẫn tìm như chữ');
assert.deepEqual(hit('0912999999'), [], 'số khác không khớp');
assert.deepEqual(hit('Hòa Phát Diễn Châu'), [], 'mọi chữ đều phải có');
console.log('✓ ô tìm sổ tay: không dấu, nhiều chữ, số điện thoại mọi kiểu viết, nhật ký');

// --- AI tra_khach theo số điện thoại ---
const c = new Customers(path.join(tmp, 'lib'));
c.upsert('x', { name: 'Điện máy Bình Minh', fields: { lien_he: 'Chị Hoa 0912 345 678' } });
c.upsert('x', { name: 'Hòa Phát', fields: { lien_he: 'anh Tùng 0988.111.222' } });
assert.equal(c.search('x', '0912345678')[0]?.name, 'Điện máy Bình Minh');
assert.equal(c.search('x', '+84 988 111 222')[0]?.name, 'Hòa Phát');
assert.equal(c.search('x', '0912999999').length, 0);
assert.equal(c.search('x', 'Bình Minh')[0]?.name, 'Điện máy Bình Minh', 'tìm theo tên vẫn như cũ');
console.log('✓ AI tra sổ tay theo số điện thoại');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('TẤT CẢ ĐẠT (tìm khách)');
