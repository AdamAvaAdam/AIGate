// Kiểm thử hàng tồn (0.18.0): đọc bảng tồn (tab Hàng tồn / tệp Bravo), bảng tính tự gửi bằng mã gửi,
// AI tra tồn kèm giờ cập nhật, mã mới tự tìm thông số (không lấy giá, chỉ giữ nguồn thật) → chờ duyệt → vào kho kiến thức.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { parseStock, parsePrices, Stock, normCode, parseSpecReply, specText, isKnown, codesInText } from '../lib/stock.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

// ---------- 1) đọc bảng tồn ----------
{
  const rows = [
    ['', 'Nhóm tủ lạnh TOSHIBA', '', ''],
    ['TOSTLRF608WI-PMV(50)', 'Tủ lạnh Toshiba GR-RF608WI-PMV(50)', 'Chiếc', '5'],
    ['TOSTLRT400WE-PMV', 'Tủ lạnh Toshiba GR-RT400WE', 'Chiếc', 'Có'],
    ['', 'Nhóm máy giặt ELECTROLUX', '', ''],
    ['EWF1124D3EC.', 'Máy giặt Electrolux EWF1124D3EC', 'Chiếc', '1.234'],
    ['EWF1124D3EC', 'Máy giặt Electrolux EWF1124D3EC MẪU', 'Chiếc', '1'],
    ['EWF1124D3EC', 'trùng dòng', 'Chiếc', '9'],
    ['', 'Nhóm hàng tặng kèm', '', ''],
    ['SHAKMOMOFL1.8', 'Omo nước giặt 1.8kg', 'Túi', ''],
  ];
  const p = parseStock(rows);
  assert.equal(p.items.length, 5);
  const by = Object.fromEntries(p.items.map((x) => [x.code, x]));
  assert.equal(by['TOSTLRF608WI-PMV(50)'].qty, 5); assert.equal(by['TOSTLRF608WI-PMV(50)'].group, 'Nhóm tủ lạnh TOSHIBA');
  assert.equal(by['TOSTLRT400WE-PMV'].qty, null); assert.equal(by['TOSTLRT400WE-PMV'].note, 'Có nhiều hàng');
  assert.equal(by['EWF1124D3EC.'].qty, 1234); assert.equal(by.EWF1124D3EC.qty, 1, 'hàng mới và hàng mẫu là hai mã, dòng trùng giữ dòng đầu');
  assert.equal(by['SHAKMOMOFL1.8'].note, 'chưa rõ');
  assert.ok(p.warnings.some((w) => /trùng/.test(w)));
  // bố cục báo cáo Bravo: có tiêu đề, nhiều kho → cộng theo mã
  const b = parseStock([
    ['BÁO CÁO NHẬP XUẤT TỒN'], [],
    ['STT', 'Mã hàng', 'Tên hàng', 'ĐVT', 'Kho', 'Tồn đầu', 'Nhập', 'Xuất', 'Tồn cuối'],
    ['1', 'PANMGNAS24DW1BVT', 'Máy giặt Panasonic NA-S24DW1BVT', 'Cái', 'Kho Vinh', '3', '2', '1', '4'],
    ['2', 'PANMGNAS24DW1BVT', 'Máy giặt Panasonic NA-S24DW1BVT', 'Cái', 'Kho Hà Tĩnh', '0', '1', '0', '1'],
    ['', 'Tổng cộng', '', '', '', '', '', '', '5'],
  ]);
  assert.equal(b.layout, 'có tên cột'); assert.equal(b.items.length, 1);
  assert.equal(b.items[0].qty, 5); assert.equal(b.items[0].kho.length, 2); assert.equal(b.items[0].kho[1].ton, 1);
  // tìm theo mã nội bộ, model trong tên, chữ không dấu
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-st-'));
  const st = new Stock(dir);
  st.save(p, { source: 'thử' });
  assert.equal(st.search('tostlrf608wi-pmv(50)').items[0].qty, 5);
  assert.equal(st.search('RF608WI').items.length, 1);
  assert.equal(st.search('may giat electrolux').items.length, 2);
  assert.equal(st.search('EWF1124D3EC').items.length, 2, 'đúng mã thì ra cả hàng mới và hàng mẫu');
  assert.equal(st.save(p, { source: 'thử' }).unchanged, true);
  // mã đã có trong danh mục: so cả khi danh mục bỏ "(50)" hay thêm dấu chấm
  const known = codesInText('## Tủ lạnh (mã TOSTLRF608WI-PMV)\nMáy giặt, mã hàng EWF1124D3EC.;');
  assert.ok(isKnown('TOSTLRF608WI-PMV(50)', known)); assert.ok(isKnown('EWF1124D3EC', known)); assert.ok(!isKnown('TOSTLRT400WE-PMV', known));
  // đọc kết quả AI: bỏ giá, chỉ giữ nguồn có trong kết quả tìm kiếm
  const r = parseSpecReply('Đây: {"tim_thay": true, "ten": "Tủ lạnh X", "thong_so": [{"ten": "Dung tích", "gia_tri": "474 lít"}, {"ten": "Giá bán", "gia_tri": "15.990.000đ"}, {"ten": "Khuyến mãi", "gia_tri": "tặng nồi"}], "tinh_nang": ["Làm đá tự động", "Trả góp 0%"], "nguon": ["https://hang.vn/a", "https://bia.vn/b"], "do_tin_cay": "cao"}', new Map([['https://hang.vn/a', 'Trang hãng']]));
  assert.equal(r.found, true); assert.deepEqual(r.specs, [{ ten: 'Dung tích', gia_tri: '474 lít' }]); assert.deepEqual(r.feats, ['Làm đá tự động']);
  assert.deepEqual(r.sources.map((x) => x.url), ['https://hang.vn/a']);
  const t = specText({ code: 'TOSTLRT400WE-PMV', name: 'n' }, r, '2026-12-15');
  assert.match(t, /^## Tủ lạnh X \(mã TOSTLRT400WE-PMV\)/); assert.match(t, /Nguồn: hang\.vn; AI tự tìm/); assert.doesNotMatch(t, /15\.990|Trả góp/);
  assert.equal(parseSpecReply('{"tim_thay": true, "thong_so": [{"ten": "A", "gia_tri": "B"}], "nguon": ["https://x.vn"], "do_tin_cay": "cao"}').conf, 'thap', 'không có nguồn kiểm chứng thì độ tin cậy thấp');
  assert.equal(normCode(' ewf-11.24 '), 'EWF1124');
  console.log('✓ đọc bảng tồn (tab Hàng tồn và báo cáo Bravo nhiều kho), tìm theo mã/model/tên, lọc giá và nguồn');
  // bảng giá: dòng tên hàng bỏ qua, một mã nhiều chính sách, số giữ nguyên chữ
  const pp = parsePrices([
    ['Bàn là Electrolux EDI1004'],
    ['ELECBLEDI1004', 'Bàn là Electrolux EDI1004', 'EDI1004', '300', '', '300', '01/12/26', 'ELEC26.12'],
    ['Dàn lạnh Điều hòa AUFIT - AFW24FHA4DI-3VN'],
    ['AFW24FHA4DI-3VN', 'Dàn lạnh Điều hòa AUFIT - AFW24FHA4DI-3VN', 'AFW24FHA4DI-3VN', '12,000,000', '1,080,000', '10,920,000', '01/12/26', 'AUFITT12.26'],
    ['AFW24FHA4DI-3VN', 'Dàn lạnh Điều hòa AUFIT - AFW24FHA4DI-3VN', 'AFW24FHA4DI-3VN', '12,000,000', '730', '11,270,000', '01/12/26', 'AUFITT12.26'],
    ['AFW24FHA4DI-3VN', 'Dàn lạnh Điều hòa AUFIT - AFW24FHA4DI-3VN', 'AFW24FHA4DI-3VN', '12,000,000', '730', '11,270,000', '01/12/26', 'AUFITT12.26'],
  ]);
  assert.equal(pp.items.length, 2);
  assert.deepEqual(pp.items[0].lines, [{ gia: '300', gia_sau_giam: '300', ap_dung_tu: '01/12/26', chinh_sach: 'ELEC26.12' }]);
  assert.equal(pp.items[1].lines.length, 2, 'dòng trùng hệt bỏ, khác giảm giữ');
  const ph = parsePrices([['Mã hàng', 'Tên hàng', 'Đơn giá', 'Giá sau giảm'], ['X123', 'Hàng X', '1.000.000', '900.000']]);
  assert.equal(ph.layout, 'có tên cột'); assert.equal(ph.items[0].lines[0].gia_sau_giam, '900.000');
  console.log('✓ đọc bảng giá (tab Bảng giá: nhiều chính sách mỗi mã, số giữ nguyên như bảng)');
}

// ---------- 2) máy chủ ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-stock-'));
const sysT = (b) => (Array.isArray(b.system) ? b.system.map((x) => x.text).join('\n') : String(b.system));
const bodies = [];
const SEEN_URL = 'https://www.toshiba-lifestyle.com/vn/refrigerators/gr-rt400we';
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); bodies.push(body);
    const last = body.messages.at(-1);
    const lastText = typeof last.content === 'string' ? last.content : last.content.filter((x) => !/^\[Gửi lúc /.test(x.text || '')).map((x) => x.text || '').join(' '); // bỏ dòng giờ gửi (0.22.0)
    const isResult = Array.isArray(last.content) && last.content[0]?.type === 'tool_result';
    let out, usage = { input_tokens: 50, output_tokens: 10 };
    if (/^Bạn tra thông số kỹ thuật/.test(body.system)) {
      assert.ok(body.tools.some((t) => t.type === 'web_search_20250305'));
      const code = /Mã nội bộ: (\S+)/.exec(body.messages[0].content)[1];
      usage = { input_tokens: 3000, output_tokens: 400, server_tool_use: { web_search_requests: 1 } };
      if (code === 'KHONGCO123') out = { content: [{ type: 'text', text: '{"tim_thay": false, "ghi_chu": "Không thấy model này"}' }], stop_reason: 'end_turn' };
      else if (body.messages.length === 1) out = { content: [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: code } }, { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: SEEN_URL, title: 'Toshiba GR-RT400WE' }] }], stop_reason: 'pause_turn' };
      else out = { content: [{ type: 'text', text: JSON.stringify({ tim_thay: true, ten: 'Tủ lạnh Toshiba GR-RT400WE-PMV', hang: 'Toshiba', model: 'GR-RT400WE-PMV', thong_so: [{ ten: 'Dung tích', gia_tri: '311 lít' }, { ten: 'Giá', gia_tri: '8.490.000đ' }], tinh_nang: ['Origin Inverter'], nguon: [SEEN_URL, 'https://bia-dat.example/x'], do_tin_cay: 'cao' }) }], stop_reason: 'end_turn' };
    } else if (isResult) out = { content: [{ type: 'text', text: 'KQ: ' + last.content[0].content }], stop_reason: 'end_turn' };
    else if (/^GIA /.test(lastText)) out = { content: [{ type: 'tool_use', id: 't3', name: 'tra_gia', input: { tu_khoa: lastText.split('GIA ')[1] } }], stop_reason: 'tool_use' };
    else if (/TONKHO/.test(lastText)) out = { content: [{ type: 'tool_use', id: 't1', name: 'tra_ton_kho', input: { tu_khoa: lastText.split('TONKHO ')[1] } }], stop_reason: 'tool_use' };
    else if (/KIENTHUC/.test(lastText)) out = { content: [{ type: 'tool_use', id: 't2', name: 'tra_kien_thuc', input: { tu_khoa: lastText.split('KIENTHUC ')[1] } }], stop_reason: 'tool_use' };
    else out = { content: [{ type: 'text', text: 'Dạ.' }], stop_reason: 'end_turn' };
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ...out, usage }));
  });
}).listen(5697);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '5696', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5697/', SPEC_TICK_MS: '200' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, raw, tok) {
  const r = await fetch('http://127.0.0.1:5696' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', ...(tok ? { authorization: 'Bearer ' + tok } : { cookie }), ...(raw || { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && !tok) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
const push = (tok, rows) => fetch('http://127.0.0.1:5696/api/stock/push', { method: 'POST', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify({ sheet: 'Hàng tồn', file: 'BanHang', rows }) }).then(async (r) => ({ status: r.status, j: await r.json() }));
const until = async (fn, ms = 8000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw Error('hết giờ chờ'); await new Promise((r) => setTimeout(r, 150)); } };
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  await call('/api/admin/users/bulk', { items: [{ u: 'bh1', name: 'Trần Văn Nam', dept: 'Bán hàng', createIfMissing: true }, { u: 'nvbh', name: 'Lê Thị Hoa', role: 'banhang', createIfMissing: true }] });
  const bh = (await call('/api/admin/as', { u: 'bh1' })).j.token;
  const nvbh = (await call('/api/admin/as', { u: 'nvbh' })).j.token;
  // danh mục sản phẩm đã nạp: các mã này đã "có", không tìm lại
  const doc = '# Danh mục\n\n## Tủ lạnh Toshiba GR-RF608WI-PMV(50) (mã TOSTLRF608WI-PMV)\n\nTủ lạnh Toshiba, mã hàng TOSTLRF608WI-PMV; thông số: Dung tích: 474 lít\n\n## Máy giặt Electrolux (mã EWF1124D3EC.)\n\nMáy giặt, mã hàng EWF1124D3EC.; thông số: 11 kg';
  await call('/api/admin/kb/doc', Buffer.from(doc), { 'x-file-name': encodeURIComponent('Danh mục.md'), 'x-scope': encodeURIComponent('Toàn công ty'), 'content-type': 'application/octet-stream' });

  // mã gửi: chưa có thì mọi mã đều sai; tạo mã → đoạn Apps Script có địa chỉ + mã
  assert.equal((await push('x'.repeat(40), [])).status, 401);
  let r = await call('/api/admin/stock/push-code', {});
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const tok = /const AIGATE_MA = "([^"]+)"/.exec(r.j.script)[1];
  assert.match(r.j.script, /function caiLich\(\)[\s\S]*everyMinutes\(15\)/); assert.match(r.j.script, /getSheetByName\(TEN_TAB\)/);
  assert.equal(fs.readFileSync(path.join(tmp, 'stock', 'config.json'), 'utf8').includes(tok), false, 'máy chủ chỉ giữ mã đã băm');
  const rows = [
    ['', 'Nhóm tủ lạnh TOSHIBA', '', ''],
    ['TOSTLRF608WI-PMV(50)', 'Tủ lạnh Toshiba GR-RF608WI-PMV(50)', 'Chiếc', '5'],
    ['TOSTLRT400WE-PMV', 'Tủ lạnh Toshiba GR-RT400WE-PMV', 'Chiếc', 'Có'],
    ['EWF1124D3EC.', 'Máy giặt Electrolux EWF1124D3EC', 'Chiếc', '3'],
    ['KHONGCO123', 'Hàng lạ KHONGCO123', 'Cái', '2'],
  ];
  r = await push(tok, rows);
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.count, 4);
  assert.equal((await push(tok.slice(0, -2) + 'zz', rows)).status, 401, 'sai mã thì không ghi được');
  r = await call('/api/admin/stock');
  assert.equal(r.j.current.count, 4); assert.match(r.j.current.source, /BanHang, tab Hàng tồn \(tự gửi\)/); assert.equal(r.j.config.lastPush.count, 4);
  console.log('✓ bảng tính tự gửi tab Hàng tồn bằng mã gửi riêng (sai mã bị chặn, máy chủ chỉ giữ mã băm)');

  // mã mới (2 mã không có trong danh mục) → AI tự tìm, lần đầu tạm dừng giữa chừng (pause_turn) rồi trả kết quả
  const sp = await until(async () => { const j = (await call('/api/admin/stock')).j; return j.specCounts.cho_duyet === 1 && j.specCounts.khong_thay === 1 && j; });
  assert.ok(!sp.specs.some((x) => /TOSTLRF608|EWF1124/.test(x.code)), 'mã đã có trong danh mục thì không tìm');
  const x = sp.specs.find((y) => y.code === 'TOSTLRT400WE-PMV');
  assert.match(x.text, /Dung tích: 311 lít/); assert.doesNotMatch(x.text, /8\.490/);
  assert.deepEqual(x.sources.map((s) => s.url), [SEEN_URL], 'chỉ giữ nguồn có trong kết quả tìm kiếm');
  assert.equal(sp.specs.find((y) => y.code === 'KHONGCO123').note, 'Không thấy model này');
  const specCalls = bodies.filter((b) => /^Bạn tra thông số/.test(b.system));
  assert.equal(specCalls.length, 3); assert.equal(specCalls[0].thinking?.type, 'disabled');
  const usage = fs.readFileSync(path.join(tmp, 'usage.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.kind === 'spec');
  assert.equal(usage.length, 2); assert.ok(usage.every((l) => l.vnd > 0 && l.u === '(tu-dong)'));
  assert.equal(usage.find((l) => l.code === 'TOSTLRT400WE-PMV').server_tool_use.web_search_requests, 2);
  console.log('✓ mã mới tự tìm thông số (không lấy giá, chỉ giữ nguồn thật, ghi chi phí), không tìm mã đã có trong danh mục');

  // AI trả lời tồn kho kèm giờ cập nhật; thông số chưa duyệt có nhãn
  r = await call('/api/chat', { text: 'TONKHO TOSTLRT400WE-PMV' }, undefined, bh);
  assert.match(r.j.message.text, /"cap_nhat_luc":"\d\d:\d\d ngày \d\d\/\d\d\/\d{4}"/);
  assert.match(r.j.message.text, /"ton":"Có nhiều hàng"/);
  assert.match(r.j.message.text, /thong_so_chua_duyet[\s\S]*CHƯA DUYỆT/);
  assert.match(sysT(bodies.find((b) => b.tools?.some((t) => t.name === 'tra_ton_kho'))), /TỒN KHO: hỏi còn hàng[\s\S]*tra_ton_kho/);
  r = await call('/api/chat', { text: 'TONKHO RF608WI' }, undefined, bh);
  assert.match(r.j.message.text, /"ton":5/);
  r = await call('/api/chat', { text: 'TONKHO XYZ999999' }, undefined, bh);
  assert.match(r.j.message.text, /Không thấy mã\/tên này trong bảng tồn/);
  r = await call('/api/chat', { text: 'KIENTHUC TOSTLRT400WE-PMV' }, undefined, bh);
  assert.match(r.j.message.text, /AI tự tìm trên mạng, CHƯA DUYỆT/);
  // bảng tồn để lâu → cảnh báo số có thể cũ
  const cur = JSON.parse(fs.readFileSync(path.join(tmp, 'stock', 'current.json'), 'utf8'));
  cur.checkedAt -= 30 * 3600000; fs.writeFileSync(path.join(tmp, 'stock', 'current.json'), JSON.stringify(cur));
  r = await call('/api/chat', { text: 'TONKHO RF608WI' }, undefined, bh);
  assert.match(r.j.message.text, /canh_bao.*30 giờ chưa cập nhật/);
  console.log('✓ AI tra tồn: số + giờ cập nhật, "Có" = còn nhiều, không thấy thì nói không thấy, cũ thì cảnh báo; thông số chưa duyệt có nhãn');

  // duyệt: có chữ giá thì không cho; sạch thì vào kho kiến thức, AI dùng như kiến thức đã duyệt
  r = await call('/api/admin/stock/spec', { code: 'TOSTLRT400WE-PMV', action: 'duyet', text: x.text + ' | Giá: 8.490.000đ' });
  assert.equal(r.status, 400);
  r = await call('/api/admin/stock/spec', { code: 'TOSTLRT400WE-PMV', action: 'duyet', text: x.text });
  assert.equal(r.status, 200); assert.equal(r.j.status, 'da_duyet');
  const kbi = (await call('/api/admin/kb')).j.items.find((y) => y.src?.kind === 'spec');
  assert.equal(kbi.status, 'da_duyet'); assert.equal(kbi.src.code, 'TOSTLRT400WE-PMV');
  r = await call('/api/chat', { text: 'KIENTHUC tủ lạnh Toshiba GR-RT400WE-PMV' }, undefined, bh);
  assert.match(r.j.message.text, /Kiến thức đã duyệt[\s\S]*311 lít/); assert.doesNotMatch(r.j.message.text, /CHƯA DUYỆT/);
  r = await call('/api/admin/stock/spec', { code: 'KHONGCO123', action: 'bo' }); assert.equal(r.j.status, 'bo');
  console.log('✓ duyệt thông số: chặn chữ giá, vào kho kiến thức đã duyệt');

  // tải tệp Bravo (CSV) có cột kho; nhiều mã mới cùng lúc (danh mục chưa nạp) → tạm dừng, bấm mới tìm
  const csv = ['Mã hàng,Tên hàng,ĐVT,Kho,Tồn cuối', ...Array.from({ length: 35 }, (_, i) => `MOI${1000 + i},Hàng mới ${i},Cái,Kho Vinh,${i}`), 'TOSTLRF608WI-PMV(50),Tủ lạnh Toshiba,Chiếc,Kho Vinh,2', 'TOSTLRF608WI-PMV(50),Tủ lạnh Toshiba,Chiếc,Kho Hà Tĩnh,4'].join('\n');
  r = await call('/api/admin/stock/upload', Buffer.from(csv), { 'x-file-name': encodeURIComponent('ton-kho-bravo.csv'), 'content-type': 'application/octet-stream' });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.count, 36); assert.equal(r.j.specPaused, 35); assert.equal(r.j.specQueued, 0);
  r = await call('/api/admin/stock/search?q=TOSTLRF608WI-PMV(50)');
  assert.equal(r.j.items[0].qty, 6); assert.equal(r.j.items[0].kho.length, 2);
  r = await call('/api/admin/stock');
  assert.equal(r.j.specCounts.tam_dung, 35); assert.match(r.j.current.source, /ton-kho-bravo\.csv/);
  assert.equal(r.j.history[0].addedN, 35);
  r = await call('/api/admin/stock/upload', Buffer.from('a,b\n1,2'), { 'x-file-name': 'x.csv', 'content-type': 'application/octet-stream' });
  assert.equal(r.status, 400); assert.match(r.j.error, /cột mã hàng và cột tồn/);
  console.log('✓ tải tệp Bravo (cộng nhiều kho); đợt quá nhiều mã mới thì tạm dừng tìm, không tự tiêu tiền');

  // quyền: nhân viên không vào được; hạn mức mỗi ngày
  assert.equal((await call('/api/admin/stock', undefined, undefined, bh)).status, 403);
  r = await call('/api/admin/stock/config', { specPerDay: 0 });
  assert.equal(r.status, 200);
  r = await call('/api/admin/stock/resume', {}); assert.equal(r.j.n, 35);
  await new Promise((res) => setTimeout(res, 800));
  assert.equal(bodies.filter((b) => /^Bạn tra thông số/.test(b.system)).length, 3, 'hạn mức 0 mã/ngày thì không tìm');
  r = await call('/api/admin/stock/config', { specPerDay: 500 }); assert.equal(r.status, 400);
  console.log('✓ quyền và hạn mức mỗi ngày');

  // bảng giá gửi cùng lượt; đoạn mã mới có tab Bảng giá
  r = await call('/api/admin/stock/push-code', {});
  const tok2 = /const AIGATE_MA = "([^"]+)"/.exec(r.j.script)[1];
  assert.match(r.j.script, /const TAB_GIA = "Bảng giá"/); assert.match(r.j.script, /gia: gia/);
  assert.equal((await push(tok, rows)).status, 401, 'tạo mã mới thì mã cũ hết hiệu lực');
  const priceRows = [
    ['Tủ lạnh Toshiba GR-RF608WI-PMV'],
    ['TOSTLRF608WI-PMV(50)', 'Tủ lạnh Toshiba GR-RF608WI-PMV(50)', 'GR-RF608WI-PMV', '15,000,000', '500', '14,500,000', '15/12/26', 'TOST12.26'],
    ['TOSTLRF608WI-PMV(50)', 'Tủ lạnh Toshiba GR-RF608WI-PMV(50)', 'GR-RF608WI-PMV', '15,000,000', '1,000,000', '14,000,000', '15/12/26', 'TOSDL12.26'],
  ];
  const pushBoth = (t, gia) => fetch('http://127.0.0.1:5696/api/stock/push', { method: 'POST', headers: { authorization: 'Bearer ' + t, 'content-type': 'application/json' }, body: JSON.stringify({ sheet: 'Hàng tồn', file: 'BanHang', rows, gia }) }).then(async (x) => ({ status: x.status, j: await x.json() }));
  r = await pushBoth(tok2, { sheet: 'Bảng giá', rows: priceRows });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.gia.count, 1); assert.equal(r.j.gia.lines, 2);
  r = await pushBoth(tok2, { sheet: 'Bảng giá', rows: [['chỉ tên hàng']] });
  assert.equal(r.status, 200, 'bảng giá lỗi không làm hỏng bảng tồn'); assert.equal(r.j.gia.ok, false);
  r = await call('/api/admin/stock');
  assert.equal(r.j.prices.count, 1); assert.match(r.j.prices.source, /tab Bảng giá \(tự gửi\)/); assert.deepEqual(r.j.config.priceRoles, ['banhang']);
  r = await call('/api/admin/stock/prices?q=RF608WI');
  assert.equal(r.j.items[0].lines.length, 2);
  console.log('✓ bảng tính gửi luôn tab Bảng giá (mã cũ hết hiệu lực khi tạo mã mới; bảng giá lỗi không chặn bảng tồn)');

  // chỉ nhân viên bán hàng (và quản trị) có công cụ tra_gia; câu trả lời kèm giờ cập nhật và nơi xem giá chốt
  bodies.length = 0;
  r = await call('/api/chat', { text: 'GIA RF608WI' }, undefined, nvbh);
  let req1 = bodies.find((b) => Array.isArray(b.tools));
  assert.doesNotMatch(sysT(req1), /CHƯA CÓ BẢNG GIÁ|CHƯA CÓ BẢNG TỒN/, 'đã có bảng thì không dặn "chưa có"');
  assert.ok(req1.tools.some((t) => t.name === 'tra_gia')); assert.match(sysT(req1), /GIÁ BÁN: hỏi giá thì tra_gia[\s\S]*Giá chốt xem ở banhang\.workshub\.cloud/);
  assert.match(r.j.message.text, /"bang_gia_cap_nhat_luc":"\d\d:\d\d ngày \d\d\/\d\d\/\d{4}"/);
  assert.match(r.j.message.text, /"gia_sau_giam":"14,500,000"[\s\S]*"gia_sau_giam":"14,000,000"/);
  assert.match(r.j.message.text, /"nhac":"Giá chốt xem ở banhang\.workshub\.cloud"/);
  bodies.length = 0;
  r = await call('/api/chat', { text: 'GIA RF608WI' }, undefined, bh);
  req1 = bodies.find((b) => Array.isArray(b.tools));
  assert.ok(!req1.tools.some((t) => t.name === 'tra_gia'), 'nhân viên thường không có công cụ giá');
  assert.match(sysT(req1), /tài khoản này chưa được xem giá trên AIGate/);
  assert.match(r.j.message.text, /chưa được xem giá/, 'gọi lén công cụ giá cũng bị chặn');
  // quản trị cao nhất đổi vai trò được xem giá
  assert.equal((await call('/api/admin/stock/config', { priceRoles: ['owner'] })).status, 400);
  assert.equal((await call('/api/admin/stock/config', { priceRoles: ['banhang', 'user'], priceSite: 'https://banhang.workshub.cloud/' })).status, 200);
  assert.equal((await call('/api/admin/stock')).j.config.priceSite, 'banhang.workshub.cloud');
  bodies.length = 0;
  r = await call('/api/chat', { text: 'GIA RF608WI' }, undefined, bh);
  assert.match(r.j.message.text, /"gia_sau_giam":"14,500,000"/);
  assert.equal((await call('/api/admin/stock/prices?q=x', undefined, undefined, bh)).status, 403);
  console.log('✓ giá chỉ cho nhóm bán hàng (đổi được trong Quản trị), kèm giờ cập nhật và nhắc xem giá chốt');
  console.log('TẤT CẢ ĐẠT');
} finally { srv.kill(); fake.close(); }
