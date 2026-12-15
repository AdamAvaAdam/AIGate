// Thông báo đẩy (Web Push) không cần thư viện ngoài:
// - Khóa VAPID (ECDSA P-256) để dịch vụ push của Google/Apple/Mozilla/Microsoft biết thư từ cổng này.
// - Mã hóa nội dung theo RFC 8291 (aes128gcm): chỉ đúng điện thoại đã đăng ký mới đọc được.
import crypto from 'node:crypto';

const b64u = (b) => Buffer.from(b).toString('base64url');
const unb64u = (s) => Buffer.from(String(s || ''), 'base64url');

// Tạo cặp khóa VAPID: pub = điểm P-256 dạng không nén (65 byte), priv = số bí mật (32 byte), cả hai base64url
export function genVapid() {
  const ec = crypto.createECDH('prime256v1');
  ec.generateKeys();
  return { pub: b64u(ec.getPublicKey()), priv: b64u(ec.getPrivateKey()) };
}

function privKeyObj(v) {
  const pub = unb64u(v.pub);
  return crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), d: v.priv }, format: 'jwk' });
}

// Tiêu đề Authorization kiểu "vapid t=<JWT>, k=<khóa công khai>" (RFC 8292)
export function vapidHeader(endpoint, v, subject, now = Date.now()) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: privKeyObj(v), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${v.pub}`;
}

const hkdf = (ikm, salt, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, len));

// Mã hóa nội dung cho một máy (p256dh, auth lấy từ đăng ký của trình duyệt)
export function encryptPayload(payload, p256dh, auth, { salt = crypto.randomBytes(16), ec } = {}) {
  const uaPub = unb64u(p256dh), authSecret = unb64u(auth);
  if (uaPub.length !== 65 || uaPub[0] !== 4 || authSecret.length < 16) throw Error('Khóa đăng ký thông báo không hợp lệ');
  const server = ec || crypto.createECDH('prime256v1');
  if (!ec) server.generateKeys();
  const asPub = server.getPublicKey();
  const secret = server.computeSecret(uaPub);
  const ikm = hkdf(secret, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32);
  const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const plain = Buffer.concat([Buffer.from(payload), Buffer.from([2])]); // 0x02 = bản ghi cuối, không đệm
  const rs = 4096;
  if (plain.length + 16 > rs) throw Error('Nội dung thông báo quá dài');
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const enc = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21);
  salt.copy(head, 0); head.writeUInt32BE(rs, 16); head[20] = asPub.length;
  return Buffer.concat([head, asPub, enc]);
}

// Giải mã (phía điện thoại) — dùng trong kiểm thử để chắc mã hóa đúng chuẩn
export function decryptPayload(body, uaPriv, uaPub, auth) {
  const salt = body.subarray(0, 16), idlen = body[20];
  const asPub = body.subarray(21, 21 + idlen), enc = body.subarray(21 + idlen);
  const ec = crypto.createECDH('prime256v1'); ec.setPrivateKey(unb64u(uaPriv));
  const ua = unb64u(uaPub);
  const secret = ec.computeSecret(asPub);
  const ikm = hkdf(secret, unb64u(auth), Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub]), 32);
  const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(enc.subarray(enc.length - 16));
  const plain = Buffer.concat([d.update(enc.subarray(0, enc.length - 16)), d.final()]);
  let end = plain.length - 1; while (end >= 0 && plain[end] === 0) end--; // bỏ phần đệm
  if (plain[end] !== 2) throw Error('Sai dấu kết thúc bản ghi');
  return plain.subarray(0, end).toString('utf8');
}

// Chỉ gửi tới máy chủ push của các trình duyệt lớn (chặn dùng cổng để gọi địa chỉ lạ / nội bộ)
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
export function allowedEndpoint(endpoint, testOrigin = process.env.PUSH_TEST_ORIGIN) {
  let u; try { u = new URL(String(endpoint || '')); } catch { return false; }
  if (String(endpoint).length > 1000 || u.username || u.password) return false;
  if (testOrigin && u.origin === testOrigin) return true;
  return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some((re) => re.test(u.hostname.toLowerCase()));
}

// Gửi một thông báo. Trả { ok, gone } — gone = máy đã hủy đăng ký (xóa khỏi danh sách)
export async function sendPush(sub, data, { vapid, subject, ttl = 24 * 3600, timeoutMs = 15000 } = {}) {
  if (!allowedEndpoint(sub.endpoint)) return { ok: false, gone: true, error: 'địa chỉ thông báo không hợp lệ' };
  const body = encryptPayload(JSON.stringify(data), sub.p256dh, sub.auth);
  try {
    const r = await fetch(sub.endpoint, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
      headers: { TTL: String(ttl), Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: vapidHeader(sub.endpoint, vapid, subject) },
      body,
    });
    await r.arrayBuffer().catch(() => {});
    if (r.status === 404 || r.status === 410) return { ok: false, gone: true, status: r.status };
    return { ok: r.status >= 200 && r.status < 300, status: r.status };
  } catch (e) { return { ok: false, error: e.name === 'TimeoutError' ? 'quá thời gian' : String(e.message || e).slice(0, 120) }; }
}
