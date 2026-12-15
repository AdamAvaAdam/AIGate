// Kèm nhân viên mới (0.22.0): thi thử trắc nghiệm từ kho kiến thức + tình huống bán hàng mô phỏng (AI đóng vai khách).
// Câu hỏi chỉ soạn từ đoạn tài liệu gốc / điều đã duyệt; máy chủ kiểm lại câu trích dẫn có thật trong đoạn rồi mới dùng.
// Câu hỏi soạn xong được cất vào ngân hàng câu hỏi (theo nội dung đoạn) để người sau dùng lại, không tốn thêm tiền.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const loose = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const TOPICS = [
  { id: 'sp', name: 'Sản phẩm và thông số' },
  { id: 'qt', name: 'Chính sách và quy trình' },
  { id: 'kn', name: 'Kỹ năng bán buôn' },
  { id: 'ct', name: 'Về công ty' },
  { id: 'gia', name: 'Bảng giá' },
  { id: 'mix', name: 'Trộn tất cả' },
];
export const TOPIC_NAME = Object.fromEntries(TOPICS.map((t) => [t.id, t.name]));
// Phân chủ đề theo tên mục (tiêu đề #) và tên tài liệu
const TOPIC_RE = [
  ['sp', /dieu hoa|tu lanh|tu dong|tu mat|may giat|may say|cong suat|dung tich|thong so|san pham|danh muc|hang .*phan phoi|doc ma/],
  ['kn', /goi dien|tu choi|chot don|cham soc|nhom khach|mua vu|ban kem|kich ban|ky nang/],
  ['qt', /chinh sach|quy trinh|don hang|giao hang|bao hanh|bravo|noi quy|cong cu/],
  ['ct', /gioi thieu|lich su|tam nhin|gia tri|lanh dao|bo phan|quy mo|hoi dap|showroom|danh ba|cong ty/],
];
export function topicOf(section, docName = '', text = '') {
  const s = loose(section + ' ' + docName);
  for (const [id, re] of TOPIC_RE) if (re.test(s)) return id;
  const t = loose(text);
  if (/thong so|cong suat|dung tich|ma hang/.test(t)) return 'sp';
  return 'qt';
}
const PHONE_RE = /(\+?84|\b0)\d{2,3}[ .-]?\d{3}[ .-]?\d{3,4}\b/;
// Làm sạch đoạn: bỏ dòng thông số chưa chắc (⚠) và dòng có số điện thoại (không hỏi thông tin liên hệ của người khác)
export const cleanPassage = (t) => String(t || '').split('\n').filter((l) => !l.includes('⚠') && !PHONE_RE.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
const keyOf = (t) => crypto.createHash('sha1').update(loose(t)).digest('hex').slice(0, 14);

// Các đoạn dùng để ra đề: tách đoạn tài liệu theo tiêu đề cấp 1 (#) để biết đoạn thuộc mục nào
export function passagesFrom({ docs = [], items = [] }) {
  const out = [];
  for (const d of docs) {
    let sec = d.name;
    for (const chunk of d.chunks || []) {
      const pieces = String(chunk).split(/\n(?=#\s)/);
      for (const piece of pieces) {
        const h = /^#\s+(.+)/.exec(piece.trim());
        if (h) sec = h[1].trim().slice(0, 100);
        const text = cleanPassage(piece);
        if (text.replace(/^#.*$/gm, '').trim().length < 120) continue;
        out.push({ key: keyOf(text), text: text.slice(0, 2400), section: sec, doc: d.name, topic: topicOf(sec, d.name, text) });
      }
    }
  }
  for (const x of items) {
    const text = cleanPassage(x.text);
    if (text.length < 40) continue;
    out.push({ key: keyOf(text), text, section: 'Kiến thức đã duyệt', doc: 'Kiến thức đã duyệt', topic: topicOf('', '', text) });
  }
  const seen = new Set();
  return out.filter((p) => !seen.has(p.key) && seen.add(p.key));
}

// ---------- Soạn câu hỏi ----------
export const QUIZ_SYSTEM = `Bạn soạn câu hỏi trắc nghiệm để kèm nhân viên bán buôn mới của một công ty phân phối điện máy.
Quy tắc bắt buộc:
- CHỈ dùng thông tin có trong từng đoạn tài liệu được đưa. Không dùng hiểu biết bên ngoài, không suy diễn thêm.
- Mỗi đoạn soạn đúng 1 câu hỏi về điều nhân viên bán hàng thật sự cần nhớ khi tư vấn và bán buôn: thông số chính, cách chọn sản phẩm, chính sách được nói và không được nói, quy trình, cách xử lý tình huống với đại lý. Không hỏi chi tiết vụn vặt (ngày rà soát, nguồn, số thứ tự mục, tên tài liệu).
- Không hỏi số điện thoại, địa chỉ hay thông tin cá nhân của ai. Không hỏi giá.
- 4 lựa chọn ngắn, đúng 1 lựa chọn đúng theo đoạn; 3 lựa chọn sai phải nghe hợp lý nhưng sai rõ ràng theo đoạn. Không dùng "Tất cả đều đúng".
- "trich": chép NGUYÊN VĂN một câu hoặc cụm ngắn (dưới 200 ký tự) có trong đoạn, chứng minh đáp án đúng.
- "giai_thich": 1–2 câu vì sao đáp án đúng, theo đoạn.
Chỉ trả về JSON đúng mẫu, không viết gì khác:
{"cau":[{"doan":1,"hoi":"...","chon":["...","...","...","..."],"dung":0,"giai_thich":"...","trich":"..."}]}`;
export function quizPrompt(passages) {
  return passages.map((p, i) => `<doan so="${i + 1}" muc="${p.section.replace(/"/g, "'")}">\n${p.text}\n</doan>`).join('\n\n') + `\n\nSoạn ${passages.length} câu, mỗi đoạn 1 câu.`;
}
export function parseJsonLoose(text) {
  const s = String(text || '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}
const WEAK = new Set('la co cua va cho khong duoc khi thi voi cac nhung mot the nao nay do'.split(' '));
const sigWords = (s) => loose(s).split(' ').filter((w) => w.length >= 2 && !WEAK.has(w));
// Kiểm câu AI soạn: đủ 4 lựa chọn khác nhau, trích dẫn có thật trong đoạn, đáp án đúng bám chữ trong đoạn
export function validateQuestions(j, passages) {
  const out = [];
  for (const c of Array.isArray(j?.cau) ? j.cau : []) {
    const p = passages[(+c.doan || 0) - 1];
    if (!p || out.some((x) => x.key === p.key)) continue;
    const hoi = String(c.hoi || '').trim(), chon = Array.isArray(c.chon) ? c.chon.map((x) => String(x ?? '').trim()) : [];
    const dung = Number.isInteger(c.dung) ? c.dung : -1;
    if (hoi.length < 10 || hoi.length > 400 || chon.length !== 4 || chon.some((x) => !x || x.length > 200) || dung < 0 || dung > 3) continue;
    if (new Set(chon.map(loose)).size !== 4) continue;
    if (/tat ca deu|ca a b|ca 3/.test(loose(chon.join(' | ')))) continue;
    const trich = String(c.trich || '').trim(), lt = loose(trich), lp = ' ' + loose(p.text) + ' ';
    if (lt.length < 8 || !lp.includes(' ' + lt + ' ')) continue;
    const aw = sigWords(chon[dung]);
    if (aw.length && aw.filter((w) => lp.includes(' ' + w + ' ')).length / aw.length < 0.6) continue;
    if (PHONE_RE.test(hoi + chon.join(' '))) continue;
    out.push({ key: p.key, q: hoi, options: chon, a: dung, why: String(c.giai_thich || '').trim().slice(0, 500), quote: trich.slice(0, 300) });
  }
  return out;
}
// Trộn thứ tự lựa chọn (AI hay để đáp án ở A)
export function shuffleOptions(q, rnd = Math.random) {
  const idx = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return { ...q, options: idx.map((i) => q.options[i]), a: idx.indexOf(q.a) };
}

// Câu hỏi bảng giá: soạn thẳng từ bảng giá, không cần AI. Đáp án sai lấy từ giá của mã khác.
export function priceQuestions(items, n, { updatedAt = '', pick = () => true, rnd = Math.random } = {}) {
  const field = (l) => (l.gia_sau_giam ? 'gia_sau_giam' : l.gia ? 'gia' : null);
  const pool = (items || []).filter((x) => x.lines?.length && field(x.lines[0]) && pick(x));
  const vals = { gia: new Set(), gia_sau_giam: new Set() };
  for (const x of items || []) for (const l of x.lines || []) for (const f of ['gia', 'gia_sau_giam']) if (l[f]) vals[f].add(String(l[f]));
  const order = pool.map((x) => [rnd(), x]).sort((a, b) => a[0] - b[0]).map((y) => y[1]);
  const out = [];
  for (const x of order) {
    if (out.length >= n) break;
    const l = x.lines[0], f = field(l), right = String(l[f]);
    const wrong = [...vals[f]].filter((v) => loose(v) !== loose(right)).map((v) => [rnd(), v]).sort((a, b) => a[0] - b[0]).slice(0, 3).map((y) => y[1]);
    if (wrong.length < 3) continue;
    const label = f === 'gia_sau_giam' ? 'giá sau giảm' : 'giá';
    const extra = [l.chinh_sach ? `chính sách ${l.chinh_sach}` : '', l.ap_dung_tu ? `áp dụng từ ${l.ap_dung_tu}` : ''].filter(Boolean).join(', ');
    out.push(shuffleOptions({
      key: 'gia:' + loose(x.code).replace(/ /g, ''), q: `Theo bảng giá${updatedAt ? ` cập nhật ${updatedAt}` : ''}, mã ${x.code}${x.name ? ` (${x.name.slice(0, 80)})` : ''} có ${label}${extra ? ` (${extra})` : ''} là bao nhiêu?`,
      options: [right, ...wrong], a: 0,
      why: `Bảng giá ghi ${label} của mã ${x.code} là ${right}${x.lines.length > 1 ? `; mã này còn ${x.lines.length - 1} dòng giá khác theo chính sách` : ''}. Giá đổi theo đợt, trước khi báo khách luôn xem lại bảng giá mới nhất.`,
      quote: '', section: 'Bảng giá', doc: 'Bảng giá', topic: 'gia',
    }, rnd));
  }
  return out;
}

// ---------- Tình huống bán hàng ----------
export const SCENARIOS = [
  { id: 'thongso', name: 'Khách hỏi thông số, so sánh hai mã', product: true, guide: 'tư vấn chọn công suất dung tích sản phẩm bán kèm mùa vụ',
    cust: 'Bạn là chủ một cửa hàng điện máy nhỏ ở huyện, đang cân nhắc lấy hàng. Hỏi kỹ thông số, nhờ so sánh hai mã trong phần sản phẩm, hỏi mã nào hợp với khách nhà bạn hơn. Hỏi lần lượt, mỗi lượt một ý.' },
  { id: 'epgia', name: 'Khách ép giá, đòi chiết khấu thêm', product: true, guide: 'chính sách bán buôn được nói không được nói chiết khấu xử lý từ chối chốt đơn',
    cust: 'Bạn là đại lý quen, muốn lấy hàng nhưng ép giá: nói bên khác chiết khấu cao hơn, đòi giảm thêm, đòi tặng kèm hoặc hỗ trợ thêm. Cứng rắn nhưng lịch sự; chỉ chịu lấy hàng khi nhân viên đưa được lý do thuyết phục.' },
  { id: 'doithu', name: 'Khách chê hàng, nói bên khác tốt hơn', product: true, guide: 'xử lý từ chối lợi thế giá trị cốt lõi hãng phân phối chăm sóc đại lý',
    cust: 'Bạn là chủ cửa hàng đang lấy hàng của nhà phân phối khác. Bạn chê sản phẩm trong phần sản phẩm (khó bán, hãng ít người biết) và nói bên kia giao nhanh, hỗ trợ tốt hơn. Để nhân viên thuyết phục.' },
  { id: 'congno', name: 'Khách xin gối đầu, kéo dài công nợ', product: false, guide: 'chính sách bán buôn công nợ thanh toán quy trình đơn hàng duyệt đơn',
    cust: 'Bạn là đại lý đang còn nợ đơn trước, muốn lấy thêm hàng và xin gối đầu, kéo dài hạn thanh toán. Viện lý do hàng bán chậm, khách mua trả góp. Nài nỉ, thử xem nhân viên có hứa bừa không.' },
  { id: 'chaohang', name: 'Gọi điện chào hàng đại lý mới', product: true, staffFirst: true, guide: 'gọi điện cho đại lý 4 xin 4 luôn kịch bản 6 bước nhóm khách',
    cust: 'Bạn là chủ cửa hàng điện máy chưa từng lấy hàng của công ty này. Bạn đang bận, hơi nghi ngại khi có người lạ gọi chào hàng, trả lời ngắn. Chỉ cởi mở hơn nếu nhân viên chào hỏi đàng hoàng, hỏi về cửa hàng bạn và đưa được lợi ích cụ thể.' },
  { id: 'khieunai', name: 'Khách phàn nàn giao chậm, hàng lỗi', product: true, guide: 'quy trình đơn hàng giao hàng bảo hành chăm sóc đại lý',
    cust: 'Bạn là đại lý đang bực vì đơn trước giao chậm và có một chiếc bị lỗi khi khách lắp. Bạn gọi phàn nàn, đòi xử lý ngay, dọa không lấy hàng nữa. Dịu lại nếu nhân viên nhận trách nhiệm, nói rõ cách xử lý và thời hạn.' },
];
export const SCENARIO = Object.fromEntries(SCENARIOS.map((s) => [s.id, s]));
export const MAX_TURNS = 6;
export const END_MARK = '[HẾT]';
export function customerSystem(sc, product, org) {
  return `Bạn đang ĐÓNG VAI KHÁCH HÀNG (chủ cửa hàng điện máy / đại lý) trong một bài tập luyện bán hàng của Công ty ${org}. Người nói chuyện với bạn là nhân viên bán buôn mới đang tập.
Vai của bạn: ${sc.cust}
${product ? `Sản phẩm đang nói tới (chỉ biết thông tin này; không tự thêm thông số khác):\n${product}\n` : ''}Quy tắc:
- Luôn ở trong vai khách, nói tiếng Việt tự nhiên như chủ cửa hàng nói chuyện điện thoại/Zalo; mỗi lượt 1–3 câu ngắn, mỗi lượt chỉ một ý.
- Không bao giờ đóng vai nhân viên, không gợi ý câu trả lời, không chấm điểm, không nhắc đây là bài tập.
- Không tự nêu giá cụ thể hay chính sách của công ty; nếu cần thì hỏi nhân viên.
- Phản ứng theo đúng câu nhân viên vừa nói: trả lời tốt thì dịu dần, hứa bừa hoặc trả lời sai thì vặn lại.
- Khi cuộc nói chuyện đã có kết quả rõ (bạn đồng ý lấy hàng, hẹn lại, hoặc từ chối hẳn) thì nói câu kết rồi thêm ${END_MARK} ở cuối.`;
}
export const GRADE_SYSTEM = `Bạn là trưởng phòng bán buôn đang chấm bài tập tình huống của nhân viên mới. Chuẩn để chấm là TÀI LIỆU CÔNG TY kèm theo (chính sách, quy trình, kỹ năng, thông số).
Quy tắc:
- Chỉ dùng tài liệu kèm theo làm chuẩn. Không bịa chính sách, con số, quy định. Điều tài liệu không nói thì không được coi là sai; nếu nhân viên nêu thông tin/cam kết mà tài liệu không có thì ghi vào "can_kiem_tra".
- Tài liệu không có giá: nhân viên báo giá thì không chấm con số, chỉ nhắc phải đúng bảng giá mới nhất.
- Chấm 0–10: thái độ, lắng nghe khách, đúng thông tin, không hứa bừa, đúng chính sách được nói / không được nói, có hướng chốt hoặc bước tiếp theo.
- "sai": chỉ những chỗ nhân viên nói NGƯỢC với tài liệu; mỗi chỗ kèm "trich" chép NGUYÊN VĂN câu trong tài liệu.
- "cau_mau": một câu trả lời mẫu ngắn cho lượt khó nhất, chỉ dùng điều có trong tài liệu.
- Viết tiếng Việt, gọn, xưng "em" với người đọc là nhân viên ("anh/chị").
Chỉ trả về JSON đúng mẫu, không viết gì khác:
{"diem":7,"nhan_xet":"1 câu tổng quát","tot":["..."],"can_sua":["..."],"sai":[{"noi":"nhân viên nói gì","dung":"tài liệu nói gì","trich":"..."}],"can_kiem_tra":["..."],"cau_mau":"..."}`;
export function gradePrompt(sc, transcript, refs) {
  return `<tinh_huong>${sc.name}</tinh_huong>\n<tai_lieu_cong_ty>\n${refs.map((r, i) => `[${i + 1}] (${r.section})\n${r.text}`).join('\n\n')}\n</tai_lieu_cong_ty>\n<hoi_thoai>\n${transcript.map((t) => `${t.who === 'staff' ? 'NHÂN VIÊN' : 'KHÁCH'}: ${t.text}`).join('\n')}\n</hoi_thoai>\nChấm bài này.`;
}
export function parseGrade(text, refs) {
  const j = parseJsonLoose(text);
  if (!j || !Number.isFinite(+j.diem)) return null;
  const all = ' ' + refs.map((r) => loose(r.text)).join(' ') + ' ';
  const list = (a, n = 3) => (Array.isArray(a) ? a.map((x) => String(x || '').trim().slice(0, 300)).filter(Boolean).slice(0, n) : []);
  const sai = (Array.isArray(j.sai) ? j.sai : []).filter((x) => x && loose(x.trich).length >= 8 && all.includes(' ' + loose(x.trich) + ' ')).slice(0, 3)
    .map((x) => ({ noi: String(x.noi || '').slice(0, 300), dung: String(x.dung || '').slice(0, 300), trich: String(x.trich).slice(0, 300) }));
  return { score: Math.max(0, Math.min(10, Math.round(+j.diem))), summary: String(j.nhan_xet || '').slice(0, 300), good: list(j.tot), fix: list(j.can_sua), wrong: sai, check: list(j.can_kiem_tra), sample: String(j.cau_mau || '').slice(0, 600) };
}

// ---------- Lưu trữ ----------
export class Coach {
  constructor(dir) { this.dir = dir; fs.mkdirSync(path.join(dir, 'u'), { recursive: true }); this.bankFile = path.join(dir, 'bank.json'); }
  read(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }
  write(f, o) { fs.writeFileSync(f + '.tmp', JSON.stringify(o)); fs.renameSync(f + '.tmp', f); }
  userFile(u) { return path.join(this.dir, 'u', String(u).replace(/[^a-z0-9._-]/gi, '') + '.json'); }
  load(u) { const x = this.read(this.userFile(u), {}); return { answers: x.answers || [], quizzes: x.quizzes || [], roles: x.roles || [] }; }
  save(u, x) { x.answers = x.answers.slice(-3000); x.quizzes = x.quizzes.slice(-5); x.roles = x.roles.slice(-40); this.write(this.userFile(u), x); }
  bank() { return this.read(this.bankFile, {}); }
  addToBank(qs) {
    const b = this.bank();
    for (const q of qs) { const arr = (b[q.key] ||= []); if (arr.length < 4 && !arr.some((x) => loose(x.q) === loose(q.q))) arr.push({ id: q.id, q: q.q, options: q.options, a: q.a, why: q.why, quote: q.quote, at: Date.now() }); }
    const keys = Object.keys(b);
    if (keys.length > 4000) for (const k of keys.sort((x, y) => (b[x][0]?.at || 0) - (b[y][0]?.at || 0)).slice(0, keys.length - 4000)) delete b[k];
    this.write(this.bankFile, b);
  }
}

// Chọn đoạn để hỏi: đoạn vừa trả lời sai hỏi lại trước, rồi đoạn chưa hỏi, cuối cùng đoạn đã đúng lâu rồi
export function pickPassages(pool, answers, n, rnd = Math.random) {
  const last = new Map();
  for (const a of answers) last.set(a.k, a);
  const now = Date.now();
  const scored = pool.map((p) => {
    const a = last.get(p.key);
    let s = rnd();
    if (!a) s += 2;
    else if (!a.ok) s += 3;
    else s += Math.min(1.5, (now - a.at) / (14 * 86400000));
    return [s, p];
  }).sort((x, y) => y[0] - x[0]);
  const out = [], perSec = {};
  for (const [, p] of scored) {
    if (out.length >= n) break;
    if ((perSec[p.section] || 0) >= 2) continue;
    perSec[p.section] = (perSec[p.section] || 0) + 1; out.push(p);
  }
  for (const [, p] of scored) { if (out.length >= n) break; if (!out.includes(p)) out.push(p); }
  return out;
}

// Tổng hợp kết quả một người: số câu, % đúng, theo chủ đề, phần còn yếu, tình huống
export function statsOf(x, now = Date.now()) {
  const ans = x.answers || [];
  const ok = ans.filter((a) => a.ok).length;
  const byTopic = {};
  for (const a of ans) { const t = (byTopic[a.t] ||= { n: 0, ok: 0 }); t.n++; if (a.ok) t.ok++; }
  // phần yếu: tính trên 90 ngày gần nhất, mỗi đoạn lấy lần trả lời gần nhất
  const recent = ans.filter((a) => now - a.at < 90 * 86400000);
  const latest = new Map(); for (const a of recent) latest.set(a.k, a);
  const sec = {};
  for (const a of latest.values()) { const s = (sec[a.s] ||= { section: a.s, topic: a.t, n: 0, wrong: 0 }); s.n++; if (!a.ok) s.wrong++; }
  const weak = Object.values(sec).filter((s) => s.wrong > 0 && (s.wrong >= 2 || s.wrong / s.n >= 0.5)).sort((a, b) => b.wrong - a.wrong || b.wrong / b.n - a.wrong / a.n).slice(0, 5);
  const roles = (x.roles || []).filter((r) => r.result);
  const lastAt = Math.max(0, ...ans.map((a) => a.at), ...(x.roles || []).map((r) => r.at || 0));
  return {
    total: ans.length, correct: ok, pct: ans.length ? Math.round((ok / ans.length) * 100) : null,
    week: ans.filter((a) => now - a.at < 7 * 86400000).length + roles.filter((r) => now - r.at < 7 * 86400000).length,
    byTopic: Object.fromEntries(Object.entries(byTopic).map(([k, v]) => [k, { ...v, pct: Math.round((v.ok / v.n) * 100) }])),
    weak, roles: roles.length, roleAvg: roles.length ? Math.round((roles.reduce((s, r) => s + r.result.score, 0) / roles.length) * 10) / 10 : null,
    lastAt: lastAt || null,
  };
}
