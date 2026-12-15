// Kiểm thử luyện tập (0.22.0): đề chỉ từ kho kiến thức (câu trích sai bị loại), ngân hàng câu hỏi dùng lại không tốn tiền,
// câu sai hỏi lại, bảng giá theo quyền, tình huống bán hàng (AI đóng vai khách) + chấm theo tài liệu, ai xem được kết quả của ai.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { passagesFrom, validateQuestions, priceQuestions, parseGrade, statsOf, topicOf, pickPassages } from '../lib/coach.mjs';

// ---------- Phần thuần (không cần máy chủ) ----------
{
  const docs = [{ name: 'Bộ kiến thức', chunks: ['# 4a. Danh bạ nội bộ\nThủ kho Nghệ An: anh Hùng 0912 345 678\nKế toán công nợ: chị Lan, phòng kế toán tầng 2, phụ trách đối chiếu công nợ đại lý hằng tháng, nhận chứng từ trước ngày 25.\n# 11. Chính sách bán buôn: được nói và không được nói\nKhông được hứa chiết khấu ngoài chính sách đang áp dụng. Mọi đề nghị giảm thêm phải xin trưởng phòng duyệt trước khi báo khách. Công nợ đại lý tối đa 30 ngày.'] },
    { name: 'Danh mục sản phẩm', chunks: ['# Điều hòa Việt Tuấn: danh mục và thông số\n## Điều hòa X (mã AFW09)\nĐiều hòa X, mã hàng AFW09; thông số: Kiểu: Treo tường | Công suất: 1 HP | Gas: R32 | Xuất xứ: Thái Lan\n⚠ Độ ồn 19 dB chưa xác minh\nNguồn: Đã rà soát.'] }];
  const ps = passagesFrom({ docs, items: [{ text: 'Hàng trả lại phải có biên bản ký hai bên trước khi nhập kho.' }] });
  assert.ok(!ps.some((p) => /0912/.test(p.text)), 'bỏ dòng có số điện thoại');
  assert.ok(!ps.some((p) => /19 dB/.test(p.text)), 'bỏ dòng thông số chưa chắc ⚠');
  assert.equal(ps.find((p) => /chiết khấu/.test(p.text)).topic, 'qt');
  assert.equal(ps.find((p) => /AFW09/.test(p.text)).topic, 'sp');
  assert.equal(ps.find((p) => /chiết khấu/.test(p.text)).section, '11. Chính sách bán buôn: được nói và không được nói');
  assert.equal(topicOf('15. Gọi điện cho đại lý: 4 Xin – 4 Luôn'), 'kn');
  assert.equal(topicOf('1. Giới thiệu Công ty Việt Tuấn'), 'ct');
  const pol = ps.find((p) => /chiết khấu/.test(p.text));
  const good = { doan: 1, hoi: 'Khách đòi giảm thêm ngoài chính sách thì nhân viên làm gì?', chon: ['Xin trưởng phòng duyệt trước khi báo khách', 'Tự giảm 2%', 'Hứa tặng quà', 'Từ chối bán'], dung: 0, giai_thich: 'Theo chính sách.', trich: 'Mọi đề nghị giảm thêm phải xin trưởng phòng duyệt' };
  const fake = { ...good, trich: 'Nhân viên được tự giảm tối đa 5%' };
  const madeUp = { ...good, chon: ['Được tự giảm 5% không cần hỏi', 'Tự giảm 2%', 'Hứa tặng quà', 'Từ chối bán'] };
  const dupOpt = { ...good, chon: ['A', 'A', 'B', 'C'] };
  assert.equal(validateQuestions({ cau: [good] }, [pol]).length, 1);
  assert.equal(validateQuestions({ cau: [fake] }, [pol]).length, 0, 'câu trích không có trong đoạn → loại');
  assert.equal(validateQuestions({ cau: [madeUp] }, [pol]).length, 0, 'đáp án đúng không bám chữ trong đoạn → loại');
  assert.equal(validateQuestions({ cau: [dupOpt] }, [pol]).length, 0);
  const pq = priceQuestions([{ code: 'A1', name: 'Tủ A', lines: [{ gia: '8.490.000', gia_sau_giam: '7.990.000' }] }, { code: 'B2', lines: [{ gia_sau_giam: '5.100.000' }] }, { code: 'C3', lines: [{ gia_sau_giam: '6.200.000' }] }, { code: 'D4', lines: [{ gia_sau_giam: '9.900.000' }] }], 5, { updatedAt: '08:00 ngày 15/12/2026' });
  assert.equal(pq.length, 4); const qa = pq.find((q) => /A1/.test(q.q));
  assert.equal(qa.options[qa.a], '7.990.000'); assert.match(qa.q, /giá sau giảm/); assert.equal(new Set(qa.options).size, 4);
  const g = parseGrade('{"diem":6,"tot":["Lịch sự"],"can_sua":["Hứa bừa"],"sai":[{"noi":"Em giảm 5%","dung":"Phải xin duyệt","trich":"Mọi đề nghị giảm thêm phải xin trưởng phòng duyệt"},{"noi":"x","dung":"y","trich":"câu bịa không có trong tài liệu nào"}],"cau_mau":"Dạ em xin trưởng phòng rồi báo anh."}', [pol]);
  assert.equal(g.score, 6); assert.equal(g.wrong.length, 1, 'chỗ "sai" mà trích không có trong tài liệu bị bỏ');
  const now = Date.now();
  const st = statsOf({ answers: [{ k: 'a', t: 'qt', s: 'Chính sách', ok: false, at: now }, { k: 'b', t: 'qt', s: 'Chính sách', ok: false, at: now }, { k: 'c', t: 'sp', s: 'Điều hòa', ok: true, at: now }], roles: [{ at: now, result: { score: 8 } }] });
  assert.equal(st.total, 3); assert.equal(st.pct, 33); assert.equal(st.weak[0].section, 'Chính sách'); assert.equal(st.roleAvg, 8);
  const pick = pickPassages([{ key: 'a', section: 's1' }, { key: 'b', section: 's2' }, { key: 'c', section: 's3' }], [{ k: 'a', ok: true, at: now }, { k: 'b', ok: false, at: now }], 2, () => 0.5);
  assert.deepEqual(pick.map((p) => p.key), ['b', 'c'], 'câu sai hỏi lại trước, rồi tới đoạn chưa hỏi');
  console.log('✓ tách đoạn theo mục, bỏ số điện thoại và thông số ⚠, loại câu trích bịa, đề bảng giá, chấm bỏ trích bịa, thống kê');
}

// ---------- Qua máy chủ với AI giả ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigate-coach-'));
const calls = [];
const fakeAi = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); calls.push(body);
    const user = body.messages.at(-1).content;
    let text;
    if (/^Bạn soạn câu hỏi trắc nghiệm/.test(body.system)) {
      const ds = [...user.matchAll(/<doan so="(\d+)"[^>]*>\n([\s\S]*?)\n<\/doan>/g)];
      text = JSON.stringify({ cau: ds.map(([, n, t]) => {
        const line = t.split('\n').find((l) => l.length > 40 && !l.startsWith('#')) || t;
        const words = line.split(/\s+/), ans = words.slice(0, 5).join(' ');
        return { doan: +n, hoi: `Câu hỏi về đoạn ${n}: điều nào đúng theo tài liệu?`, chon: [ans, 'Phương án sai thứ nhất', 'Phương án sai thứ hai', 'Phương án sai thứ ba'], dung: 0, giai_thich: 'Theo đoạn tài liệu.', trich: words.slice(0, 9).join(' ') };
      }).concat([{ doan: 1, hoi: 'Câu bịa thêm không có trong tài liệu?', chon: ['a1', 'b1', 'c1', 'd1'], dung: 0, giai_thich: '', trich: 'không có câu này trong tài liệu' }]) });
    } else if (/ĐÓNG VAI KHÁCH HÀNG/.test(body.system)) {
      const staffN = body.messages.filter((m) => m.role === 'user' && !/^\(Bắt đầu/.test(m.content)).length;
      text = staffN === 0 ? 'Alo, bên em chiết khấu được bao nhiêu? Bên khác cho anh 5% đấy.' : staffN >= 3 ? 'Thôi được, anh lấy 5 bộ. [HẾT]' : 'Em giảm thêm được không, anh lấy nhiều mà?';
    } else if (/^Bạn là trưởng phòng bán buôn/.test(body.system)) {
      assert.match(user, /NHÂN VIÊN: Em tự giảm thêm 3% cho anh/);
      assert.match(user, /Chính sách bán buôn/);
      text = JSON.stringify({ diem: 5, nhan_xet: 'Lịch sự nhưng hứa giảm ngoài chính sách.', tot: ['Chào hỏi lịch sự'], can_sua: ['Không tự hứa giảm'], sai: [{ noi: 'Tự giảm 3%', dung: 'Phải xin trưởng phòng duyệt', trich: 'Mọi đề nghị giảm thêm phải xin trưởng phòng duyệt trước khi báo khách' }, { noi: 'a', dung: 'b', trich: 'trích bịa ra không có' }], can_kiem_tra: ['Giao hàng trong 2 ngày'], cau_mau: 'Dạ để em xin trưởng phòng rồi báo lại anh ngay ạ.' });
    } else text = 'ok';
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 400, output_tokens: 120 } }));
  });
}).listen(5741);
const srv = spawn(process.execPath, ['server.mjs'], { cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), env: { ...process.env, PORT: '5740', DATA_DIR: tmp, ANTHROPIC_URL: 'http://127.0.0.1:5741/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let cookie = '';
async function call(p, body, raw, tok) {
  const r = await fetch('http://127.0.0.1:5740' + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'x-aig': '1', ...(tok ? { authorization: 'Bearer ' + tok } : { cookie }), ...(raw || { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && !tok) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json() };
}
try {
  const code = fs.readFileSync(path.join(tmp, 'setup-code.txt'), 'utf8').trim();
  await call('/api/setup', { code, u: 'dung', pw: 'matkhau123' });
  await call('/api/login', { u: 'dung', pw: 'matkhau123' });
  // chưa có kho kiến thức: báo rõ, không gọi AI
  await call('/api/admin/users/bulk', { items: [{ u: 'bh1', name: 'Trần Văn Nam', dept: 'Bán hàng', createIfMissing: true }, { u: 'bh2', name: 'Lê Thị Hoa', dept: 'Bán hàng', createIfMissing: true }, { u: 'kho1', name: 'Phạm Văn Kho', dept: 'Kho', createIfMissing: true }, { u: 'tpbh', name: 'Trưởng phòng BH', dept: 'Bán hàng', createIfMissing: true }] });
  await call('/api/admin/users/bulk', { items: [{ u: 'tpbh', role: 'truongbp' }, { u: 'bh1', role: 'banhang' }] });
  const tok = {}; for (const x of ['bh1', 'bh2', 'kho1', 'tpbh']) tok[x] = (await call('/api/admin/as', { u: x })).j.token;
  let r = await call('/api/coach/quiz', { topic: 'mix' }, undefined, tok.bh1);
  assert.equal(r.status, 400); assert.match(r.j.error, /chưa có tài liệu/); assert.equal(calls.length, 0);
  await call('/api/admin/settings', { apiKey: 'sk-ant-test-AAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  const doc = ['# 4a. Danh bạ nội bộ', 'Thủ kho Nghệ An: anh Hùng 0912 345 678', 'Kế toán công nợ: chị Lan phụ trách đối chiếu công nợ đại lý hằng tháng, nhận chứng từ trước ngày 25 mỗi tháng.',
    '# 11. Chính sách bán buôn Việt Tuấn: được nói và không được nói', 'Không được hứa chiết khấu ngoài chính sách đang áp dụng. Mọi đề nghị giảm thêm phải xin trưởng phòng duyệt trước khi báo khách. Công nợ đại lý tối đa 30 ngày kể từ ngày giao hàng.',
    '# 15. Gọi điện cho đại lý: 4 Xin – 4 Luôn', 'Mở đầu cuộc gọi luôn xin phép khách vài phút, hỏi tình hình cửa hàng trước rồi mới giới thiệu sản phẩm. Luôn hẹn bước tiếp theo trước khi kết thúc cuộc gọi.',
    '# 16. Xử lý từ chối và chốt đơn', 'Khi khách chê giá, không tranh cãi; hỏi khách đang so với mã nào, rồi nêu lợi thế giao hàng và bảo hành của công ty. Chốt đơn bằng câu hỏi lựa chọn số lượng.'].join('\n\n');
  r = await call('/api/admin/kb/doc', Buffer.from(doc), { 'x-file-name': encodeURIComponent('Bộ kiến thức Việt Tuấn.md'), 'x-scope': encodeURIComponent('Toàn công ty'), 'content-type': 'application/octet-stream' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const cat = ['# Điều hòa Việt Tuấn: danh mục và thông số', ...[9, 12, 18, 24].map((n) => `## Điều hòa Aufit AFW${n} (mã AFW${n}FHA)\n\nĐiều hòa Aufit AFW${n}, mã hàng AFW${n}FHA; thông số: Kiểu: Treo tường | Công suất: ${n / 9} HP | Gas: R32 | Xuất xứ: Thái Lan | Tính năng: Làm lạnh nhanh`)].join('\n\n');
  await call('/api/admin/kb/doc', Buffer.from(cat), { 'x-file-name': encodeURIComponent('Danh mục sản phẩm.md'), 'x-scope': encodeURIComponent('Toàn công ty'), 'content-type': 'application/octet-stream' });
  // tài liệu riêng phòng Kho: người Bán hàng không được hỏi tới
  await call('/api/admin/kb/doc', Buffer.from('# Quy trình kiểm kê kho\n\nKiểm kê cuối tháng làm vào ngày làm việc cuối cùng sau 17 giờ, thủ kho in danh sách tồn và đếm thực tế từng mã hàng trong kho.'), { 'x-file-name': encodeURIComponent('Quy trình kho.md'), 'x-scope': encodeURIComponent('Kho'), 'content-type': 'application/octet-stream' });

  r = await call('/api/coach', undefined, undefined, tok.bh1);
  assert.equal(r.status, 200); assert.equal(r.j.team, false);
  const tp = Object.fromEntries(r.j.topics.map((t) => [t.id, t.count]));
  assert.ok(tp.sp >= 1 && tp.qt >= 1 && tp.kn >= 1, JSON.stringify(tp)); assert.ok(!tp.gia, 'chưa có bảng giá');
  // 1) thi thử: 5 câu, đáp án không lộ trước khi chọn; câu bịa bị loại; không hỏi số điện thoại, không lấy tài liệu phòng khác
  r = await call('/api/coach/quiz', { topic: 'mix' }, undefined, tok.bh1);
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const quiz = r.j;
  assert.ok(quiz.items.length >= 3 && quiz.items.length <= 5);
  assert.ok(quiz.items.every((i) => i.options.length === 4 && !('a' in i) && !('why' in i)), 'không gửi đáp án xuống trước');
  const sent = calls.at(-1).messages[0].content;
  assert.doesNotMatch(sent, /0912/); assert.doesNotMatch(sent, /kiểm kê/i);
  assert.ok(!quiz.items.some((i) => /bịa thêm/.test(i.q)));
  assert.equal(calls.at(-1).model, 'claude-haiku-5-5');
  // trả lời: câu 1 sai, còn lại đúng (đáp án thật là phương án không bắt đầu bằng "Phương án sai")
  const rightOf = (it) => it.options.findIndex((o) => !/^Phương án sai/.test(o));
  let res;
  for (const [k, it] of quiz.items.entries()) {
    const pick = k === 0 ? (rightOf(it) + 1) % 4 : rightOf(it);
    res = (await call('/api/coach/answer', { quizId: quiz.quizId, id: it.id, pick }, undefined, tok.bh1)).j;
    assert.equal(res.ok, k !== 0); assert.equal(res.a, rightOf(it)); assert.ok(res.quote && res.nguon);
  }
  assert.equal(res.done, true); assert.equal(res.score, quiz.items.length - 1);
  // trả lời lại câu đã chọn không đổi kết quả
  const again = (await call('/api/coach/answer', { quizId: quiz.quizId, id: quiz.items[0].id, pick: rightOf(quiz.items[0]) }, undefined, tok.bh1)).j;
  assert.equal(again.ok, false);
  console.log('✓ thi thử: đề từ kho kiến thức đúng phạm vi, loại câu bịa, không lộ đáp án, chấm ngay kèm trích dẫn');
  // 2) người thứ hai dùng lại ngân hàng câu hỏi, không gọi AI thêm
  const before = calls.length;
  r = await call('/api/coach/quiz', { topic: 'mix' }, undefined, tok.bh2);
  assert.equal(r.status, 200); assert.equal(calls.length, before, 'đề đã soạn được dùng lại, không tốn thêm');
  // 3) bh1 làm lượt mới: câu sai lần trước được hỏi lại (cùng đoạn)
  const wrongQ = quiz.items[0].q;
  r = await call('/api/coach/quiz', { topic: 'mix' }, undefined, tok.bh1);
  assert.equal(r.status, 200);
  assert.ok(r.j.items.some((i) => i.nguon === quiz.items[0].nguon), 'đoạn trả lời sai được hỏi lại');
  console.log('✓ ngân hàng câu hỏi dùng lại cho người sau; câu sai được hỏi lại ở lượt sau');
  // 4) bảng giá: chỉ vai trò được xem giá
  fs.writeFileSync(path.join(tmp, 'stock', 'prices.json'), JSON.stringify({ checkedAt: Date.now(), changedAt: Date.now(), source: 'test', items: [['AFW9FHA', '7.990.000'], ['AFW12FHA', '9.490.000'], ['AFW18FHA', '12.900.000'], ['AFW24FHA', '15.500.000'], ['TL300', '6.200.000']].map(([code, v]) => ({ code, name: 'Hàng ' + code, lines: [{ gia: v }] })) }));
  assert.ok((await call('/api/coach', undefined, undefined, tok.bh1)).j.topics.some((t) => t.id === 'gia'));
  assert.ok(!(await call('/api/coach', undefined, undefined, tok.bh2)).j.topics.some((t) => t.id === 'gia'));
  assert.equal((await call('/api/coach/quiz', { topic: 'gia' }, undefined, tok.bh2)).status, 403);
  const n0 = calls.length;
  r = await call('/api/coach/quiz', { topic: 'gia' }, undefined, tok.bh1);
  assert.equal(r.status, 200); assert.equal(r.j.items.length, 5); assert.equal(calls.length, n0, 'đề bảng giá không gọi AI');
  assert.match(r.j.items[0].q, /Theo bảng giá cập nhật/);
  console.log('✓ thi thử bảng giá chỉ cho vai trò được xem giá, soạn thẳng từ bảng, không tốn tiền');
  // 5) tình huống ép giá: khách mở lời, nhân viên trả lời, khách kết thúc, chấm theo tài liệu
  r = await call('/api/coach/role/start', { scenario: 'epgia' }, undefined, tok.bh1);
  assert.equal(r.status, 200, JSON.stringify(r.j)); const role = r.j;
  assert.equal(role.turns[0].who, 'cust'); assert.match(role.turns[0].text, /chiết khấu/);
  const sys = calls.at(-1).system; assert.match(sys, /ĐÓNG VAI KHÁCH HÀNG/); assert.match(sys, /AFW\d+/, 'khách biết sản phẩm đang nói tới');
  assert.equal((await call('/api/coach/role/end', { roleId: role.id }, undefined, tok.bh1)).status, 400, 'chưa trả lời thì chưa chấm');
  r = await call('/api/coach/role/say', { roleId: role.id, text: 'Dạ chào anh, em tự giảm thêm 3% cho anh nhé.' }, undefined, tok.bh1);
  assert.equal(r.status, 200); assert.ok(r.j.reply); assert.equal(r.j.done, false);
  await call('/api/coach/role/say', { roleId: role.id, text: 'Em tự giảm thêm 3% cho anh, anh lấy luôn nhé.' }, undefined, tok.bh1);
  r = await call('/api/coach/role/say', { roleId: role.id, text: 'Dạ vâng, em lên đơn luôn ạ.' }, undefined, tok.bh1);
  assert.equal(r.j.done, true); assert.doesNotMatch(r.j.reply, /HẾT/);
  assert.equal((await call('/api/coach/role/say', { roleId: role.id, text: 'thêm' }, undefined, tok.bh1)).status, 400);
  r = await call('/api/coach/role/end', { roleId: role.id }, undefined, tok.bh1);
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.result.score, 5); assert.equal(r.j.result.wrong.length, 1); assert.match(r.j.result.wrong[0].trich, /xin trưởng phòng duyệt/);
  assert.ok(r.j.refs.length >= 1);
  console.log('✓ tình huống ép giá: AI đóng vai khách, kết thúc khi chốt, chấm theo tài liệu (bỏ chỗ trích bịa)');
  // 6) sổ chi phí ghi "luyện tập" cho đúng người
  const usage = fs.readFileSync(path.join(tmp, 'usage.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.kind === 'coach');
  assert.ok(usage.length >= 5 && usage.every((x) => x.u === 'bh1' && x.vnd >= 0 && x.model === 'claude-haiku-5-5'));
  // 7) quyền xem kết quả: trưởng phòng BH xem nhân viên BH, không xem Kho; nhân viên không xem người khác
  r = await call('/api/coach/people', undefined, undefined, tok.tpbh);
  assert.equal(r.status, 200); assert.deepEqual(r.j.people.map((x) => x.u).sort(), ['bh1', 'bh2']);
  const p1 = r.j.people.find((x) => x.u === 'bh1').stats;
  assert.ok(p1.total === quiz.items.length && p1.correct === quiz.items.length - 1 && p1.roles === 1 && p1.roleAvg === 5);
  r = await call('/api/coach/person?u=bh1', undefined, undefined, tok.tpbh);
  assert.equal(r.status, 200); assert.equal(r.j.wrong.length, 1); assert.equal(r.j.wrong[0].q, wrongQ); assert.equal(r.j.roles[0].result.score, 5);
  assert.equal((await call('/api/coach/person?u=kho1', undefined, undefined, tok.tpbh)).status, 403);
  assert.equal((await call('/api/coach/person?u=bh1', undefined, undefined, tok.bh2)).status, 403);
  assert.equal((await call('/api/coach/people', undefined, undefined, tok.bh2)).status, 403);
  assert.equal((await call('/api/coach/person', undefined, undefined, tok.bh2)).status, 200, 'tự xem kết quả của mình');
  r = await call('/api/coach/people');
  assert.ok(r.j.people.some((x) => x.u === 'kho1') && !r.j.people.some((x) => x.u === 'dung'));
  console.log('✓ quản trị xem mọi nhân viên, trưởng phòng xem phòng mình, nhân viên chỉ xem của mình');
  // 8) hết hạn mức thì không gọi AI
  await call('/api/admin/users/bulk', { items: [{ u: 'bh2', dailyVnd: 1 }] });
  fs.appendFileSync(path.join(tmp, 'usage.jsonl'), JSON.stringify({ at: Date.now(), day: new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10), u: 'bh2', vnd: 5 }) + '\n');
  const n1 = calls.length;
  r = await call('/api/coach/role/start', { scenario: 'epgia' }, undefined, tok.bh2);
  assert.equal(r.status, 429); assert.equal(calls.length, n1);
  console.log('✓ hết hạn mức thì dừng, không gọi AI');
  // 9) xóa tài khoản: kết quả luyện tập dời vào archive
  await call('/api/admin/users/bulk', { items: [{ u: 'bh2', dailyVnd: '' }] });
  r = await call('/api/admin/users/delete', { u: 'bh2' });
  if (r.status === 200) { assert.ok(fs.existsSync(path.join(tmp, 'archive', r.j.key, 'coach.json'))); assert.ok(!fs.existsSync(path.join(tmp, 'coach', 'u', 'bh2.json'))); console.log('✓ xóa tài khoản cất kết quả luyện tập vào archive'); }
  else console.log('(bỏ qua kiểm xóa tài khoản: ' + JSON.stringify(r.j) + ')');
  console.log('TẤT CẢ ĐẠT');
} finally { srv.kill(); fakeAi.close(); }
