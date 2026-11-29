// Tạo / sửa ảnh qua Gemini hoặc OpenAI. Trả về { buf, mime } hoặc ném lỗi tiếng Việt.

const ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4'];
const OPENAI_SIZE = { '1:1': '1024x1024', '16:9': '1536x1024', '4:3': '1536x1024', '9:16': '1024x1536', '3:4': '1024x1536' };

async function postJson(url, headers, body, timeoutMs = 180000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, j };
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Máy tạo ảnh trả lời quá lâu, thử lại sau.');
    throw new Error('Không kết nối được máy tạo ảnh: ' + e.message);
  } finally { clearTimeout(t); }
}

function errText(provider, status, j) {
  const msg = j?.error?.message || j?.message || `HTTP ${status}`;
  if (status === 401 || status === 403) return `Khóa ${provider} sai, hết hạn hoặc chưa bật quyền tạo ảnh (${msg}).`;
  if (status === 429) return `${provider} đang giới hạn lượt hoặc hết hạn mức tiền (${msg}).`;
  if (/safety|policy|blocked|moderation/i.test(msg)) return `${provider} từ chối nội dung ảnh này (vi phạm chính sách an toàn). Hãy đổi mô tả.`;
  return `${provider} báo lỗi: ${msg}`;
}

// ----- Gemini -----
function geminiImageFrom(j) {
  // generateContent: candidates[].content.parts[].inlineData
  for (const c of j?.candidates || []) {
    for (const p of c?.content?.parts || []) {
      const d = p.inlineData || p.inline_data;
      if (d?.data) return { buf: Buffer.from(d.data, 'base64'), mime: d.mimeType || d.mime_type || 'image/png' };
    }
  }
  // Interactions API: output_image / outputs[].content[]
  const oi = j?.output_image || j?.outputImage;
  if (oi?.data) return { buf: Buffer.from(oi.data, 'base64'), mime: oi.mime_type || oi.mimeType || 'image/png' };
  const stack = [j];
  while (stack.length) {
    const x = stack.pop();
    if (!x || typeof x !== 'object') continue;
    if ((x.type === 'image' || x.mime_type || x.mimeType) && typeof x.data === 'string' && x.data.length > 200) {
      return { buf: Buffer.from(x.data, 'base64'), mime: x.mime_type || x.mimeType || 'image/png' };
    }
    for (const v of Object.values(x)) if (v && typeof v === 'object') stack.push(v);
  }
  return null;
}
function geminiBlockReason(j) {
  const c = j?.candidates?.[0];
  return j?.promptFeedback?.blockReason || (c?.finishReason && c.finishReason !== 'STOP' ? c.finishReason : '');
}

export async function geminiImage({ key, model, prompt, aspect, inputs = [], base }) {
  const root = base || 'https://generativelanguage.googleapis.com/v1beta';
  const headers = { 'x-goog-api-key': key };
  const parts = [{ text: prompt }, ...inputs.map((im) => ({ inlineData: { mimeType: im.mime, data: im.buf.toString('base64') } }))];
  let r = await postJson(`${root}/models/${encodeURIComponent(model)}:generateContent`, headers, {
    contents: [{ role: 'user', parts }],
    generationConfig: { responseModalities: ['IMAGE', 'TEXT'], imageConfig: { aspectRatio: aspect } },
  });
  // Mô hình mới có thể chỉ hỗ trợ Interactions API → thử lại
  if (!r.ok && (r.status === 404 || (r.status === 400 && /interactions|not supported|unsupported/i.test(r.j?.error?.message || '')))) {
    const r2 = await postJson(`${root}/interactions`, headers, {
      model,
      input: [{ type: 'text', text: prompt }, ...inputs.map((im) => ({ type: 'image', mime_type: im.mime, data: im.buf.toString('base64') }))],
      response_format: { type: 'image', mime_type: 'image/png', aspect_ratio: aspect },
    });
    if (r2.ok) r = r2;
  }
  if (!r.ok) throw new Error(errText('Gemini', r.status, r.j));
  const img = geminiImageFrom(r.j);
  if (!img) {
    const why = geminiBlockReason(r.j);
    throw new Error(why ? `Gemini không tạo ảnh (${why}). Hãy đổi mô tả.` : 'Gemini không trả về ảnh. Thử mô tả rõ hơn.');
  }
  return img;
}

// ----- OpenAI -----
export async function openaiImage({ key, model, prompt, aspect, inputs = [], base }) {
  const root = base || 'https://api.openai.com/v1';
  const size = OPENAI_SIZE[aspect] || '1024x1024';
  let ok, status, j;
  if (inputs.length) {
    const fd = new FormData();
    fd.append('model', model);
    fd.append('prompt', prompt);
    fd.append('size', size);
    inputs.forEach((im, i) => fd.append('image[]', new Blob([im.buf], { type: im.mime }), `anh-${i + 1}.${(im.mime.split('/')[1] || 'png')}`));
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 180000);
    try {
      const r = await fetch(`${root}/images/edits`, { method: 'POST', signal: ctrl.signal, headers: { authorization: `Bearer ${key}` }, body: fd });
      ok = r.ok; status = r.status; j = await r.json().catch(() => ({}));
    } catch (e) {
      throw new Error(e.name === 'AbortError' ? 'Máy tạo ảnh trả lời quá lâu, thử lại sau.' : 'Không kết nối được OpenAI: ' + e.message);
    } finally { clearTimeout(t); }
  } else {
    ({ ok, status, j } = await postJson(`${root}/images/generations`, { authorization: `Bearer ${key}` }, { model, prompt, n: 1, size }));
  }
  if (!ok) throw new Error(errText('OpenAI', status, j));
  const d = j?.data?.[0];
  if (d?.b64_json) return { buf: Buffer.from(d.b64_json, 'base64'), mime: 'image/png' };
  if (d?.url) {
    const r = await fetch(d.url);
    if (r.ok) return { buf: Buffer.from(await r.arrayBuffer()), mime: r.headers.get('content-type') || 'image/png' };
  }
  throw new Error('OpenAI không trả về ảnh.');
}

export function normAspect(a) { return ASPECTS.includes(a) ? a : '1:1'; }
export const IMAGE_ASPECTS = ASPECTS;
