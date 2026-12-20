// Đọc nội dung một link nhân viên dán vào (trang web, Google Docs/Sheets chia sẻ công khai, PDF, ảnh, Excel/Word).
// An toàn: chỉ http/https cổng 80/443, chặn mọi địa chỉ nội bộ/riêng (kiểm tra NGAY lúc kết nối, kể cả sau mỗi lần chuyển hướng,
// nên tên miền đổi IP giữa chừng cũng không lọt), giới hạn thời gian, dung lượng tải về và số chữ đưa cho AI.
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import dns from 'node:dns';
import zlib from 'node:zlib';
import { readXlsx, readDocx } from './office.mjs';

export const LINK_DEFAULTS = { timeoutMs: 15000, maxBytes: 8 * 1024 * 1024, maxChars: 30000, maxRedirects: 5 };

// ---------- Địa chỉ được phép ----------
function v4num(a) { const p = a.split('.').map(Number); return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3]; }
const V4_BLOCK = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([a, n]) => [v4num(a), n]);
function v4Public(a) {
  const x = v4num(a);
  return !V4_BLOCK.some(([base, n]) => ((x >>> (32 - n)) === (base >>> (32 - n))));
}
// IPv6 → 8 số 16 bit
function v6parts(a) {
  a = a.split('%')[0].toLowerCase();
  let tail = [];
  const m = /(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (m) { const n = v4num(m[1]); tail = [n >>> 16, n & 0xffff].map((x) => x.toString(16)); a = a.slice(0, -m[1].length) + tail.join(':'); }
  const [l, r] = a.split('::');
  const L = l ? l.split(':') : [], R = r !== undefined && r ? r.split(':') : [];
  const fill = a.includes('::') ? Array(8 - L.length - R.length).fill('0') : [];
  return [...L, ...fill, ...R].map((h) => parseInt(h || '0', 16));
}
const v4of = (hi, lo) => [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
export function isPublicIp(addr) {
  const kind = net.isIP(addr);
  if (kind === 4) return v4Public(addr);
  if (kind !== 6) return false;
  const p = v6parts(addr);
  if (p.length !== 8 || p.some((x) => Number.isNaN(x))) return false;
  if (p.every((x) => x === 0)) return false; // ::
  if (p.slice(0, 7).every((x) => x === 0)) return false; // ::1 và ::x
  if (p.slice(0, 5).every((x) => x === 0) && (p[5] === 0xffff || p[5] === 0)) return v4Public(v4of(p[6], p[7])); // ::ffff:a.b.c.d, ::a.b.c.d
  if (p[0] === 0x64 && p[1] === 0xff9b) return v4Public(v4of(p[6], p[7])); // NAT64
  if (p[0] === 0x2002) return v4Public(v4of(p[1], p[2])); // 6to4
  if ((p[0] & 0xfe00) === 0xfc00) return false; // fc00::/7 mạng riêng
  if ((p[0] & 0xffc0) === 0xfe80) return false; // link-local
  if ((p[0] & 0xffc0) === 0xfec0) return false; // site-local cũ
  if ((p[0] & 0xff00) === 0xff00) return false; // multicast
  if (p[0] === 0x2001 && p[1] === 0x0db8) return false; // tài liệu
  if (p[0] === 0x2001 && p[1] < 0x200) return false; // Teredo/ORCHID… (2001::/23)
  if (p[0] === 0x0100 && !p[1] && !p[2] && !p[3]) return false; // discard
  return true;
}
const BAD_HOST = /(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|private|home\.arpa)$/i;

// Kiểm tra URL trước khi tải. Trả về URL đã chuẩn hóa hoặc ném lỗi tiếng Việt.
export function checkUrl(raw, { blockHosts = [] } = {}) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { throw new Error('Đường link không hợp lệ.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Chỉ đọc được link http/https.');
  if (u.username || u.password) throw new Error('Không đọc link có kèm tên đăng nhập/mật khẩu.');
  if (u.port && !((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443'))) throw new Error('Chỉ đọc được trang web thông thường (cổng 80/443).');
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!host) throw new Error('Đường link không hợp lệ.');
  if (net.isIP(host)) { if (!isPublicIp(host)) throw new Error('Không đọc địa chỉ trong mạng nội bộ / máy chủ riêng.'); }
  else if (!host.includes('.') || BAD_HOST.test(host) || /^[\d.]+$/.test(host) || /^0x/i.test(host)) throw new Error('Không đọc địa chỉ trong mạng nội bộ / máy chủ riêng.');
  for (const b of blockHosts) if (b && (host === b || host.endsWith('.' + b))) throw new Error('Đây là địa chỉ của chính AIGate, không cần đọc qua link.');
  u.hash = '';
  return u;
}

// Link Google Docs/Sheets/Slides → link xuất chữ (chỉ chạy khi tài liệu chia sẻ "Bất kỳ ai có đường liên kết")
export function rewriteGoogle(u, rawHref = '') {
  if (u.hostname !== 'docs.google.com') return u;
  const m = /^\/(document|spreadsheets|presentation)\/d\/([A-Za-z0-9_-]{20,})/.exec(u.pathname);
  if (!m || /\/export/.test(u.pathname)) return u;
  const gid = u.searchParams.get('gid') || /gid=(\d+)/.exec(u.href + ' ' + rawHref)?.[1];
  if (m[1] === 'document') return new URL(`https://docs.google.com/document/d/${m[2]}/export?format=txt`);
  if (m[1] === 'spreadsheets') return new URL(`https://docs.google.com/spreadsheets/d/${m[2]}/export?format=csv${gid ? '&gid=' + gid : ''}`);
  return new URL(`https://docs.google.com/presentation/d/${m[2]}/export/txt`);
}

// Phân giải tên miền ngay lúc kết nối, chỉ trả địa chỉ công khai (chống đổi IP giữa chừng)
function safeLookup(allow, testResolve) {
  return (hostname, options, cb) => {
    if (typeof options === 'function') { cb = options; options = {}; }
    const done = (err, list) => {
      if (err) return cb(Object.assign(new Error('Không tìm thấy tên miền này.'), { code: 'ENOTFOUND' }));
      const ok = (list || []).filter((x) => allow(x.address));
      if (!list?.length || ok.length !== list.length) return cb(Object.assign(new Error('Không đọc địa chỉ trong mạng nội bộ / máy chủ riêng.'), { code: 'EPRIVATE' }));
      if (options?.all) return cb(null, ok);
      cb(null, ok[0].address, ok[0].family);
    };
    // testResolve: chỉ bộ kiểm thử dùng (gán tên miền giả → IP), máy chủ không truyền
    if (testResolve && testResolve[hostname]) return done(null, [{ address: testResolve[hostname], family: net.isIP(testResolve[hostname]) }]);
    dns.lookup(hostname, { all: true, verbatim: true }, done);
  };
}

function requestOnce(u, { timeoutMs, maxBytes, allow, deadline, testResolve, testPort, userAgent }) {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'https:' ? https : http;
    const left = Math.max(1000, deadline - Date.now());
    const req = lib.request(u, {
      method: 'GET', lookup: safeLookup(allow, testResolve), agent: false, ...(testPort ? { port: testPort } : {}), timeout: Math.min(timeoutMs, left),
      headers: {
        'user-agent': userAgent || 'Mozilla/5.0 (compatible; AIGate/1.0; doc link cho nhan vien)',
        accept: 'text/html,application/xhtml+xml,application/pdf,text/plain,application/json,image/*;q=0.8,*/*;q=0.5',
        'accept-language': 'vi,en;q=0.8',
        'accept-encoding': 'gzip, deflate, br',
      },
    });
    // Nếu IP nằm sẵn trong URL thì lookup không chạy: kiểm tra lại ở socket cho chắc
    req.on('socket', (s) => s.on('connect', () => { if (s.remoteAddress && !allow(s.remoteAddress)) req.destroy(Object.assign(new Error('Không đọc địa chỉ trong mạng nội bộ / máy chủ riêng.'), { code: 'EPRIVATE' })); }));
    const timer = setTimeout(() => req.destroy(Object.assign(new Error('Trang trả lời quá lâu.'), { code: 'ETIME' })), left);
    req.on('timeout', () => req.destroy(Object.assign(new Error('Trang trả lời quá lâu.'), { code: 'ETIME' })));
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    req.on('response', (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) { res.resume(); clearTimeout(timer); return resolve({ status, location: res.headers.location, headers: res.headers }); }
      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      let stream = res;
      if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
      else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
      else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
      const chunks = []; let size = 0, cut = false;
      stream.on('data', (c) => {
        if (cut) return;
        size += c.length;
        if (size > maxBytes) { cut = true; chunks.push(c.subarray(0, c.length - (size - maxBytes))); req.destroy(); clearTimeout(timer); resolve({ status, headers: res.headers, body: Buffer.concat(chunks), cut: true }); return; }
        chunks.push(c);
      });
      stream.on('end', () => { if (cut) return; clearTimeout(timer); resolve({ status, headers: res.headers, body: Buffer.concat(chunks), cut: false }); });
      stream.on('error', (e) => { if (cut) return; clearTimeout(timer); reject(Object.assign(new Error('Trang gửi dữ liệu lỗi.'), { code: e.code })); });
    });
    req.end();
  });
}

// ---------- HTML → chữ ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™', deg: '°', times: '×', bull: '•', middot: '·', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', euro: '€', yen: '¥', pound: '£' };
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; } catch { return ''; } }
    return ENT[e.toLowerCase()] ?? all;
  });
}
function attr(tag, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
}
function bodyText(h) {
  h = h.replace(/<(script|style|noscript|svg|template|iframe|object|canvas|select|button|form)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(nav|footer|aside)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(td|th)\s*>/gi, ' | ')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<h([1-6])\b[^>]*>/gi, (a, n) => '\n\n' + '#'.repeat(Math.min(+n + 1, 4)) + ' ')
    .replace(/<\/?(p|div|section|article|main|header|tr|table|ul|ol|dl|dt|dd|h[1-6]|blockquote|pre|figure|figcaption|hr)\b[^>]*>/gi, '\n')
    .replace(/<img\b[^>]*>/gi, (t) => { const a = attr(t, 'alt').trim(); return a ? ` [ảnh: ${a}] ` : ' '; })
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(h).replace(/ /g, ' ').replace(/[ \t\f\v\r]+/g, ' ').replace(/ *\n */g, '\n').replace(/(\| *)+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
export function htmlToText(html) {
  const h = String(html).replace(/<!--[\s\S]*?-->/g, ' ');
  const title = decodeEntities((/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(h)?.[1] || '').replace(/\s+/g, ' ').trim());
  const metas = [...h.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const meta = (k) => { const t = metas.find((x) => new RegExp(`(name|property)\\s*=\\s*["']?${k}["']?`, 'i').test(x)); return t ? attr(t, 'content').trim() : ''; };
  const description = meta('description') || meta('og:description');
  const ogTitle = meta('og:title');
  let body = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(h)?.[1] ?? h.replace(/<head\b[\s\S]*?<\/head>/i, '');
  // Ưu tiên phần nội dung chính nếu trang có
  for (const tag of ['article', 'main']) {
    const all = [...body.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, 'gi'))].map((m) => bodyText(m[1])).filter((t) => t.length > 400);
    if (all.length) return { title: title || ogTitle, description, text: all.join('\n\n') };
  }
  return { title: title || ogTitle, description, text: bodyText(body) };
}

function charsetOf(ct, buf) {
  let cs = /charset\s*=\s*["']?([\w-]+)/i.exec(ct || '')?.[1];
  if (!cs) cs = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(buf.subarray(0, 4096).toString('latin1'))?.[1];
  return (cs || 'utf-8').toLowerCase();
}
function decodeText(buf, ct) {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) buf = buf.subarray(3);
  try { return new TextDecoder(charsetOf(ct, buf)).decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

const IMG = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
function sniff(buf, ct, path) {
  ct = String(ct || '').split(';')[0].trim().toLowerCase();
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf[0] === 0x89 && buf.subarray(1, 4).toString('latin1') === 'PNG') return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf[0] === 0x50 && buf[1] === 0x4b) { // zip: xlsx/docx
    if (/\.xlsx$/i.test(path) || /spreadsheetml/.test(ct)) return 'xlsx';
    if (/\.docx$/i.test(path) || /wordprocessingml/.test(ct)) return 'docx';
    const s = buf.toString('latin1');
    if (s.includes('xl/workbook')) return 'xlsx';
    if (s.includes('word/document')) return 'docx';
    return 'zip';
  }
  return ct || 'text/html';
}

const cutText = (t, n) => (t.length > n ? { text: t.slice(0, n), truncated: true } : { text: t, truncated: false });

// Đọc một link. Trả về {ok, url, finalUrl, kind: 'text'|'pdf'|'image', title, text, truncated, mime, data(Buffer)} hoặc {ok:false, error}
export async function readLink(raw, opts = {}) {
  const o = { ...LINK_DEFAULTS, ...opts };
  const allow = o.allowAddress || isPublicIp; // chỉ kiểm thử mới đổi
  const deadline = Date.now() + o.timeoutMs;
  let u;
  try { u = checkUrl(raw, o); } catch (e) { return { ok: false, url: String(raw || ''), error: e.message }; }
  const asked = u.href;
  u = rewriteGoogle(u, String(raw || ''));
  let r;
  try {
    for (let hop = 0; ; hop++) {
      r = await requestOnce(u, { ...o, allow, deadline });
      if (!r.location) break;
      if (hop >= o.maxRedirects) return { ok: false, url: asked, error: 'Trang chuyển hướng quá nhiều lần.' };
      let next;
      try { next = checkUrl(new URL(r.location, u).href, o); } catch (e) { return { ok: false, url: asked, error: e.message }; }
      if (/^(accounts\.google\.com|login\.microsoftonline\.com|login\.live\.com)$/.test(next.hostname) || (/(^|\.)facebook\.com$/.test(next.hostname) && /^\/login/.test(next.pathname))) return { ok: false, url: asked, error: 'Trang yêu cầu đăng nhập. Tài liệu Google/Microsoft phải chia sẻ "Bất kỳ ai có đường liên kết", hoặc tải về rồi gửi file.' };
      u = next;
    }
  } catch (e) {
    const msg = ['EPRIVATE', 'ENOTFOUND', 'ETIME'].includes(e.code) ? e.message : 'Không kết nối được tới trang này.';
    return { ok: false, url: asked, error: msg };
  }
  const finalUrl = u.href;
  if (r.status === 401 || r.status === 403) return { ok: false, url: asked, status: r.status, error: `Trang yêu cầu đăng nhập hoặc chặn đọc tự động (mã ${r.status}). Mở trang, chép nội dung cần hỏi rồi dán vào, hoặc tải về gửi file.` };
  if (r.status === 404 || r.status === 410) return { ok: false, url: asked, status: r.status, error: 'Trang không tồn tại (404).' };
  if (r.status === 429) return { ok: false, url: asked, status: r.status, error: 'Trang đang chặn vì đọc quá nhiều, thử lại sau.' };
  if (r.status >= 400) return { ok: false, url: asked, status: r.status, error: `Trang báo lỗi ${r.status}.` };
  const ct = String(r.headers['content-type'] || '');
  const kind = sniff(r.body, ct, u.pathname);
  const base = { ok: true, url: asked, finalUrl, bytes: r.body.length };
  if (kind === 'application/pdf') {
    if (r.cut) return { ok: false, url: asked, error: `File PDF lớn hơn ${Math.round(o.maxBytes / 1048576)} MB, tải về rồi gửi file.` };
    return { ...base, kind: 'pdf', mime: 'application/pdf', title: decodeURIComponent(u.pathname.split('/').pop() || 'tai-lieu.pdf'), data: r.body };
  }
  if (IMG[kind]) {
    if (r.cut || r.body.length > 5 * 1024 * 1024) return { ok: false, url: asked, error: 'Ảnh lớn hơn 5 MB.' };
    return { ...base, kind: 'image', mime: kind, title: decodeURIComponent(u.pathname.split('/').pop() || 'anh'), data: r.body };
  }
  if (kind === 'xlsx' || kind === 'docx') {
    if (r.cut) return { ok: false, url: asked, error: `File lớn hơn ${Math.round(o.maxBytes / 1048576)} MB, tải về rồi gửi file.` };
    let text = '';
    try {
      if (kind === 'docx') text = readDocx(r.body);
      else text = readXlsx(r.body).map((s) => `## Sheet ${s.name}\n` + s.rows.map((row) => row.join(' | ')).join('\n')).join('\n\n');
    } catch { return { ok: false, url: asked, error: 'Không đọc được file Excel/Word này.' }; }
    return { ...base, kind: 'text', title: decodeURIComponent(u.pathname.split('/').pop() || kind), ...cutText(text, o.maxChars) };
  }
  if (/^(image|audio|video|font)\//.test(kind) || kind === 'zip' || (kind === 'application/octet-stream' && !/\.(txt|csv|md|json)$/i.test(u.pathname))) return { ok: false, url: asked, error: 'Link này là tệp không đọc được (chỉ đọc trang web, PDF, ảnh PNG/JPG, Excel, Word).' };
  const str = decodeText(r.body, ct);
  if (/html|xml/.test(kind) || /^\s*<(!doctype|html|head|body)/i.test(str.slice(0, 500))) {
    const h = htmlToText(str);
    if (h.text.length < 200 && /<script\b/i.test(str)) {
      const hint = 'Trang này hiện nội dung bằng JavaScript nên em chỉ đọc được rất ít. ';
      return { ...base, kind: 'text', title: h.title, description: h.description, ...cutText(h.text, o.maxChars), note: hint + 'Có thể mở trang, chép phần cần hỏi rồi dán vào.', ...(o.raw ? { html: str.slice(0, 4000000) } : {}) };
    }
    return { ...base, kind: 'text', title: h.title, description: h.description, ...cutText(h.text, o.maxChars), ...(r.cut ? { truncated: true } : {}), ...(o.raw ? { html: str.slice(0, 4000000) } : {}) };
  }
  const t = cutText(str.replace(/\r\n/g, '\n').trim(), o.maxChars);
  return { ...base, kind: 'text', title: decodeURIComponent(u.pathname.split('/').pop() || u.hostname), ...t, ...(r.cut ? { truncated: true } : {}) };
}

// Tìm các link trong một đoạn chữ (để nhắc AI và đếm)
export function findUrls(text) {
  return [...new Set((String(text || '').match(/https?:\/\/[^\s<>"'`)\]]+/gi) || []).map((x) => x.replace(/[.,;:!?…]+$/, '')))].slice(0, 10);
}
