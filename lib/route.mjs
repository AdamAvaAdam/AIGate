// Chọn mô hình theo độ khó câu hỏi (0.17.0).
// Bậc 1 = mô hình thường (Haiku, rẻ, mặc định), bậc 2 = mô hình kỹ (Sonnet), bậc 3 = mô hình rất kỹ (Opus, chỉ khi quản trị bật).
// Dấu hiệu rõ ràng thì quyết ngay (không tốn gì); còn lại hỏi nhanh mô hình thường một câu "1/2/3" (khoảng 1đ).

export const plain = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

// Việc cần suy luận nhiều bước, viết dài hoặc cân nhắc (đã bỏ dấu)
const HARD = [
  'phan tich', 'so sanh', 'danh gia', 'chien luoc', 'ke hoach', 'du bao', 'du doan', 'toi uu', 'phuong an', 'de xuat',
  'tai sao', 'vi sao', 'nguyen nhan', 'giai thich', 'tu van', 'nen chon', 'nen lam', 'co nen',
  'hop dong', 'dieu khoan', 'phap ly', 'luat', 'nghi dinh', 'thong tu', 'thue', 'quyet toan', 'doi chieu', 'kiem toan',
  'bao cao tong hop', 'tong hop', 'tom tat', 'xu huong', 'doanh thu', 'loi nhuan', 'bien loi nhuan', 'dong tien', 'cong no',
  'kpi', 'khoan', 'chi tieu', 'quy trinh', 'soan', 'viet bai', 'thu ngo', 'cong van', 'to trinh', 'de an', 'kich ban', 'dao tao',
  'cong thuc', 'macro', 'vba', 'sql', 'code', 'lap trinh', 'ham excel', 'pivot',
];
// Câu xã giao, xác nhận ngắn
const EASY = /^(chao|xin chao|hi|hello|alo|ok|oke|okay|vang|da|cam on|thanks|thank you|tks|ty|duoc roi|tot|hay|uh|um|u|co|khong|dung roi|chuan|good)\b[\s!.,?]*([a-z ]{0,20})?[!.?]*$/;

export function hardHits(text) {
  const t = ' ' + plain(text).replace(/[^a-z0-9]+/g, ' ') + ' ';
  return HARD.filter((k) => t.includes(' ' + k + ' '));
}
export const isPleasantry = (text) => EASY.test(plain(text).trim());

// Quyết bằng dấu hiệu. Trả { tier, why } hoặc null khi chưa rõ (cần hỏi nhanh).
// opts: { manualDeep, auto, guard, wantImage, files: [{name,size}], prevTier, maxOn }
const ORDER_RE = /(đơn|don hang|order|ra mã|ra ma|mã hàng|ma hang|lấy hàng|lay hang|khách đặt|khach dat)/i;
export function quickRoute(text, opts = {}) {
  const t = String(text || '').trim();
  const files = opts.files || [];
  if (opts.manualDeep) return { tier: 2, why: 'người dùng chọn Phân tích kỹ' };
  if (opts.auto === false) return { tier: 1, why: 'tự chọn mô hình đang tắt' };
  if (opts.guard) return { tier: 1, why: opts.guard };
  if (opts.wantImage) return { tier: 1, why: 'tạo ảnh' };
  // Ảnh đơn khách cần ra mã (0.27.0): đọc chữ viết tay/ảnh Zalo cần mô hình thường, mô hình nhanh hay đọc sót dòng
  if (files.some((f) => f.kind === 'image') && ORDER_RE.test(t)) return { tier: 2, why: 'đọc ảnh đơn khách' };
  if (!files.length && isPleasantry(t)) return { tier: 1, why: 'xã giao' };
  const hits = hardHits(t);
  // Hỏi tiếp trong cuộc trò chuyện đang trả lời kỹ: giữ mô hình cũ (đổi giữa chừng thì mất bộ nhớ đệm, trả lời lệch giọng)
  if (opts.prevTier >= 2 && t.length <= 600) return { tier: opts.prevTier, why: 'hỏi tiếp câu đang trả lời kỹ' };
  if (files.length >= 3) return { tier: 2, why: `${files.length} tệp đính kèm` };
  if (t.length > 2500) return { tier: 2, why: 'câu hỏi rất dài' };
  if (hits.length >= 3) return { tier: 2, why: 'nhiều dấu hiệu việc khó: ' + hits.slice(0, 3).join(', ') };
  if (!hits.length && t.length < 80 && files.length <= 1) return { tier: 1, why: 'câu ngắn, đơn giản' };
  return null;
}

export const CLASSIFY_SYSTEM = `Bạn phân loại độ khó câu hỏi gửi trợ lý AI nội bộ của một công ty thương mại (bán buôn điện máy, gia dụng). Chỉ trả về đúng MỘT chữ số:
1 = việc thường: tra cứu, hỏi nhanh, dịch, sửa câu chữ, tính đơn giản, đọc một file để lấy vài con số, soạn tin nhắn ngắn, trả lời theo mẫu.
2 = việc khó: phân tích số liệu nhiều bước, so sánh/đánh giá phương án, lập kế hoạch, giải thích nguyên nhân, soạn văn bản dài hoặc trang trọng (công văn, hợp đồng, tờ trình, kịch bản đào tạo), câu hỏi pháp lý/thuế, viết công thức Excel phức tạp, tổng hợp nhiều file.
3 = việc rất khó: quyết định lớn có rủi ro cao cần lập luận kỹ (chiến lược, tài chính, pháp lý phức tạp), phân tích sâu nhiều nguồn, bài toán nhiều ràng buộc.
Không chắc giữa hai mức thì chọn mức thấp hơn.`;

export function classifyPrompt(text, files = [], prevQ = '') {
  const f = files.length ? `\nTệp đính kèm: ${files.map((x) => `${x.name}${x.size ? ` (${Math.round(x.size / 1024)} KB)` : ''}`).join(', ')}` : '';
  const p = prevQ ? `\nCâu hỏi trước trong cùng cuộc trò chuyện: ${String(prevQ).slice(0, 300)}` : '';
  return `Câu hỏi: ${String(text || '(chỉ gửi tệp)').slice(0, 1500)}${f}${p}\n\nĐộ khó (1, 2 hoặc 3):`;
}
export function parseTier(reply) {
  const m = /[123]/.exec(String(reply || ''));
  return m ? +m[0] : 1;
}

// Bậc → mô hình. Bậc 3 khi chưa bật mô hình rất kỹ thì dùng bậc 2.
export function modelForTier(tier, s) {
  if (tier >= 3 && s.modelMax) return s.modelMax;
  if (tier >= 2) return s.modelDeep;
  return s.modelFast;
}
export function tierOfModel(model, s) {
  if (!model) return 1;
  if (s.modelMax && model === s.modelMax) return 3;
  if (s.escalateModel && model === s.escalateModel) return 3; // 0.56.0: mô hình chuyển sang khi làm không nổi
  if (model === s.modelDeep) return 2;
  return 1;
}
