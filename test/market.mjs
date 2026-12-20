// Kiểm thử giá đối thủ (0.32.0): đọc robots.txt, tách giá từ trang danh mục, khớp mã mình, so lần trước,
// bảng tin theo quyền (giá của mình chỉ người được xem bảng giá thấy), quản trị bật/tắt, chọn người xem, thu ngay.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { parseRobots, robotsAllows, extractCards, ourIndex, matchOurs, Market, bulletin, isModel } from '../lib/market.mjs';
import { htmlToText } from '../lib/link.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

// ---------- 1) robots.txt ----------
{
  const dmcl = parseRobots('User-agent: *\nDisallow: /public/js/*\nDisallow: /product/*\nDisallow: /api/*\n\nUser-agent: *\nAllow: /\nSitemap: https://x/sitemap.xml');
  assert.ok(robotsAllows(dmcl, 'https://dienmaycholon.com/tu-lanh-toshiba'));
  assert.ok(!robotsAllows(dmcl, 'https://dienmaycholon.com/product/123'));
  assert.ok(!robotsAllows(dmcl, 'https://dienmaycholon.com/api/product/1'));
  assert.ok(!robotsAllows(parseRobots('User-agent: *\nDisallow: /'), 'https://a.vn/x'));
  assert.ok(robotsAllows(parseRobots('User-agent: *\nDisallow:'), 'https://a.vn/x'), 'Disallow trống = cho phép');
  assert.ok(!robotsAllows(parseRobots('User-agent: AIGate\nDisallow: /\n\nUser-agent: *\nAllow: /'), 'https://a.vn/x'), 'nhóm riêng cho AIGate thắng nhóm *');
  assert.ok(!robotsAllows(parseRobots('User-agent: *\nDisallow: /*t=\n'), 'https://fpt.vn/may-giat?sort=1'));
  assert.ok(robotsAllows(parseRobots('User-agent: *\nDisallow: /*t=\n'), 'https://fpt.vn/may-giat/may-giat-sharp'));
  assert.ok(robotsAllows(parseRobots('User-agent: *\nDisallow: /tu-lanh\nAllow: /tu-lanh-toshiba'), 'https://a.vn/tu-lanh-toshiba'), 'luật dài hơn thắng');
  assert.ok(!robotsAllows(parseRobots('User-agent: *\nDisallow: /*.pdf$'), 'https://a.vn/a.pdf'));
  assert.ok(robotsAllows(parseRobots('User-agent: *\nDisallow: /*.pdf$'), 'https://a.vn/a.pdf?x=1'));
  assert.equal(parseRobots('User-agent: *\nCrawl-delay: 12\nDisallow: /cart').delay, 12);
  assert.ok(robotsAllows(parseRobots('User-agent: Googlebot\nDisallow: /'), 'https://a.vn/x'), 'luật cho bot khác không áp cho mình');
}

const DETAIL = {
  '/sp/tu-lanh-toshiba-grrf677wipgv22xk': ['Tủ Lạnh Toshiba Inverter 515 Lít GR-RF677WI-PGV(22)-XK', '<div>15.660.000₫ -13% 17.990.000 ₫</div>'],
  '/sp/tu-dong-sanaky-360l': ['Tủ đông Sanaky 270L Inverter VH-3699A3', '<div>7.990.000 ₫ 9.500.000 ₫ -15%</div>'],
  '/may-giat/may-giat-panasonic-naf100a9drv': ['Máy giặt Panasonic 10 kg NA-F100A9DRV', '<div>Giá bán: 6.290.000đ</div><div>7.990.000đ -21%</div>'],
};
const detailHtml = (p) => DETAIL[p] && `<html><body><main><h1>${DETAIL[p][0]}</h1>${DETAIL[p][1]}${'<p>Mô tả. </p>'.repeat(40)}</main></body></html>`;

// ---------- 2) tách giá ----------
const PAGE_A = `<html><body><main><div class="list">
<div class="card"><span>Trả Chậm 0%</span> | <span>Trả trước 0Đ</span> <a href="/sp/tu-lanh-toshiba-grrf677wipgv22xk"><h3>Tủ Lạnh Toshiba Inverter 515 Lít GR-RF677WI-PGV(22)-XK</h3></a><div><b>15.660.000₫</b> <span>-13%</span> <s>17.990.000 ₫</s></div><div>Quà 13,500,000đ</div><div>5 • Đã bán 6.7k</div></div>
<div class="card"><h3>Tủ Lạnh Toshiba Inverter 271 Lít GR-RT349WE-PMV(68)</h3><div>X.XXX.000 ₫</div><div>Gọi 19002628 để nhận giá sốc</div><div>Quà 12,400,000đ</div></div>
<div class="card"><a href="/sp/tu-dong-sanaky-360l" title="Tủ đông Sanaky 270L Inverter VH-3699A3"><h3>Tủ đông Sanaky 270L Inverter VH-3699A3</h3></a><div><b>7.990.000 ₫</b> <s>9.500.000 ₫</s> <i>-15%</i></div><div>Tặng quà đến 499.000đ</div></div>
<div class="card"><h3>Tủ đông Kangaroo 252 lít KGFZ400NC2</h3><div><b>7.490.000 ₫</b> <s>11.990.000 ₫</s> <i>-37%</i></div></div>
<div class="card"><a href="/may-giat/may-giat-panasonic-naf100a9drv"><img alt="Máy giặt"></a><h3>Máy giặt Panasonic 10 kg NA-F100A9DRV</h3><div>5.590.000đ</div><div>-30%</div><div>7.990.000đ</div><div>Trả góp 0% chỉ 465.000đ/tháng</div></div>
${'<p>Mô tả danh mục dài cho đủ chữ. </p>'.repeat(30)}
<table><tr><td>GR-RF677WI-PGV(22)-XK</td><td>515L</td><td>17.990.000đ</td></tr></table>
</div></main></body></html>`;
{
  const cards = extractCards(htmlToText(PAGE_A).text);
  const by = Object.fromEntries(cards.map((c) => [c.model, c]));
  assert.equal(cards.length, 4, JSON.stringify(cards));
  assert.deepEqual([by['GR-RF677WI-PGV(22)-XK'].price, by['GR-RF677WI-PGV(22)-XK'].old, by['GR-RF677WI-PGV(22)-XK'].pct], [15660000, 17990000, 13], 'quà tặng và bảng giá cuối trang không lẫn vào');
  assert.match(by['GR-RF677WI-PGV(22)-XK'].name, /^Tủ Lạnh Toshiba Inverter 515 Lít/);
  assert.ok(!by['GR-RT349WE-PMV(68)'], 'mã ẩn giá (gọi để nhận giá) thì bỏ');
  assert.equal(by['VH-3699A3'].pct, 15); assert.equal(by.KGFZ400NC2.pct, 37, 'ưu tiên % trang ghi');
  assert.deepEqual([by['NA-F100A9DRV'].price, by['NA-F100A9DRV'].old], [5590000, 7990000], 'giá gạch đứng trước giá bán vẫn đúng; tiền góp tháng không lẫn');
  for (const t of ['10KG', '515L', '12000BTU', '2026', 'R32', '19002628']) assert.ok(!isModel(t), t);
  for (const t of ['VH-3699A3', 'GR-RT416WE-PMV(58)-MM', 'EWF9023P5WC', 'NA-V10FA1LVT']) assert.ok(isModel(t), t);
}

// ---------- 2b) FPT Shop 20/12: "Giảm 1.800.000đ" (số tiền giảm) từng bị lấy làm giá bán ----------
{
  const fpt = `<html><body><main><div class="list">
<div class="c"><img alt="Noel"><h3>Máy giặt cửa trên Sharp 10 Kg ES-Y100HV-S</h3><p>Phù hợp gia đình 5 - 7 người</p><span>Trả góp 0%</span><a>6.790.000đ-27% 4.990.000đ Giảm 1.800.000đ Còn 00 ngày 00:00:00 Sharp 10 kg ES-Y100HV-S</a><img alt="KM-1126-1617"><p>Giảm ngay 1,000,000đ cho đơn hàng từ 10 triệu khi thanh toán bằng thẻ Nam A Bank JCB</p></div>
<div class="c"><img alt="Sharp Inverter 9 kg ES-FM90CB-DG"><span>Trả góp 0%</span><a>8.890.000đ-27% 6.490.000đ Giảm 2.400.000đ Còn 00 ngày 00:00:00 Sharp Inverter 9 kg ES-FM90CB-DG</a></div>
<div class="c"><h3>Máy giặt cửa trên Sharp 12.5 kg ES-TM125CN-BK</h3><a>8.790.000đ-38% 5.490.000đ Giảm 3.300.000đ</a></div>
${'<p>Chữ thêm cho đủ dài. </p>'.repeat(30)}</div></main></body></html>`;
  const by = Object.fromEntries(extractCards(htmlToText(fpt).text).map((c) => [c.model, c]));
  assert.deepEqual([by['ES-Y100HV-S'].price, by['ES-Y100HV-S'].old, by['ES-Y100HV-S'].pct, !!by['ES-Y100HV-S'].doubt], [4990000, 6790000, 27, false]);
  assert.deepEqual([by['ES-FM90CB-DG'].price, by['ES-FM90CB-DG'].pct], [6490000, 27]);
  assert.doesNotMatch(by['ES-FM90CB-DG'].name, /\[ảnh|\]/, 'không lẫn chữ [ảnh: vào tên');
  assert.deepEqual([by['ES-TM125CN-BK'].price, by['ES-TM125CN-BK'].pct], [5490000, 38]);
  // Phong Vũ: "TIẾT KIỆM 3.500.000 ₫" đứng trước tên
  const pv = extractCards(htmlToText('<main><div><div>Máy giặt Toshiba Inverter 12 kg AW-DK1300KV(SG) TIẾT KIỆM 3.500.000 ₫</div><div>Toshiba</div><div>Máy giặt Toshiba Inverter 12 kg AW-DK1300KV(SG) 7.290.000 ₫ 10.790.000 ₫ -32%</div></div>' + '<p>Chữ thêm cho đủ dài. </p>'.repeat(30) + '</main>').text);
  assert.deepEqual([pv[0].price, pv[0].old, pv[0].pct], [7290000, 10790000, 32]);
  // không có chữ "Giảm" vẫn bỏ được số tiền giảm vì bằng giá gạch − giá bán
  const c2 = extractCards('Máy giặt Sharp ES-Y100HV-S 6.790.000đ 4.990.000đ 1.800.000đ');
  assert.equal(c2[0].price, 4990000);
  // % trang ghi không khớp và không cặp giá nào khớp → nghi sai; giảm từ 60% → nghi sai, bảng tin ẩn
  assert.equal(extractCards('Tủ lạnh Toshiba GR-RT416WE-PMV(58)-MM 3.000.000đ -22% 8.990.000đ')[0].doubt, true);
  const b = bulletin({ id: '1', at: 1, verifyMode: true, items: [{ siteName: 'X', model: 'A1B2C3', name: 'n', price: 1800000, old: 6790000, pct: 73, verified: true }, { siteName: 'X', model: 'D4E5F6', name: 'n', price: 4990000, old: 6790000, pct: 27, verified: true }, { siteName: 'X', model: 'G7H8I9', name: 'n', price: 4990000, old: 6790000, pct: 27 }] }, { deepPct: 20 });
  assert.equal(bulletin({ id: '0', at: 1, items: [{ siteName: 'X', model: 'D4E5F6', price: 1, pct: 30 }] }), null, 'bản thu cũ chưa đối chiếu thì không hiện');
  assert.deepEqual(b.deep.map((x) => x.model), ['D4E5F6']); assert.equal(b.hidden, 2, 'giảm từ 60% và mã chưa đối chiếu trang sản phẩm đều bị ẩn');
}

// ---------- 3) khớp mã mình ----------
{
  const idx = ourIndex([{ code: 'TOSTLRF677WI', name: 'Tủ lạnh Toshiba GR-RF677WI-PGV(22)-XK' }],
    [{ code: 'SANVH3699A3', name: 'Tủ đông Sanaky VH-3699A3', model: 'VH-3699A3', lines: [{ gia: '9.500.000', gia_sau_giam: '9.000.000' }] }]);
  assert.equal(matchOurs(idx, 'VH-3699A3').price, 9000000);
  assert.equal(matchOurs(idx, 'GR-RF677WI-PGV(22)-XK').code, 'TOSTLRF677WI');
  assert.equal(matchOurs(idx, 'GR-RF677WI-PGV(22)').code, 'TOSTLRF677WI', 'khác phần màu trong ngoặc vẫn khớp');
  assert.equal(matchOurs(idx, 'VH-3699A4K'), null);
  // tên trong bảng tồn viết lệch (thật trong danh mục Việt Tuấn)
  const i2 = ourIndex([{ code: 'TDSAN3699A3', name: 'Tủ đông Sanaky VH - 3699A3' }, { code: 'TOSMGM1000FV', name: 'Máy giặt Toshiba AW-M1000FV ( MK )' }, { code: 'TOSTLRF895WIA', name: 'Tủ lạnh Toshiba GR-RF895WIA-PGV(22)- XK' }, { code: 'TOSTLR677WIMG', name: 'Tủ lạnh Toshiba GR-RF677WI-PMV(06)-MG' }]);
  assert.equal(matchOurs(i2, 'VH-3699A3')?.code, 'TDSAN3699A3'); assert.equal(matchOurs(i2, 'AW-M1000FV(MK)')?.code, 'TOSMGM1000FV');
  assert.equal(matchOurs(i2, 'GR-RF895WIA-PGV(22)-XK')?.code, 'TOSTLRF895WIA');
  assert.equal(matchOurs(i2, 'GR-RF677WI-PGV(22)-XK'), null, 'PGV khác PMV: hai mã khác nhau'); assert.equal(matchOurs(i2, 'VH-3699A3K'), null);
}

// ---------- 4) một lượt thu với trang giả (không mạng) ----------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-mk-'));
  const mk = new Market(dir);
  mk.saveConfig({ pages: 'https://a.vn/tu-dong https://b.vn/cam https://b.vn/mo https://c.vn/x https://www.dienmayxanh.com/tu-lanh-toshiba', deepPct: 20 });
  let t = 1_800_000_000_000; const hits = [];
  const H = (h) => ({ ok: true, text: htmlToText(h).text, html: h });
  const DET = (name, body) => H(`<html><body><main><nav>Trang chủ / Tủ</nav><h1>${name}</h1>${body}<h3>Sản phẩm tương tự</h3><div>Tủ lạnh Toshiba GR-RT416WE-PMV(58)-MM 5.990.000đ 8.990.000đ -33%</div>${'<p>Mô tả. </p>'.repeat(40)}</main></body></html>`);
  const pages = { 'https://a.vn/robots.txt': { ok: true, text: 'User-agent: *\nAllow: /\nDisallow: /cam' }, 'https://a.vn/tu-dong': H(PAGE_A),
    'https://a.vn/sp/tu-lanh-toshiba-grrf677wipgv22xk': DET('Tủ Lạnh Toshiba Inverter 515 Lít GR-RF677WI-PGV(22)-XK', '<div>15.660.000₫ -13% 17.990.000 ₫</div>'),
    'https://a.vn/sp/tu-dong-sanaky-360l': DET('Tủ đông Sanaky 270L Inverter VH-3699A3', '<div>7.990.000 ₫ 9.500.000 ₫ -15%</div><p>Trả góp từ 665.000đ/tháng</p><p>Giảm thêm 5% tối đa 200.000đ khi thanh toán Kredivo</p>'),
    // trang danh sách ghi 5.590.000đ -30%, trang sản phẩm ghi 6.290.000đ -21%: tin trang sản phẩm
    'https://a.vn/may-giat/may-giat-panasonic-naf100a9drv': DET('Máy giặt Panasonic 10 kg NA-F100A9DRV', '<div>Giá bán: 6.290.000đ</div><div>7.990.000đ -21%</div>'),
    'https://b.vn/robots.txt': { ok: true, text: 'User-agent: *\nDisallow: /cam\nCrawl-delay: 9' }, 'https://b.vn/mo': { ok: true, text: 'Không có giá' },
    'https://c.vn/robots.txt': { ok: false, status: 500, error: 'Trang báo lỗi 500.' } };
  const fetchPage = async (u) => { hits.push(u); return pages[u] || { ok: false, status: 404, error: 'Trang không tồn tại (404).' }; };
  const waits = [];
  const ours = ourIndex([], [{ code: 'SANVH3699A3', name: 'Tủ đông Sanaky VH-3699A3', lines: [{ gia: '9.000.000' }] }]);
  const doc = await mk.run({ fetchPage, ours, now: () => t, wait: async (ms) => { waits.push(ms); t += ms; } });
  assert.ok(!hits.includes('https://b.vn/cam'), 'robots chặn thì không tải'); assert.ok(!hits.includes('https://c.vn/x'), 'không đọc được robots thì không tải');
  assert.ok(waits.some((w) => w >= 9000), 'theo Crawl-delay của trang');
  const rep = Object.fromEntries(doc.pages.map((p) => [p.url, p]));
  assert.equal(rep['https://b.vn/cam'].skip, 'robots'); assert.equal(rep['https://c.vn/x'].skip, 'robots'); assert.ok(rep['https://a.vn/tu-dong'].ok);
  assert.match(rep['https://b.vn/mo'].note, /không thấy giá/);
  assert.equal(rep['https://www.dienmayxanh.com/tu-lanh-toshiba'].skip, 'region', 'Điện Máy Xanh đổi giá theo tỉnh: tắt');
  assert.ok(!hits.some((h) => h.includes('dienmayxanh')));
  // chỉ lấy hãng mình bán (Toshiba, Sanaky, Panasonic…) + mã khớp: Kangaroo bị bỏ
  assert.deepEqual(doc.items.map((x) => x.model).sort(), ['GR-RF677WI-PGV(22)-XK', 'NA-F100A9DRV', 'VH-3699A3']);
  const it = Object.fromEntries(doc.items.map((x) => [x.model, x]));
  assert.ok(hits.includes('https://a.vn/may-giat/may-giat-panasonic-naf100a9drv'), 'tìm link trang sản phẩm theo đường dẫn chứa model');
  assert.deepEqual([it['NA-F100A9DRV'].price, it['NA-F100A9DRV'].pct, it['NA-F100A9DRV'].listPrice, it['NA-F100A9DRV'].verified], [6290000, 21, 5590000, true], 'giá lấy theo trang sản phẩm');
  assert.equal(it['VH-3699A3'].url, 'https://a.vn/sp/tu-dong-sanaky-360l', 'link bảng tin mở thẳng trang sản phẩm');
  assert.equal(it['VH-3699A3'].price, 7990000, 'tiền góp, giảm thêm theo thẻ không lẫn vào giá');
  assert.ok(it['GR-RF677WI-PGV(22)-XK'].verified === undefined || it['GR-RF677WI-PGV(22)-XK'].verified, 'mã giảm ít không cần đối chiếu');
  assert.equal(doc.trust['a.vn'].ok, 2);
  assert.ok(doc.items.every((x) => !x.isNew), 'lần thu đầu chưa có gì để so nên không gắn "Mới"');
  let b = bulletin(mk.latest(), { showOurPrice: true, deepPct: 20 });
  assert.deepEqual(b.deep.map((x) => x.model), ['NA-F100A9DRV']);
  assert.equal(b.cheaper.length, 1); assert.equal(b.cheaper[0].gap, 1010000);
  const bn = bulletin(mk.latest(), { showOurPrice: false, deepPct: 20 });
  assert.equal(bn.cheaper.length, 0); assert.ok(!JSON.stringify(bn).includes('9000000'), 'không lộ giá mình');
  // lần sau: Sanaky giảm thêm → "Mới giảm thêm"
  pages['https://a.vn/tu-dong'] = H(PAGE_A.replace('<b>7.990.000 ₫</b> <s>9.500.000 ₫</s> <i>-15%</i>', '<b>7.490.000 ₫</b> <s>9.500.000 ₫</s> <i>-21%</i>'));
  pages['https://a.vn/sp/tu-dong-sanaky-360l'] = DET('Tủ đông Sanaky 270L Inverter VH-3699A3', '<div>7.490.000 ₫ 9.500.000 ₫ -21%</div>');
  t += 86400000;
  await mk.run({ fetchPage, ours, now: () => t, wait: async (ms) => { t += ms; } });
  b = bulletin(mk.latest(), { showOurPrice: true, deepPct: 20 });
  assert.deepEqual(b.fresh.map((x) => [x.model, x.drop, x.price]), [['VH-3699A3', 7990000, 7490000]]);
  assert.equal(b.newCount, 1);
  assert.throws(() => mk.saveConfig({ pages: 'ftp://x.vn/a' }), /không hợp lệ/);
  // 0.40.0: bỏ qua siêu thị không cùng địa bàn; Điện Máy Xanh bật thì ghi rõ giá TP.HCM
  {
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-mk2-'));
    const m2 = new Market(d2);
    assert.deepEqual(m2.config().skipSites, ['dienmaycholon.com']); assert.equal(m2.config().dmx, 'off');
    m2.saveConfig({ pages: 'https://dienmaycholon.com/tu-lanh-toshiba', dmx: 'hcm', skipSites: 'https://www.dienmaycholon.com/, abc' });
    assert.deepEqual(m2.config().skipSites, ['dienmaycholon.com']);
    const dmxList = '<html><body><main><a href="/may-giat/may-giat-toshiba-12-kg-aw-dk1300kv-mk"><h3>Toshiba Inverter 12 Kg AW-DK1300KV(MK)</h3></a><div>7.490.000đ</div><div>10.190.000đ -26%</div>' + '<p>Mô tả. </p>'.repeat(40) + '</main></body></html>';
    const dmxDet = '<html><body><main><h1>Máy giặt Toshiba Inverter 12 kg AW-DK1300KV(MK)</h1><div>7.490.000đ</div><div>10.190.000đ -26%</div>' + '<p>Mô tả. </p>'.repeat(40) + '</main></body></html>';
    const seen2 = [];
    const f2 = async (u) => { seen2.push(u); if (u.endsWith('/robots.txt')) return { ok: true, text: 'User-agent: *\nAllow: /' }; if (u === 'https://www.dienmayxanh.com/may-giat-toshiba') return H(dmxList); if (u.includes('aw-dk1300kv-mk')) return H(dmxDet); return { ok: false, status: 404, error: '404' }; };
    const d = await m2.run({ fetchPage: f2, ours: ourIndex(), now: () => t, wait: async (ms) => { t += ms; } });
    assert.ok(!seen2.some((u) => u.includes('dienmaycholon')), 'Chợ Lớn bị bỏ qua, không tải');
    assert.equal(d.pages.find((x) => x.url.includes('dienmaycholon')).skip, 'site');
    const x = d.items.find((y) => y.model === 'AW-DK1300KV(MK)');
    assert.equal(x.siteName, 'Điện Máy Xanh (giá TP.HCM)'); assert.equal(x.verified, true); assert.equal(x.price, 7490000);
    fs.rmSync(d2, { recursive: true, force: true });
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---------- 5) máy chủ: quản trị, thu ngay, bảng tin theo quyền ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-mks-'));
fs.mkdirSync(path.join(tmp, 'stock'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'stock', 'prices.json'), JSON.stringify({ hash: 'x', changedAt: Date.now(), checkedAt: Date.now(), source: 'thử', lines: 1, items: [{ code: 'SANVH3699A3', name: 'Tủ đông Sanaky VH-3699A3', model: 'VH-3699A3', lines: [{ gia: '9.000.000' }] }] }));
let shopHits = [];
const shop = http.createServer((req, res) => {
  const host = String(req.headers.host || '').split(':')[0]; shopHits.push(host + req.url);
  if (!/AIGate-GiaDoiThu/.test(req.headers['user-agent'] || '')) { res.writeHead(400); return res.end('ua'); }
  if (req.url === '/robots.txt') { if (host === 'shop-c.vn') { res.writeHead(503); return res.end('x'); } res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(host === 'shop-b.vn' ? 'User-agent: *\nDisallow: /cam' : 'User-agent: *\nAllow: /'); }
  if (host === 'shop-a.vn' && req.url === '/tu-dong') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE_A); }
  if (host === 'shop-a.vn' && detailHtml(req.url)) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(detailHtml(req.url)); }
  res.writeHead(404); res.end('no');
}).listen(0);
await new Promise((r) => shop.once('listening', r));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5698', DATA_DIR: tmp, MARKET_TEST_PORT: String(shop.address().port), MARKET_TICK_MS: '600000' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, tok) {
  const r = await fetch('http://127.0.0.1:5698' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : { cookie }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && !tok) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
const until = async (fn, ms = 8000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw Error('hết giờ chờ'); await new Promise((r) => setTimeout(r, 150)); } };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/users/bulk', { items: [{ u: 'nv1', name: 'Trần Văn Nam', createIfMissing: true }, { u: 'bh1', name: 'Lê Thị Hoa', role: 'banhang', createIfMissing: true }] });
  const nv = (await call('/api/admin/as', { u: 'nv1' })).j.token, bh = (await call('/api/admin/as', { u: 'bh1' })).j.token;
  let r = await call('/api/admin/market');
  assert.equal(r.status, 200); assert.equal(r.j.config.on, true); assert.ok(r.j.config.pages.length > 10, 'có sẵn danh sách trang'); assert.equal(r.j.last, null);
  assert.equal((await call('/api/admin/market', undefined, nv)).status, 403, 'nhân viên không vào được quản trị');
  r = await call('/api/market', undefined, nv);
  assert.equal(r.j.on, true); assert.equal(r.j.bulletin, null, 'chưa thu lần nào');
  r = await call('/api/admin/market', { pages: 'http://shop-a.vn/tu-dong\nhttp://shop-b.vn/cam\nhttp://shop-c.vn/x\nhttp://shop-a.vn/khong-co', hour: 7, deepPct: 20 });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal((await call('/api/admin/market/run', {})).j.started, true);
  const last = await until(async () => { const x = (await call('/api/admin/market')).j; return !x.running && x.last ? x.last : null; });
  assert.equal(last.okPages, 1); assert.equal(last.items, 3); assert.equal(last.mine, 1);
  const st = Object.fromEntries(last.pages.map((p) => [p.url, p]));
  assert.match(st['http://shop-b.vn/cam'].error, /robots/); assert.match(st['http://shop-c.vn/x'].error, /robots/); assert.match(st['http://shop-a.vn/khong-co'].error, /404/);
  assert.ok(!shopHits.includes('shop-b.vn/cam') && !shopHits.includes('shop-c.vn/x'), 'trang bị chặn không bị tải');
  assert.equal(shopHits.filter((h) => h === 'shop-a.vn/robots.txt').length, 1, 'robots đọc một lần mỗi trang mỗi lượt');
  // nhân viên bán hàng (được xem giá): thấy mục rẻ hơn giá mình
  r = await call('/api/market', undefined, bh);
  assert.equal(r.j.bulletin.showOurPrice, true); assert.equal(r.j.bulletin.cheaper[0].model, 'VH-3699A3'); assert.equal(r.j.bulletin.cheaper[0].mine.price, 9000000);
  assert.deepEqual(r.j.bulletin.deep.map((x) => x.model), ['NA-F100A9DRV']);
  // nhân viên thường: không thấy giá mình
  r = await call('/api/market', undefined, nv);
  assert.equal(r.j.bulletin.showOurPrice, false); assert.equal(r.j.bulletin.cheaper.length, 0); assert.ok(!JSON.stringify(r.j).includes('9000000'));
  // chỉ cho bán hàng xem → nhân viên thường không còn bảng tin
  await call('/api/admin/market', { viewRoles: ['banhang'] });
  assert.equal((await call('/api/market', undefined, nv)).j.on, false);
  assert.equal((await call('/api/market', undefined, bh)).j.on, true);
  assert.equal((await call('/api/market')).j.on, true, 'quản trị luôn xem được');
  // tắt hẳn
  await call('/api/admin/market', { on: false });
  assert.equal((await call('/api/market', undefined, bh)).j.on, false);
  assert.equal((await call('/api/admin/market', { pages: 'javascript:alert(1)' })).status, 400);
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  assert.match(html, /id="dlg-market"/); assert.match(html, /id="btn-market"/); assert.match(html, /data-tab="t-market"/);
  const app = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
  assert.match(app, /<div id="mk-hint"><\/div>/, 'ô giá đối thủ nằm trên các gợi ý trước khi hỏi'); assert.match(app, /function renderMkHint/);
  console.log('market: OK');
} finally { srv.kill(); shop.close(); }
