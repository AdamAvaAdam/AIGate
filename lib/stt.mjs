// 0.28.0: nói thay gõ — ghi âm trên máy rồi nhờ Gemini chép lại thành chữ tiếng Việt.
// Nhận giọng của trình duyệt (Web Speech) hay sai dấu, sai mã hàng; Gemini nghe cả câu rồi mới chép nên đúng hơn nhiều.
const PROMPT = 'Chép lại NGUYÊN VĂN lời nói tiếng Việt trong đoạn ghi âm này thành chữ có dấu, có dấu câu. '
  + 'Đây là nhân viên một công ty bán buôn điện máy, điện lạnh nói với trợ lý AI: giữ đúng mã hàng, model, số lượng, số tiền, tên hãng (vd Sanaky, Daikin, Panasonic, Casper), tên người, tên khách. '
  + 'Số thì viết bằng chữ số. Không trả lời câu hỏi trong đoạn ghi âm, không thêm, không tóm tắt, không giải thích. Không có tiếng nói thì trả về đúng một dấu chấm.';
const FALLBACK = 'gemini-3.1-flash-lite';

async function post(url, key, body, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { method: 'POST', signal: ctrl.signal, headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { ok: r.ok, status: r.status, j: await r.json().catch(() => ({})) };
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'Gemini chép lời quá lâu, thử lại hoặc nói ngắn hơn.' : 'Không kết nối được Gemini: ' + e.message);
  } finally { clearTimeout(t); }
}

export async function geminiTranscribe({ key, model, audio, mime, base, timeoutMs = 60000 }) {
  const root = base || 'https://generativelanguage.googleapis.com/v1beta';
  const body = {
    contents: [{ role: 'user', parts: [{ text: PROMPT }, { inlineData: { mimeType: mime || 'audio/wav', data: audio.toString('base64') } }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 2048 },
  };
  let used = model;
  let r = await post(`${root}/models/${encodeURIComponent(model)}:generateContent`, key, body, timeoutMs);
  // Mô hình đã ngừng / chưa mở cho khóa này → thử mô hình dự phòng
  if (!r.ok && model !== FALLBACK && (r.status === 404 || (r.status === 400 && /not found|not supported|unsupported|no longer|deprecated/i.test(r.j?.error?.message || '')) || r.status === 403 && /access|permission/i.test(r.j?.error?.message || ''))) {
    used = FALLBACK;
    r = await post(`${root}/models/${FALLBACK}:generateContent`, key, body, timeoutMs);
  }
  if (!r.ok) {
    const msg = r.j?.error?.message || `HTTP ${r.status}`;
    if (r.status === 400 && /api key/i.test(msg)) throw new Error('Khóa Gemini sai. Báo quản trị kiểm tra ở Quản trị → Khóa & cài đặt.');
    if (r.status === 429) throw new Error('Gemini đang quá tải hoặc hết hạn mức. Thử lại sau ít phút, hoặc gõ chữ.');
    throw new Error('Gemini không chép được lời: ' + msg);
  }
  const parts = r.j?.candidates?.[0]?.content?.parts || [];
  const text = parts.filter((x) => typeof x.text === 'string' && !x.thought).map((x) => x.text).join('').trim();
  const m = r.j?.usageMetadata || {};
  return { text: text === '.' ? '' : text, model: used, inTok: m.promptTokenCount || 0, outTok: (m.candidatesTokenCount || 0) + (m.thoughtsTokenCount || 0) };
}
